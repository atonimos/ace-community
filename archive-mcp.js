import { z } from "zod";
import { collectEvidence, verifyEvidence } from "./archive.js";
import { dispatch, record, progress } from "./commission.ts";
import { line } from "./report.ts";
import { render } from "./report-render.ts";
import { isDeepStrictEqual } from "node:util";

const pinSchema = z.strictObject({
  study: z.string().min(1).max(128),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});

function reassess({ plan, records }) {
  const study = { plan, runs: [] };
  for (const input of records) {
    dispatch(study, input.setup);
    record(study, input.record);
  }
  const { report } = progress(study);
  if (!report) throw Error("Incomplete replay");
  return report;
}

export function registerEvidence(server, directory, baseline) {
  function tool(name, description, inputSchema, run) {
    server.registerTool(
      "ace_evidence_" + name,
      { description, inputSchema },
      async (args) => {
        try {
          const data = await run(args);
          return {
            content: [{ type: "text", text: JSON.stringify(data) }],
            structuredContent: data,
          };
        } catch {
          return {
            isError: true,
            content: [
              {
                type: "text",
                text: "Evidence operation failed. Check the configured archive, study and trusted receipt.",
              },
            ],
          };
        }
      },
    );
  }
  tool(
    "collect",
    "Seal the configured local study and retain the returned receipt separately.",
    z.strictObject({}),
    () => collectEvidence(directory),
  );
  tool(
    "verify",
    "Rehash all indexed inputs against a trusted receipt.",
    pinSchema,
    async (pin) => {
      const { manifest } = await verifyEvidence(directory, pin);
      return {
        ...pin,
        verified: true,
        files: manifest.files.length,
        frames: manifest.runs.map((r) => r.frames.length),
        withoutOffset: manifest.runs.map(
          (r) => r.frames.filter((frame) => frame.offsetMs === null).length,
        ),
      };
    },
  );
  tool(
    "replay",
    "Verify and reassess saved records offline. Includes a run-level media index. Never executes recorded inputs.",
    pinSchema,
    async (pin) => {
      const { plan, records, manifest } = await verifyEvidence(directory, pin);
      const report = reassess({ plan, records });
      return { receipt: pin, report, timeline: manifest.runs };
    },
  );
  if (baseline) tool(
    "retest",
    "Verify both local archives and compare the same finding after an authorised change. Reviewer judgement only. Never runs actions.",
    z.strictObject({
      before: pinSchema, after: pinSchema, finding: z.string().regex(/^[A-Za-z0-9_.-]{1,48}$/),
      slot: z.union([z.literal(1), z.literal(2)]),
      change: line, checks: line, reason: line,
      exercised: z.boolean(), conditionsMatched: z.boolean(), regressionsChecked: z.boolean(),
      judgement: z.enum(["resolved","improved","unchanged","worse","inconclusive"]),
    }),
    async args => {
      const first = await verifyEvidence(baseline, args.before);
      const last = await verifyEvidence(directory, args.after);
      const a = first.plan, b = last.plan;
      if (a.study === b.study || a.build === b.build ||
          first.records.some(x => last.records.some(y => x.setup.context === y.setup.context)))
        throw Error("Use distinct studies, revisions and fresh contexts");
      function extract(snapshot) {
        const report = reassess(snapshot);
        const run = report.runs[args.slot-1];
        const moment = report.briefs.find(m=>m.run===run?.run && m.id===args.finding);
        if (!moment) throw Error("Missing finding or run");
        return {moment, outcome:run.completion, correct:run.correct,
          consistent:run.consistent, cue:run.cue, assisted:run.assisted,
          elapsedMs:run.elapsedMs, inputs:run.inputs,
          effects:report.runs.some(r=>r.unexpectedEffect)};
      }
      const before = extract(first), after = extract(last);
      const limits = [];
      for (const key of ["product","environment","objective","persona","journey","expected",
        "start","channel","mode","guide","conditions","maxInputs","maxSeconds"])
        if (!isDeepStrictEqual(a[key],b[key])) limits.push("Changed "+key);
      if (!args.exercised) limits.push("Original condition untested");
      if (!args.conditionsMatched) limits.push("Conditions unconfirmed");
      if (!args.regressionsChecked) limits.push("Regression checks outstanding");
      if (before.effects || after.effects) limits.push("Unexpected effect requires review");
      if ([before,after].some(x=>!x.moment.evidence || x.outcome==="invalid"))
        limits.push("Invalid setup or missing reference");
      if (["resolved","improved"].includes(args.judgement)) {
        if (!after.correct || after.assisted || after.cue!=="visible" ||
            after.consistent===false || (before.consistent!==null && after.consistent===null))
          limits.push("Independent result, scope or consistency unconfirmed");
        if (args.judgement==="resolved" && after.moment.kind!=="success")
          limits.push("Successful resolution unconfirmed");
      }
      const status = limits.length ? "inconclusive" : args.judgement;
      const blocks = [
        {kind:"title",text:a.product+" · "+args.finding+" · Retest"},
        {kind:"decision",text:status+" · Reviewer judgement in tested conditions"},
        {kind:"note",label:"Change",text:args.change},
        {kind:"note",label:"Original acceptance",text:before.moment.acceptance},
        {kind:"note",label:"Preserve",text:before.moment.preserve},
        ...[before,after].flatMap(({moment:m,outcome,elapsedMs,inputs,correct,cue,consistent})=>[
          {kind:"heading",text:m.build+" · "+m.run+" · "+outcome},
          {kind:"note",text:m.observed},
          {kind:"note",text:[m.evidence,m.source,m.from+" → "+m.to,
            (m.startMs??"?")+"–"+(m.endMs??"?")+" ms",m.durationMs===null?"unknown duration":m.durationMs+" ms",
            m.uncertainty].filter(Boolean).join(" · ")},
          {kind:"note",text:"Whole run "+(elapsedMs??"unknown")+" ms · inputs "+(inputs??"unknown")+
            " · correct "+(correct??"unscored")+" · scope "+cue+" · consistent "+(consistent??"unchecked")},
        ]),
        {kind:"note",label:"Checks",text:args.checks},
        {kind:"note",label:"Reviewer reasoning",text:args.reason},
        ...limits.map(text=>({kind:"note",label:"Limit",text})),
      ];
      return {review:args, status, limits, before, after, ...render(blocks,true)};
    },
  );
}
