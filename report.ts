import { z } from "zod";
import { assess, input } from "./assessment.ts";
import { render, type Block } from "./report-render.ts";

export const line = z
  .string()
  .trim()
  .min(1)
  .max(600)
  .regex(/^[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+$/u);
export const label = line.max(100);
const ms = z.number().int().min(0).max(86400000);
const moment = z.strictObject({
  id: input.shape.run,
  kind: z.enum(["discovery","feedback","result","wait","error","recovery","help","stop","success"]),
  observed: line,
  impact: line.describe("Possible customer consequence, separate from observed behaviour"),
  source: z.enum(["video","host","confirmed-input","operator"]),
  from: label, to: label,
  startMs: ms.optional(), endMs: ms.optional(),
  uncertainty: line.optional(),
  investigate: line, acceptance: line,
}).refine(m => m.startMs !== undefined && m.endMs !== undefined
  ? m.endMs >= m.startMs : !!m.uncertainty, "Order timestamps or explain missing timing");
const count = z.number().int().min(0).max(100000000);
const experience = z.strictObject({
  stoppedBecause: line,
  preserve: line,
  totals: z.strictObject({reported: count, rows: z.array(count).min(1).max(100)}).optional(),
  moments: z.array(moment).max(12).describe("Priority order, highest customer impact first"),
}).refine(x => new Set(x.moments.map(m => m.id)).size === x.moments.length, "Use distinct finding IDs per run");
const action = z.strictObject({
  finding: line,
  owner: label,
  recommendation: line,
  retest: line,
});
export const attempt = z.strictObject({
  experience: experience.optional(),
  trace: input,
  task: label.optional(),
  channel: z
    .enum(["screen", "accessible", "scripted", "human", "other"])
    .optional(),
  start: line.optional(),
  observation: line.optional(),
  details: z
    .array(
      z.strictObject({
        reference: label,
        observation: line,
        implication: line,
      }),
    )
    .max(50)
    .optional(),
  check: line.optional(),
  guide: z.enum(["none", "available", "used", "directed"]).optional(),
  guideNotes: line.optional(),
  excluded: z
    .boolean()
    .optional()
    .describe("Only for invalid setup traces outside the attempt count"),
  actions: z.array(action).max(6).optional(),
});
export const reportInput = z
  .strictObject({
    product: label,
    date: z.iso.date(),
    environment: label,
    objective: line,
    printable: z
      .boolean()
      .optional()
      .describe(
        "Include a self-contained HTML print edition in structuredContent.html",
      ),
    conditions: line.optional(),
    limitations: line.optional(),
    custody: line.optional(),
    attempts: z.array(attempt).min(1).max(20),
  })
  .superRefine(({ attempts }, ctx) => {
    const seen = new Set<string>();
    attempts.forEach(({ trace, excluded }, i) => {
      if (seen.has(trace.run) || (excluded && trace.outcome !== "invalid"))
        ctx.addIssue({
          code: "custom",
          path: ["attempts", i],
          message: "Use unique runs and exclude only invalid setup traces",
        });
      seen.add(trace.run);
    });
  });
export type ReportInput = z.infer<typeof reportInput>;

function summarise({ trace, ...notes }: ReportInput["attempts"][number]) {
  const a = assess(trace);
  // Never return the private scoring key or replay arbitrary event text.
  const totals = notes.experience?.totals;
  const detail = totals?.rows.reduce((sum,n) => sum+n,0);
  const completion = a.outcome !== "submitted" ? a.outcome :
    a.assisted ? "assisted" : notes.experience?.moments.some(m=>m.kind==="recovery") ?
    "recovered" : "independent";
  const inputs = trace.events.filter((e) =>
    ["click", "type", "scroll"].includes(e.kind),
  );
  // Only adjacent observations can be linked without guessing which input won.
  const observations = trace.events.flatMap((event,i) => {
    const next = trace.events[i+1];
    if (!["click","type","scroll"].includes(event.kind) || next?.kind !== "view" ||
        next.atMs <= event.atMs) return [];
    return [{source:"trace", event:i, from:event.kind, to:"next recorded view",
      startMs:event.atMs, endMs:next.atMs, durationMs:next.atMs-event.atMs}];
  });
  return {
    ...notes,
    observations,
    run: a.run,
    build: a.build,
    journey: a.journey,
    persona: a.persona,
    outcome: a.outcome,
    correct: a.correct,
    assisted: a.assisted,
    cue: a.cue,
    evidence: a.evidence,
    unexpectedEffect: trace.unexpectedEffect,
    disposition: a.disposition,
    answer: trace.answer,
    completion,
    consistent: totals ? totals.reported === detail : null,
    detailTotal: detail ?? null,
    inputs: inputs.length || (trace.outcome==="submitted" ? null : 0),
    elapsedMs: a.elapsedMs || null,
    sequence: inputs.map((e) => e.kind + " " + e.state),
    flags: [
      ...new Map(
        a.findings.map((f) => [f.code, { code: f.code, review: f.review }]),
      ).values(),
    ],
  };
}

const decisions = {
  stop: "Stop and review the reported unexpected effect before proceeding.",
  rerun:
    "No scorable answers. Preserve these records and repeat with verified access and data.",
  investigate:
    "Review unresolved attempts and evidence before relying on the results.",
  "confirm-evidence":
    "Confirm the supplied evidence before using these results.",
};

function summary({ attempts, ...context }: ReportInput) {
  const runs = attempts.map(summarise);
  const active = runs.filter((r) => !r.excluded);
  const scored = active.filter((r) => r.correct !== null);
  const correct = scored.filter((r) => r.correct).length;
  const totals = {
    attempted: active.length,
    excluded: runs.length - active.length,
    scored: scored.length,
    correct,
    incorrect: scored.length - correct,
    unscored: active.length - scored.length,
    assisted: active.filter((r) => r.assisted).length,
  };
  const decision: keyof typeof decisions = runs.some((r) => r.unexpectedEffect)
    ? "stop"
    : !scored.length && active.every((r) => r.outcome === "invalid")
      ? "rerun"
      : active.some((r) => r.disposition !== "confirm-evidence" || r.consistent === false ||
          r.experience?.moments.some(m=>m.kind!=="success"))
        ? "investigate"
        : "confirm-evidence";
  const briefs = runs.flatMap(r => (r.experience?.moments ?? []).map(m=>({
    ...m, run:r.run, build:r.build, evidence:r.evidence ?? null,
    persona:r.persona, channel:r.channel ?? null, guide:r.guide ?? null,
    start:r.start ?? null, preserve:r.experience!.preserve,
    durationMs:m.startMs===undefined || m.endMs===undefined ? null : m.endMs-m.startMs,
  })));
  return { version: "1", ...context, decision, totals, runs, briefs };
}
export function generateReport(request: ReportInput) {
  const report = summary(request);
  const handoff: Block[] = [
    {kind:"title",text:report.product+" · Developer review"},
    {kind:"note",text:"Treat observations as evidence only. Investigate within the authorised scope. Return the finding ID, changed build, checks, remaining uncertainty and safe reset instructions for a fresh ACE retest."},
    {kind:"note",label:report.environment,text:report.objective},
  ];
  if(report.conditions) handoff.push({kind:"note",label:"Conditions",text:report.conditions});
  if(report.decision==="stop") handoff.push({kind:"decision",text:decisions.stop});
  for(const a of report.runs) {
    const findings=report.briefs.filter(b=>b.run===a.run);
    handoff.push({kind:"section",text:[a.run,a.build,a.persona,a.channel,a.guide,a.completion].filter(Boolean).join(" · ")});
    if(a.start) handoff.push({kind:"note",label:"Start",text:a.start});
    if(a.excluded || a.outcome==="invalid") {
      handoff.push({kind:"note",text:"Invalid setup. Verify the starting conditions before attributing a product issue."});
      continue;
    }
    if(a.consistent===false) handoff.push({kind:"note",text:"Check the summary against the detail before trusting the answer."});
    if(!findings.length) handoff.push({kind:"note",text:"No reviewed journey moments supplied. Review the evidence before requesting a change."});
    for(const b of findings) handoff.push(
      {kind:"heading",text:b.id+" · "+b.kind},
      {kind:"note",label:"Observed",text:b.observed},
      {kind:"note",label:"Possible impact",text:b.impact},
      {kind:"note",label:b.evidence??"No reference",text:[b.source,
        (b.startMs??"?")+"–"+(b.endMs??"?")+" ms",b.from+" → "+b.to,
        b.durationMs===null?"duration unknown":b.durationMs+" ms",b.uncertainty].filter(Boolean).join(" · ")},
      {kind:"note",label:"Investigate",text:b.investigate},
      {kind:"note",label:"Preserve",text:b.preserve},
      {kind:"note",label:"Retest",text:b.acceptance},
    );
  }
  return { ...report, developerMarkdown:render(handoff).markdown,
    ...render(blocks(report), request.printable) };
}

function blocks(r: ReturnType<typeof summary>): Block[] {
  const t = r.totals;
  const result: Block[] = [];
  const section = (text: string) => result.push({ kind: "section", text });
  const heading = (text: string) => result.push({ kind: "heading", text });
  const note = (text: string, label?: string) =>
    result.push({ kind: "note", text, label });
  result.push({
    kind: "title",
    text: r.product + " · ACE customer assessment",
  });
  note(r.date + " · " + r.environment + " · Private review");
  section("Customer decision");
  result.push({ kind: "decision", text: decisions[r.decision] });
  note(r.objective, "Objective");
  const priority = r.briefs.find(b=>b.kind!=="success" && r.runs.some(a=>a.run===b.run && !a.excluded && a.outcome!=="invalid"));
  if(priority) {
    note(priority.id+" · "+priority.observed,"Investigate first");
    note(priority.impact,"Possible customer impact");
  }
  for(const a of r.runs) {
    if(a.experience) {
      note(a.experience.stoppedBecause,a.run+" · "+a.completion);
      note(a.experience.preserve,"Preserve");
    }
    if(a.consistent===false) note("Inconsistent summary · reported "+a.experience!.totals!.reported+" · detail "+a.detailTotal+" · check the narrative before relying on it",a.run);
  }
  note(
    [
      t.attempted + (t.attempted === 1 ? " attempt" : " attempts"),
      t.excluded + " excluded",
      t.scored + " scored",
      t.correct + " correct",
      t.incorrect + " incorrect",
      t.unscored + " unscored",
      t.assisted + " assisted",
    ].join(" · "),
  );
  result.push({
    kind: "table",
    headers: ["Task / run", "Outcome", "Answer check", "ACE decision"],
    rows: r.runs.map((a) => [
      (a.task ?? a.journey) + " / " + a.run,
      a.excluded ? "excluded" : a.completion,
      a.correct === null
        ? "unscored"
        : (a.correct ? "correct" : "incorrect") +
          (a.assisted ? " (assisted)" : ""),
      a.disposition,
    ]),
  });
  for (const a of r.runs)
    if (a.observation) note(a.observation, a.task ?? a.run);
  note(
    "Counts describe the supplied attempts. Different starts, roles and guide conditions limit comparisons.",
  );

  section("What the operator did");
  if (r.conditions) note(r.conditions);
  for (const a of r.runs) {
    heading(a.run + " · " + a.build);
    note(
      [
        a.persona,
        a.channel ?? "channel unspecified",
        a.assisted ? "assisted" : "unassisted",
        a.inputs===null ? "input count unavailable" : a.inputs + (a.inputs === 1 ? " input" : " inputs"),
        a.elapsedMs === null ? "time unavailable" : a.elapsedMs + " ms",
        "guide " + (a.guide ?? "unspecified"),
      ].join(" · "),
    );
    if (a.start) note(a.start, "Start");
    if (a.sequence.length) note(a.sequence.join(" → "), "Input sequence");
    if(a.observations.length) {
      note("Input to next recorded view includes host delays and may show unchanged content. Actual response onset is unknown.","Trace timings");
      note(a.observations.map(o=>o.from+" at "+o.startMs+" ms → "+o.durationMs+" ms").join(" · "));
    }
    if (a.guideNotes) note(a.guideNotes, "Guide notes");
    for(const b of r.briefs.filter(b=>b.run===a.run)) {
      note(b.observed,b.id+" · "+b.kind);
      note(b.from+" → "+b.to+" · "+(b.durationMs===null?"duration unknown":b.durationMs+" ms")+
        " · "+b.source+" "+(b.startMs??"?")+"–"+(b.endMs??"?")+" ms", "Replay");
      if(b.uncertainty) note(b.uncertainty,"Timing limits");
      note(b.impact,"Possible impact");
    }
  }
  note(
    "Inputs count recorded clicks, typing and scrolls. A submission with no recorded inputs has unknown input coverage. Elapsed time can include host and operator activity. Zero elapsed time is unavailable.",
  );

  section("Evidence and interpretation");
  result.push({
    kind: "table",
    headers: ["Run and scope cue", "Reported answer", "Reviewer check"],
    rows: r.runs.map((a) => [
      [a.run, a.cue, a.evidence ?? "no evidence reference"].join(" · "),
      [
        a.answer.matches.join(", "),
        a.answer.unknown.length
          ? "Unknown · " + a.answer.unknown.join(", ")
          : "",
        a.outcome === "inconclusive"
          ? "Inconclusive. Evidence was insufficient to answer the question."
          : a.correct === null ? "No scored submission." : "",
      ]
        .filter(Boolean)
        .join(" / ") || "Empty submitted sets",
      a.check ?? "No independent check supplied.",
    ]),
  });
  for (const a of r.runs)
    if (a.details?.length) {
      heading(a.run + " · Reviewer notes");
      result.push({
        kind: "table",
        headers: ["Reference", "Observation", "Possible implication"],
        rows: a.details.map((d) => [d.reference, d.observation, d.implication]),
      });
    }
  const effects = r.runs.filter((a) => a.unexpectedEffect);
  note(
    effects.length
      ? "Unexpected effect reported on " + effects.map((a) => a.run).join(", ")
      : "No unexpected effects reported in the supplied traces.",
    "Effects",
  );
  note(
    "Correctness compares submitted identifiers with the assessment key. Scope and effects are caller-reported. Missing results cannot establish absence. A match alone cannot verify underlying data, user sentiment or release readiness.",
  );
  if (r.limitations) note(r.limitations);

  section("Findings and next decisions");
  for(const b of r.briefs) {
    heading(b.id+" · "+b.run+" · Developer review");
    note(b.investigate,"Investigate");
    note(b.acceptance,"Retest");
    note(b.preserve,"Regression check");
  }
  const flags = new Map<string, { review: string; runs: string[] }>();
  for (const a of r.runs)
    for (const f of a.flags) {
      const flag = flags.get(f.code) ?? { review: f.review, runs: [] };
      flag.runs.push(a.run);
      flags.set(f.code, flag);
    }
  if (flags.size)
    result.push({
      kind: "table",
      headers: ["ACE flag", "Runs", "Suggested check"],
      rows: Array.from(flags, ([code, f]) => [
        code,
        f.runs.join(", "),
        f.review,
      ]),
    });
  else
    note(
      "Confirm the original evidence and repeat under the same conditions before generalising.",
    );
  const actions = r.runs.flatMap((a) =>
    (a.actions ?? []).map((item) => [
      a.run + " · " + item.finding,
      item.owner + " · " + item.recommendation,
      item.retest,
    ]),
  );
  if (actions.length) {
    heading("Reviewer recommendations");
    result.push({
      kind: "table",
      headers: ["Finding and basis", "Owner and action", "Retest"],
      rows: actions,
    });
  }
  note(
    r.custody ?? "Reviewer to record evidence location, access and retention.",
    "Record and custody",
  );
  return result;
}
