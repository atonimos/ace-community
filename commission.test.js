import test from "node:test";
import assert from "node:assert/strict";
import {
  commissionInput,
  dispatchInput,
  recordInput,
  dispatch,
  record,
  progress,
} from "./commission.ts";
const plan = {
  study: "windows",
  product: "MobileInsync",
  environment: "Development",
  date: "2026-12-17",
  objective: "Which Windows policies differ between the two fictional labs?",
  build: "dev-1",
  persona: "administrator",
  journey: "custom",
  expected: { matches: ["secret"], unknown: [] },
  start: "Same signed-in overview",
  channel: "screen",
  mode: "paired",
  guide: "manual-v1",
};
const state = () => ({ plan: commissionInput.parse(plan), runs: [] });
test("a contaminated, late and mismatched attempt still yields a report", () => {
  const s = state();
  s.plan = commissionInput.parse({
    ...plan,
    mode: "unaided",
    guide: undefined,
  });
  start(s);
  finish(s, {
    ...completion,
    result: {
      ...completion.result,
      guideUsed: true,
      channel: "accessible",
      events: [{ kind: "submit", state: "late", atMs: 601000 }],
    },
  });
  assert.equal(progress(s).report.totals.scored, 0);
  assert.match(progress(s).report.markdown, /guide contamination/);
});
const setup = {
  study: plan.study,
  run: "windows.1",
  context: "fresh1",
  isolated: true,
  startConfirmed: true,
  channel: "screen",
  guideAvailable: false,
};
const completion = {
  study: plan.study,
  run: setup.run,
  context: setup.context,
  result: {
    outcome: "submitted",
    answer: plan.expected,
    events: [{ kind: "submit", state: "done", atMs: 100 }],
    assisted: false,
    unexpectedEffect: false,
    guideUsed: false,
    channel: "screen",
  },
  review: { cue: "visible", evidence: "check-1" },
};
const start = (s, args = setup) => dispatch(s, dispatchInput.parse(args));
const finish = (s, args = completion) => record(s, recordInput.parse(args));
test("capture targets one cropped window, excludes audio and rejects unsafe inputs", async () => {
  const { captureArgs } = await import("./window-capture.js");
  const options = { hwnd: 421, crop: [1200, 640, 8, 160], file: "run.mkv" };
  const args = captureArgs(options);
  assert.match(args.join(" "), /gfxcapture=hwnd=421:.*crop=1200:640:8:160/);
  assert.ok(args.includes("-an") && args.includes("-n"));
  assert.equal(args.at(-1), "pipe:1");
  for (const change of [{ hwnd: 0 }, { hwnd: "desktop" }, { crop: [1] },
    { crop: [1200, 641, 8, 160] }, { file: "../run.mkv" }, { file: "-x.mkv" }])
    assert.throws(() => captureArgs({ ...options, ...change }));
});
test("controller readiness fails closed before dispatch and releases the session", async () => {
  const { runStudy } = await import("./orchestrate.js");
  for (const ready of [false, true, null]) {
    const calls = [];
    let signal;
    const client = {
      async callTool({ name }) {
        calls.push(name);
        if (name === "ace_dispatch") throw Error("dispatched");
        return { structuredContent: progress(state()) };
      },
    };
    const host = {
      async prepare() {
        return {
          ...setup,
          preflightTimeoutMs: 20,
          preflight(s) {
            signal = s;
            return ready ?? new Promise(() => {});
          },
          close() { calls.push("close"); },
        };
      },
    };
    await assert.rejects(runStudy(client, plan, host), ready ? /dispatched/ : /preflight/);
    assert.deepEqual(calls, ready
      ? ["ace_commission", "ace_dispatch", "close"]
      : ["ace_commission", "close"]);
    assert.equal(signal.aborted, ready === null);
  }
});
test("paired operators get one clean assignment each and a final report", () => {
  const s = state();
  assert.equal(progress(s).phase, "ready");
  const packet = start(s);
  assert.equal(packet.objective, plan.objective);
  assert.doesNotMatch(
    JSON.stringify(packet),
    /secret|manual-v1|"expected"|paired/,
  );
  assert.deepEqual(start(s), packet);
  assert.throws(() => start(s, { ...setup, context: "other" }));
  assert.throws(() => finish(s, { ...completion, context: "other" }));
  finish(s);
  assert.equal(progress(s).phase, "ready");
  assert.equal(progress(s).run, "windows.2");
  const next = { ...setup, run: "windows.2", guideAvailable: true };
  assert.throws(() => start(s, next));
  const guided = start(s, { ...next, context: "fresh2" });
  assert.equal(guided.guide, plan.guide);
  assert.doesNotMatch(JSON.stringify(guided), /secret|check-1|fresh1/);
  finish(s, {
    ...completion,
    run: next.run,
    context: "fresh2",
    result: {
      ...completion.result,
      guideUsed: true,
      guideNotes: "Read scope guidance",
    },
  });
  const end = progress(s);
  assert.equal(end.phase, "complete");
  assert.deepEqual(
    end.report.runs.map((r) => r.guide),
    ["none", "used"],
  );
  assert.equal(end.report.totals.correct, 2);
  assert.throws(() => start(s));
});
test("preflight enforces access, channel, guide and private key boundaries", () => {
  for (const patch of [
    { channel: "accessible" },
    { isolated: false },
    { startConfirmed: false },
    { guideAvailable: true },
    { run: "windows.2" },
  ])
    assert.throws(() => start(state(), { ...setup, ...patch }));
  for (const patch of [
    { expected: undefined },
    { guide: undefined },
    { mode: "unaided" },
    { study: "a/b" },
  ])
    assert.throws(() => commissionInput.parse({ ...plan, ...patch }));
  assert.throws(() => finish(state()));
});
test("invalid evidence is retained, budget excess cannot score and effects stop the pair", () => {
  for (const [change, status] of [
    [{ channel: "accessible" }, "invalid"],
    [{ guideUsed: true }, "invalid"],
    [{ events: [{ kind: "submit", state: "late", atMs: 601000 }] }, "timeout"],
    [
      {
        events: Array.from({ length: 31 }, (_, i) => ({
          kind: "click",
          state: "x",
          atMs: i,
        })),
        outcome: "abandoned",
      },
      "timeout",
    ],
    [{ unexpectedEffect: true }, "submitted"],
  ]) {
    const s = state();
    start(s);
    finish(s, { ...completion, result: { ...completion.result, ...change } });
    assert.equal(s.runs[0].attempt.trace.outcome, status);
    if (change.unexpectedEffect) {
      assert.equal(progress(s).phase, "stopped");
      assert.equal(progress(s).report.decision, "stop");
      assert.throws(() =>
        start(s, {
          ...setup,
          run: "windows.2",
          context: "two",
          guideAvailable: true,
        }),
      );
    }
  }
});
