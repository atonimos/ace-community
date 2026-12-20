import { createHash } from "node:crypto";
import { open, lstat, writeFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { commissionInput, dispatchInput, recordInput } from "./commission.ts";

const component = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/);
const movie = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}\.(mp4|mkv|webm)$/);
const epoch = z.number().int().nonnegative();
const captureSchema = z.strictObject({
  version: z.literal(1),
  guide: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,64}\.(txt|md|pdf)$/)
    .optional(),
  runs: z
    .array(
      z.strictObject({
        frames: component,
        video: movie,
        started: epoch,
        guideTrack: z.strictObject({ video: movie, started: epoch }).optional(),
        edit: movie.optional(),
        commands: z.boolean().default(false),
      }),
    )
    .min(1)
    .max(2),
});
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
function check(ok) {
  if (!ok) throw Error("Invalid or inconsistent evidence");
}

// Only trusted adapter metadata selects names. No client-supplied paths.
async function read(root, name, binary = false) {
  let path = root;
  for (const part of name.split("/")) {
    check(/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(part));
    path = join(path, part);
    const stat = await lstat(path);
    check(!stat.isSymbolicLink() && (stat.isDirectory() || stat.isFile()));
  }
  const file = await open(path, "r");
  try {
    const stat = await file.stat();
    check(
      stat.isFile() &&
        stat.size > 0 &&
        (binary || stat.size <= 4 * 1024 * 1024),
    );
    const digest = createHash("sha256");
    let size = 0;
    const chunks = [];
    for await (const chunk of file.createReadStream({ autoClose: false })) {
      size += chunk.length;
      check(size <= stat.size);
      digest.update(chunk);
      if (!binary) chunks.push(chunk);
    }
    check(size === stat.size);
    return {
      file: name,
      size,
      sha256: digest.digest("hex"),
      data: binary ? undefined : Buffer.concat(chunks),
    };
  } finally {
    await file.close();
  }
}

async function inventory(root) {
  const files = [],
    seen = new Set();
  async function add(name, binary = false) {
    check(!seen.has(name.toLowerCase()));
    seen.add(name.toLowerCase());
    const { data, ...entry } = await read(root, name, binary);
    files.push(entry);
    return data;
  }
  const json = async (name) => JSON.parse((await add(name)).toString("utf8"));
  const capture = captureSchema.parse(await json("capture.json"));
  const plan = commissionInput.parse(await json("private-plan.json"));
  check(plan.channel === "screen");
  check(!!capture.guide === !!plan.guide);
  if (capture.guide) {
    await add(capture.guide, true);
    check(plan.guide?.toLowerCase().includes(files.at(-1).sha256));
  }
  const runs = [],
    records = [];
  for (const [i, source] of capture.runs.entries()) {
    const id = i ? "B" : "A";
    const identity = { study: plan.study, run: plan.study + "." + (i + 1) };
    const setup = dispatchInput.parse({
      ...identity,
      ...(await json(id + "-setup.json")),
    });
    check(
      setup.run === identity.run &&
        setup.study === identity.study &&
        !records.some((entry) => entry.setup.context === setup.context),
    );
    const record = recordInput.parse({
      ...identity,
      context: setup.context,
      result: await json(id + "-result.json"),
      review: await json(id + "-review.json"),
    });
    check(
      setup.channel === plan.channel &&
        setup.guideAvailable === (i === 1 || plan.mode === "guided"),
    );
    check(setup.guideAvailable || !source.guideTrack);
    check(
      !record.review.evidence ||
        !runs.some((r) => r.reference === record.review.evidence),
    );
    records.push({ setup, record });
    await add(source.video, true);
    if (source.guideTrack) await add(source.guideTrack.video, true);
    if (source.edit) await add("Neve/" + source.edit, true);
    const log = await add(source.frames + "/times.log");
    const lines = log.toString("utf8").trim().split(/\r?\n/);
    check(lines.length <= 512);
    const frames = [];
    for (const [n, line] of lines.entries()) {
      const match = /^(\d+) (\d+) (app|guide) (true|false)$/.exec(line);
      check(match && Number(match[1]) === n);
      const at = epoch.parse(Number(match[2])),
        surface = match[3];
      check(
        at >= (frames.at(-1)?.at ?? 0) &&
          (surface === "app" || setup.guideAvailable),
      );
      const prefix = source.frames + "/" + n;
      await add(prefix + ".jpg", true);
      if (match[4] === "true") await add(prefix + "-extra.jpg", true);
      if (source.commands) await add(prefix + ".json");
      const track = surface === "app" ? source : source.guideTrack;
      frames.push({
        n,
        at,
        surface,
        image: prefix + ".jpg",
        video: track?.video,
        offsetMs: track && at >= track.started ? at - track.started : null,
      });
    }
    check(
      !record.result.guideUsed || frames.some((f) => f.surface === "guide"),
    );
    runs.push({
      run: identity.run,
      reference: record.review.evidence,
      frames,
      video: source.video,
      edit: source.edit ? "Neve/" + source.edit : undefined,
    });
  }
  check(
    capture.runs.length ===
      (plan.mode === "paired" && !records[0].record.result.unexpectedEffect
        ? 2
        : 1),
  );
  return {
    manifest: { version: 1, study: plan.study, build: plan.build, files, runs },
    plan,
    records,
  };
}

const encode = (manifest) =>
  Buffer.from(JSON.stringify(manifest, null, 2) + "\n");
export async function collectEvidence(directory) {
  const root = await realpath(directory);
  const { manifest } = await inventory(root);
  const bytes = encode(manifest);
  try {
    await writeFile(join(root, "manifest.json"), bytes, {
      flag: "wx",
      mode: 0o600,
    });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    check((await read(root, "manifest.json")).data.equals(bytes));
  }
  return { study: manifest.study, sha256: hash(bytes) };
}

export async function verifyEvidence(directory, pin) {
  const root = await realpath(directory);
  const saved = await read(root, "manifest.json");
  check(saved.sha256 === pin.sha256);
  const snapshot = await inventory(root);
  check(
    snapshot.plan.study === pin.study &&
      saved.data.equals(encode(snapshot.manifest)),
  );
  return snapshot;
}
