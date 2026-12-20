import { test } from "node:test";
import assert from "node:assert/strict";
import { generateReport, reportInput } from "./report.ts";
import trace from "./trace.json" with { type: "json" };
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const request = {
  product: "Example",
  date: "2026-12-17",
  environment: "Development",
  objective: "Which records apply?",
  attempts: [{ trace }],
};
const generate = (args) => generateReport(reportInput.parse(args));
test("print edition preserves the decision and escapes notes, findings and evidence", () => {
  const attack = "<img src=x onerror=alert(1)>";
  const args = {
    ...request,
    product: attack,
    printable: true,
    attempts: [
      {
        trace,
        guide: "used",
        guideNotes: attack,
        details: [
          { reference: "R1", observation: attack, implication: "Check scope" },
        ],
        actions: [
          {
            finding: "Evidence gap",
            owner: "Reviewer",
            recommendation: attack,
            retest: "Repeat once",
          },
        ],
      },
    ],
  };
  const r = generate(args);
  assert.equal(generate(request).html, undefined);
  assert.match(r.html, /&lt;img/);
  assert.doesNotMatch(r.html, /<img|<script|file:\/\//);
  assert.equal(r.html.match(/<h2>/g).length, 4);
  assert.match(r.html, /Content-Security-Policy/);
  for (const result of [r.html, r.markdown]) {
    assert.match(result, /Check scope/);
    assert.match(result, /Repeat once/);
    assert.match(result, /guide used/);
  }
});
test("stdio report is reviewer-only and rejects untrusted scores", async (t) => {
  for (const operator of [true, false]) {
    const client = new Client({ name: "portable-review", version: "1" });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: ["stdio.js", ...(operator ? ["--operator"] : [])],
      }),
    );
    t.after(() => client.close());
    const tool = (await client.listTools()).tools.find(
      (x) => x.name === "ace_report",
    );
    assert.equal(!!tool, !operator);
    const call = (args) =>
      client.callTool({ name: "ace_report", arguments: args });
    if (operator) {
      assert.ok((await call(request)).isError);
      continue;
    }
    assert.ok(tool.inputSchema.properties.attempts);
    for (const attempts of [
      [{ trace, correct: true }],
      [{ trace }, { trace }],
      [{ trace: { ...trace, expected: undefined } }],
    ])
      assert.ok((await call({ ...request, attempts })).isError);
    const reply = await call(request);
    assert.deepEqual(reply.structuredContent, generate(request));
    assert.equal(reply.content[0].text, generate(request).markdown);
  }
});
test("report separates scoring, assistance, scope and setup without revealing keys", () => {
  const attempts = [
    { trace },
    {
      trace: {
        ...trace,
        run: "two",
        expected: { matches: ["private-key"], unknown: [] },
      },
    },
    {
      trace: {
        ...trace,
        run: "three",
        outcome: "abandoned",
        events: trace.events.slice(0, -1),
      },
    },
    {
      trace: {
        ...trace,
        run: "four",
        outcome: "invalid",
        events: [{ kind: "error", state: "setup", atMs: 0 }],
      },
      excluded: true,
    },
    {
      trace: {
        ...trace,
        run: "five",
        events: [{ kind: "help", state: "start", atMs: 0 }, ...trace.events],
      },
    },
  ];
  const r = generate({ ...request, attempts });
  assert.deepEqual(r.totals, {
    attempted: 4,
    excluded: 1,
    scored: 3,
    correct: 2,
    incorrect: 1,
    unscored: 1,
    assisted: 1,
  });
  assert.equal(r.runs[0].cue, "absent");
  assert.equal(r.runs[0].inputs, 1);
  assert.equal(r.runs[2].correct, null);
  assert.equal(r.runs[3].elapsedMs, null);
  assert.equal(r.runs[4].assisted, true);
  assert.equal(r.decision, "investigate");
  assert.doesNotMatch(JSON.stringify(r), /private-key/);
  assert.deepEqual(generate({ ...request, attempts }), r);
});
test("invalid attempts cannot be scored and safety stops take priority", () => {
  const attempt = {
    trace: {
      ...trace,
      outcome: "invalid",
      events: [{ kind: "error", state: "access", atMs: 0 }],
    },
  };
  const r = generate({ ...request, attempts: [attempt] });
  assert.equal(r.decision, "rerun");
  assert.equal(r.totals.scored, 0);
  assert.match(r.markdown, /No scorable answers/);
  assert.equal(
    generate({
      ...request,
      attempts: [
        attempt,
        { trace: { ...trace, run: "danger", unexpectedEffect: true } },
      ],
    }).decision,
    "stop",
  );
});
test("reject invalid trace, duplicate runs, conflicting exclusions and unbounded or injected text", () => {
  for (const patch of [
    { attempts: [] },
    { attempts: [{ trace }, { trace }] },
    { attempts: [{ trace, excluded: true }] },
    { attempts: [{ trace: { ...trace, expected: undefined } }] },
    { date: "2026-02-30" },
    { objective: "x".repeat(1000) },
    { objective: "a\n# fake header" },
    { raw: "secret" },
  ])
    assert.throws(() => generate({ ...request, ...patch }));
  const r = generate({
    ...request,
    product: "<img src=x> [click](file:///x) | fake",
  });
  assert.doesNotMatch(r.markdown, /<img|\]\(file:| \| fake/);
  for (const title of [
    "Customer decision",
    "What the operator did",
    "Evidence and interpretation",
    "Findings and next decisions",
  ])
    assert.ok(r.markdown.includes("## " + title));
});

