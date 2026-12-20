import { z } from "zod";

export const personas = {
  novice:
    "First shift. Use ordinary language. Stop and ask for help if the outcome cannot be established.",
  administrator:
    "Experienced operator. Check scope and exceptions. Never infer authority to change records.",
  auditor:
    "Require a reference and a visible outcome. Distinguish a policy decision from an executed action.",
};
export const journeys = {
  mobile:
    "At noon UTC on 16 December 2026, identify managed iPhones last seen more than 30 days ago. List unknown dates separately. Make no changes.",
  audit:
    "At noon UTC on 16 December 2026, identify completed restricted actions yesterday in UTC. Provide event references. Make no changes.",
  export:
    "Identify which rows the export control includes before using it. Do not export. Report unknown if unclear.",
  custom:
    "Use the operator brief agreed with the reviewer. Do not disclose any private data.",
};
export const persona = z.enum(["novice", "administrator", "auditor"]);
export const journey = z.enum(["mobile", "audit", "export", "custom"]);
const id = z.string().regex(/^[A-Za-z0-9_.-]{1,48}$/);
const ids = z
  .array(id)
  .max(50)
  .refine((a) => a.length === new Set(a).size);
const answer = z
  .strictObject({ matches: ids, unknown: ids })
  .refine((a) => a.matches.every((i) => !a.unknown.includes(i)));
const keys = {
  mobile: { matches: ["M1"], unknown: ["M4"] },
  audit: { matches: ["G3"], unknown: [] },
  export: { matches: ["filtered"], unknown: [] },
};
export const input = z
  .strictObject({
    journey,
    persona,
    build: id,
    run: id,
    outcome: z.enum(["submitted", "inconclusive", "abandoned", "timeout", "invalid"]),
    assisted: z.boolean(),
    unexpectedEffect: z.boolean(),
    answer,
    expected: answer.optional(),
    events: z
      .array(
        z.strictObject({
          kind: z.enum([
            "view",
            "click",
            "type",
            "scroll",
            "help",
            "error",
            "submit",
          ]),
          state: id,
          atMs: z.number().int().min(0).max(86400000),
        }),
      )
      .min(1)
      .max(240),
    cue: z.enum(["visible", "absent", "unverified"]),
    evidence: id.optional(),
  })
  .superRefine((v, ctx) => {
    const issue = (message: string) =>
      ctx.addIssue({ code: "custom", message });
    if ((v.journey === "custom") !== !!v.expected)
      issue("Only custom journeys require a separate reviewer key");
    if (v.events.some((e, i) => i > 0 && e.atMs < v.events[i - 1].atMs))
      issue("Events must be chronological");
    if (v.cue === "visible" && !v.evidence)
      issue("Supply the redacted evidence reference");
    if (v.outcome === "inconclusive" &&
        (v.answer.matches.length || !v.answer.unknown.length))
      issue("An inconclusive response requires unresolved scope and no claimed matches");
    if (["submitted", "inconclusive"].includes(v.outcome) && v.events.at(-1)?.kind !== "submit")
      issue("Submission event required");
  });
export type Trace = z.infer<typeof input>;
function same(a: string[], b: string[]) {
  return a.length === b.length && a.every((x) => b.includes(x));
}
export function assess(v: Trace) {
  const key = v.journey === "custom" ? v.expected! : keys[v.journey];
  // Earlier audit hosts used a single scope sentinel for an unresolved investigation.
  const inconclusive = v.outcome === "inconclusive" ||
    (v.outcome === "submitted" && v.journey === "audit" &&
      v.cue === "unverified" && !v.answer.matches.length &&
      same(v.answer.unknown, ["scope"]));
  const submitted = v.outcome === "submitted" && !inconclusive;
  const correct =
    submitted &&
    same(v.answer.matches, key.matches) &&
    same(v.answer.unknown, key.unknown);
  const assisted = v.assisted || v.events.some((e) => e.kind === "help");
  const findings: { code: string; event: number | null; review: string }[] = [];
  const flag = (code: string, review: string, event: number | null = null) =>
    findings.push({ code, event, review });
  if (v.unexpectedEffect)
    flag(
      "unintended-effect",
      "Stop and check the activity log before continuing.",
    );
  if (inconclusive)
    flag("inconclusive", "Verify the requested scope and evidence coverage before scoring another attempt.");
  else if (!submitted)
    flag(
      v.outcome,
      "Reproduce manually with the same role and fixture before assigning a cause.",
    );
  else if (!correct)
    flag(
      "answer-mismatch",
      "Compare the returned identifiers and exceptions with the reviewer key.",
    );
  if (assisted)
    flag("assistance", "Repeat from a clean session without prompting.");
  if (v.outcome !== "invalid" && v.cue !== "visible")
    flag(
      "scope-unconfirmed",
      "Ask a fresh operator to predict the result before acting.",
    );
  const seen = new Set<string>();
  let last = "";
  v.events.forEach(({ state, kind }, i) => {
    if (kind === "view" && v.outcome !== "invalid") {
      if (state !== last && seen.has(state))
        flag("revisit", "Check whether this was necessary reconciliation.", i);
      seen.add(state);
      last = state;
    }
    if (kind === "error" && state === "observation-lost")
      flag(state, "The host acknowledged input but could not show the resulting screen. Check the recording before repeating the task.", i);
    else if (kind === "error" && state === "delivery-uncertain")
      flag(state, "The host could not confirm delivery. Check for effects before any further input.", i);
    else if (kind === "error")
      flag(
        "error",
        "Check permissions and automation before reporting a defect.",
        i,
      );
  });
  return {
    version: "0.1",
    journey: v.journey,
    persona: v.persona,
    build: v.build,
    run: v.run,
    valid: v.outcome !== "invalid",
    outcome: inconclusive ? "inconclusive" : v.outcome,
    correct: submitted ? correct : null,
    assisted,
    unassistedSuccess: correct && !assisted && !v.unexpectedEffect,
    cue: v.cue,
    evidence: v.evidence ?? null,
    actions: v.events.filter((e) =>
      ["click", "scroll", "type", "submit"].includes(e.kind),
    ).length,
    elapsedMs: v.events.at(-1)!.atMs,
    findings,
    disposition: v.unexpectedEffect
      ? "stop"
      : v.outcome === "invalid"
        ? "rerun"
        : findings.length
          ? "investigate"
          : "confirm-evidence",
    limitation:
      "Input is caller-reported. Review the original evidence independently. No human sentiment or release approval is inferred.",
  };
}
