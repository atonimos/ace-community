import { z } from "zod";
import { createHash } from "node:crypto";
import { input, journey, persona, personas, journeys } from "./assessment.ts";
import {
  attempt,
  generateReport,
  label,
  line,
  reportInput,
  type ReportInput,
} from "./report.ts";

const id = input.shape.run;
const study = z.string().regex(/^[A-Za-z0-9_-]{1,44}$/);
const channel = z.enum(["screen", "accessible", "scripted", "human"]);
export const commissionInput = z
  .strictObject({
    study,
    product: label,
    environment: label,
    date: z.iso.date(),
    build: id,
    objective: line.describe(
      "Customer question only. No route, private key, credentials or prior findings.",
    ),
    persona,
    journey: journey.default("custom"),
    expected: input.shape.expected,
    start: line.describe(
      "Host-only starting condition to restore before every attempt",
    ),
    mode: z.enum(["unaided", "guided", "paired"]).default("unaided"),
    guide: label
      .optional()
      .describe("Versioned customer guide reference for the read-only viewer"),
    channel: channel.default("screen"),
    maxInputs: z.number().int().min(1).max(200).default(30),
    maxSeconds: z.number().int().min(1).max(3600).default(600),
    conditions: line.max(400).optional(),
    limitations: line.optional(),
    custody: line.optional(),
  })
  .superRefine((p, ctx) => {
    if ((p.journey === "custom") !== !!p.expected)
      ctx.addIssue({
        code: "custom",
        message: "Only custom journeys require a private expected answer",
      });
    if ((p.mode !== "unaided") !== !!p.guide)
      ctx.addIssue({
        code: "custom",
        message: "Provide a guide only for guided or paired studies",
      });
  });

export const statusInput = z.strictObject({ study });
const identity = {
  study,
  run: id,
  context: id.describe("Unique fresh host context alias"),
};
export const dispatchInput = z.strictObject({
  ...identity,
  isolated: z.literal(true),
  startConfirmed: z.literal(true),
  channel,
  guideAvailable: z.boolean(),
});
const { outcome, answer, assisted, unexpectedEffect, events, cue, evidence } =
  input.shape;
const { observation, guideNotes, check, details, actions } = attempt.shape;
export const recordInput = z.strictObject({
  ...identity,
  result: z.strictObject({
    outcome,
    answer,
    assisted,
    unexpectedEffect,
    events,
    channel,
    guideUsed: z.boolean(),
    guideNotes,
    observation,
  }),
  review: z.strictObject({ cue, evidence, check, details, actions, experience: attempt.shape.experience }),
});
type Plan = z.infer<typeof commissionInput>;
type Dispatch = z.infer<typeof dispatchInput>;
type RecordArgs = z.infer<typeof recordInput>;
type Attempt = ReportInput["attempts"][number];
export type Study = {
  plan: Plan;
  current?: Dispatch;
  runs: { context: string; attempt: Attempt; digest: string }[];
  pending?: boolean;
};

function slot(s: Study) {
  const { mode, study } = s.plan;
  const index = s.runs.length;
  if (
    index >= (mode === "paired" ? 2 : 1) ||
    s.pending ||
    s.runs.some((r) => r.attempt.trace.unexpectedEffect)
  )
    return;
  return {
    run: study + "." + (index + 1),
    guided: mode === "guided" || index === 1,
  };
}

export function dispatch(s: Study, args: Dispatch) {
  const next = slot(s);
  const p = s.plan;
  if (
    !next ||
    args.study !== p.study ||
    args.run !== next.run ||
    args.channel !== p.channel ||
    args.guideAvailable !== next.guided ||
    s.runs.some((r) => r.context === args.context) ||
    (s.current && s.current.context !== args.context)
  )
    throw Error(
      "Assignment unavailable. Check the run, fresh context, channel and guide condition.",
    );
  s.current = args;
  // Build by allow-list. Do not spread a plan or a prior result into the packet.
  return {
    product: p.product,
    environment: p.environment,
    objective: p.objective,
    role: personas[p.persona],
    ...(p.journey === "custom" ? {} : { fixtureGoal: journeys[p.journey] }),
    channel: p.channel,
    maxInputs: p.maxInputs,
    maxSeconds: p.maxSeconds,
    ...(next.guided ? { guide: p.guide } : {}),
    instructions:
      "Use only the authorised test workspace. Read only. No changes, approvals, execution, exports or new sign-in. Stop for unexpected effects, missing permission or limits. Report uncertainty." +
      (p.channel === "screen"
        ? " Use screen pixels and ordinary input only."
        : "") +
      (next.guided
        ? " You may consult the supplied customer guide. Report any sections used."
        : " Use the application alone without a guide."),
    returnToHost:
      "Return your answer, unknowns, supporting observations, assistance, guide use and any unexpected effects. Describe confusing moments, waits, recovery, what worked and why you finished or stopped. Keep evidence local.",
  };
}

