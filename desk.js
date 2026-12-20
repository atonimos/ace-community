// Local reviewer only. A host acknowledgement is not proof of screen access.
import { deskStatus } from "./queue.js";
import { z } from "zod";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { commissionInput } from "./commission.ts";
const {
  study,
  product,
  environment,
  objective,
  start,
  persona,
  journey,
  mode,
  maxInputs,
  maxSeconds,
  date,
  build,
  expected,
} = commissionInput.shape;
const profileSchema = z.strictObject({
  product,
  environment,
  objective,
  start,
  persona,
  journey,
  mode,
  maxInputs,
  maxSeconds,
});
const fieldsSchema = profileSchema.extend({ study, date, build, expected });
const flag = z.boolean().optional();
const schema = z.strictObject({
  action: z
    .enum(["preview", "save", "queue", "status", "resume"])
    .default("preview"),
  study: study.optional(),
  signedIn: flag.describe(
    "Customer confirms private sign-in is complete and agreed start restored",
  ),
  profile: study.optional(),
  fields: fieldsSchema
    .partial()
    .extend({
      mode: mode.removeDefault().optional(),
      journey: journey.removeDefault().optional(),
      maxInputs: maxInputs.removeDefault().optional(),
      maxSeconds: maxSeconds.removeDefault().optional(),
    })
    .optional(),
  host: z
    .strictObject({
      screen: flag,
      isolated: flag,
      review: flag,
      recording: flag,
      guide: flag,
    })
    .optional(),
  authorised: flag.describe(
    "Customer explicitly authorised read-only assessment of fictional or redacted data",
  ),
});
const read = async (file) => JSON.parse(await readFile(file, "utf8"));
const save = (file, value) =>
  writeFile(file, JSON.stringify(value, null, 2), { flag: "wx", mode: 0o600 });
export function registerDesk(m, folder) {
  const root = folder && resolve(folder);
  m.registerTool(
    "ace_setup",
    {
      description:
        "Start here for a recorded screen assessment. Preview first. Ask for missing fields and explicit host confirmations. Save a reusable profile by new name or queue after customer approval. Keep expected answers reviewer-only. Check status by study. Resume after customer login confirmation only. Never enter credentials.",
      inputSchema: schema,
    },
    async (input) => {
      const { action, profile, fields, host = {}, authorised } = input;
      const info = {
        client: m.server.getClientVersion()?.name,
        localStorage: !!root,
      };
      const reply = (data) => {
        const value = { ...info, ...data };
        return {
          structuredContent: value,
          content: [{ type: "text", text: JSON.stringify(value) }],
        };
      };
      if (!root && (action !== "preview" || profile))
        throw Error("Connect the setup reviewer with ACE_DESK");
      if (action === "status" || action === "resume") {
        const dir = join(root, "study-" + study.parse(input.study));
        if (action === "resume") {
          if (!input.signedIn || (await deskStatus(dir)).phase !== "login")
            throw Error("Confirm login before resuming a waiting study");
          await save(join(dir, "ready"), true);
        }
        return reply({ study: input.study, ...(await deskStatus(dir)) });
      }
      const file = profile && join(root, "profile-" + profile + ".json");
      const base =
        file && action !== "save" ? profileSchema.parse(await read(file)) : {};
      const draft = { ...base, ...fields };
      const reusable = profileSchema.strip().safeParse(draft);
      if (action === "save") {
        if (!file || !reusable.success)
          throw Error(
            "Provide a new profile name, product, environment, objective, start and persona",
          );
        await mkdir(root, { recursive: true, mode: 0o700 });
        await save(file, reusable.data);
        return reply({ phase: "saved", profile });
      }
      const guided = ["guided", "paired"].includes(draft.mode);
      const required = [
        "screen",
        "isolated",
        "review",
        "recording",
        ...(guided ? ["guide"] : []),
      ];
      const advertised =
        m.server.getClientCapabilities()?.experimental?.["ace.screen.v1"];
      const parsed = schema.shape.host.safeParse(advertised);
      const detected = parsed.success ? parsed.data ?? {} : {};
      const unsupported = required.filter(
        (k) => host[k] === false || detected[k] === false,
      );
      const unconfirmed = required.filter(
        (k) => host[k] === undefined && detected[k] === undefined,
      );
      const missing = [
        "product",
        "environment",
        "objective",
        "start",
        "persona",
        "study",
        "date",
        "build",
        ...((draft.journey ?? "custom") === "custom" ? ["expected"] : []),
      ].filter((k) => draft[k] === undefined);
      const { expected: secret, ...visible } = draft;
      if (!missing.length)
        commissionInput.parse({
          ...draft,
          ...(guided ? { guide: "Pending digest" } : {}),
        });
      const phase = unsupported.length
        ? "unsupported"
        : missing.length || unconfirmed.length
          ? "configure"
          : "confirm";
      if (action === "preview")
        return reply({
          phase,
          detected,
          fields: { journey: "custom", mode: "unaided", maxInputs: 30, maxSeconds: 600, ...visible },
          missing,
          unconfirmed,
          unsupported,
          next: unsupported.length
            ? "Connect a compatible customer host. No substitute channel."
            : phase === "configure"
              ? "Supply missing fields and verify host capabilities."
              : "Confirm scope and authority before queueing.",
        });
      if (phase !== "confirm" || !authorised)
        throw Error("Complete setup and obtain customer authorisation");
      await mkdir(root, { recursive: true, mode: 0o700 });
      const dir = join(root, "study-" + draft.study);
      await mkdir(dir, { mode: 0o700 });
      await save(join(dir, "plan.json"), draft);
      return reply({
        phase: "login",
        study: draft.study,
        next: "Sign in privately and restore the agreed start before recording.",
      });
    },
  );
}