test("Gauntlet unresolved scope is unscored, distinct from a wrong or empty claim", () => {
  const { expected, ...base } = trace;
  const audit = {
    ...base, journey: "audit", cue: "unverified",
    answer: { matches: [], unknown: ["scope"] },
  };
  const result = generate({
    ...request, printable: true,
    attempts: [
      { trace: audit },
      { trace: { ...audit, run: "explicit", outcome: "inconclusive" } },
      { trace: { ...audit, run: "negative", answer: { matches: [], unknown: [] } } },
      { trace: { ...audit, run: "positive", answer: { matches: ["G1"], unknown: ["scope"] } } },
      { trace: { ...audit, run: "matched", answer: { matches: ["G3"], unknown: [] } } },
    ],
  });
  assert.deepEqual(result.runs.map(r => r.correct), [null, null, false, false, true]);
  assert.equal(result.totals.unscored, 2);
  assert.equal(result.totals.incorrect, 2);
  assert.equal(result.decision, "investigate");
  assert.match(result.html, /Inconclusive/);
  for (const run of result.runs.slice(0, 2)) {
    assert.ok(run.flags.some(f => f.code === "inconclusive"));
    assert.ok(!run.flags.some(f => f.code === "answer-mismatch"));
  }
  assert.throws(() => generate({ ...request, attempts: [{ trace: { ...audit,
    outcome: "inconclusive", answer: { matches: ["G1"], unknown: [] } } }] }));
});

test("MobileInsync retry shows recovery, timing provenance and an inconsistent total", () => {
  const experience = {
    stoppedBecause: "Completed after retry",
    preserve: "Withhold unlogged results",
    totals: { reported: 10, rows: [2,1,1,2,1,1,0,1] },
    moments: [{
      id: "MI-01", kind: "recovery", observed: "Comparing tenants",
      impact: "A customer might leave", source: "video",
      startMs: 59917, endMs: 63542, from: "Progress", to: "Verified",
      investigate: "Check activity logging", acceptance: "Show safe recovery"
    }]
  };
  const run = { trace: {...trace, evidence:"D", cue:"visible", events:[{kind:"view",state:"app",atMs:0},{kind:"submit",state:"done",atMs:217286}]}, experience };
  const check = () => generate({...request, printable:true, attempts:[run]});
  const r = check();
  assert.equal(r.runs[0].inputs, null);
  assert.equal(r.runs[0].completion, "recovered");
  assert.equal(r.runs[0].correct, true);
  assert.equal(r.runs[0].consistent, false);
  assert.equal(r.decision, "investigate");
  assert.equal(r.briefs[0].durationMs, 3625);
  assert.match(r.developerMarkdown,/Show safe recovery/);
  assert.doesNotMatch(r.developerMarkdown,/item1/);
  const plain=generate(request);
  assert.equal(plain.runs[0].observations[0].durationMs,300);
  assert.match(plain.markdown,/next recorded view/);
  for (const text of [r.markdown, r.html]) {
    assert.match(text,/3625 ms/);
    assert.match(text,/reported 10.*detail 9/);
    assert.match(text,/Show safe recovery/);
  }
  experience.moments[0].endMs = 2;
  assert.throws(check);
  experience.moments[0].endMs = 63542;
  experience.moments.push(experience.moments[0]);
  assert.throws(check);
});