export function record(s: Study, args: RecordArgs, paid = false) {
  const p = s.plan;
  const digest = createHash("sha256")
    .update(JSON.stringify(args))
    .digest("hex");
  const prior = s.runs.find((r) => r.attempt.trace.run === args.run);
  if (prior) {
    if (prior.digest !== digest)
      throw Error("Run already recorded with different evidence");
    return;
  }
  const current = s.current;
  if (
    !current ||
    args.study !== p.study ||
    args.run !== current.run ||
    args.context !== current.context
  )
    throw Error("No matching dispatched assignment");
  const {
    guideUsed,
    guideNotes,
    observation,
    channel: observed,
    ...result
  } = args.result;
  const { cue, evidence, ...notes } = args.review;
  const trace = input.parse({
    ...result,
    journey: p.journey,
    persona: p.persona,
    build: p.build,
    run: args.run,
    expected: p.expected,
    cue,
    evidence,
  });
  const count = trace.events.filter((e) =>
    ["click", "scroll", "type"].includes(e.kind),
  ).length;
  const issues: string[] = [];
  if (observed !== p.channel) issues.push("channel mismatch");
  if (!current.guideAvailable && (guideUsed || guideNotes))
    issues.push("guide contamination");
  if (issues.length) trace.outcome = "invalid";
  if (count > p.maxInputs || trace.events.at(-1)!.atMs > p.maxSeconds * 1000) {
    if (trace.outcome !== "invalid") trace.outcome = "timeout";
    issues.push("budget exceeded");
  }
  const item: Attempt = {
    trace,
    ...notes,
    channel: observed,
    start: p.start,
    observation,
    guideNotes,
    task: current.guideAvailable ? "Guide available" : "Unaided",
    guide: guideUsed ? "used" : current.guideAvailable ? "available" : "none",
  };
  if (issues.length) item.task += " · " + issues.join(". ");
  s.runs.push({ context: args.context, attempt: item, digest });
  delete s.current;
  s.pending = paid;
}

export function progress(s: Study) {
  const p = s.plan;
  const last = s.runs.at(-1)?.attempt.trace;
  const base = {
    study: p.study,
    recorded: s.runs.length,
    planned: p.mode === "paired" ? 2 : 1,
  };
  if (s.pending && last)
    return {
      ...base,
      phase: "assessment-required",
      stop: last.unexpectedEffect,
      next: "ace_assess",
      trace: last,
      after: "ace_status",
    };
  const next = slot(s);
  if (next)
    return {
      ...base,
      phase: s.current ? "dispatched" : "ready",
      run: next.run,
      next: s.current ? "ace_record" : "ace_dispatch",
      context: s.current?.context,
      product: p.product,
      environment: p.environment,
      build: p.build,
      maxInputs: p.maxInputs,
      maxSeconds: p.maxSeconds,
      start: p.start,
      channel: p.channel,
      guideAvailable: next.guided,
      guide: next.guided ? p.guide : undefined,
    };
  const request = reportInput.parse({
    product: p.product,
    environment: p.environment,
    date: p.date,
    objective: p.objective,
    conditions: [
      p.conditions,
      "Host limits · " + p.maxInputs + " inputs, " + p.maxSeconds + " seconds.",
      p.guide ? "Guide reference · " + p.guide : undefined,
    ]
      .filter(Boolean)
      .join(" "),
    limitations: p.limitations,
    custody: p.custody,
    printable: true,
    attempts: s.runs.map((r) => r.attempt),
  });
  const report = generateReport(request);
  return {
    ...base,
    phase: last?.unexpectedEffect ? "stopped" : "complete",
    report,
  };
}
