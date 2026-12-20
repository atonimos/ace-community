import test from "node:test";
import { runStudy } from "./orchestrate.js";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import example from "./docs/byoa/example-report.json" with { type: "json" };

async function connect(t, operator = false) {
  const c = new Client({ name: "independent-host", version: "1" });
  await c.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ["stdio.js", ...(operator ? ["--operator"] : [])],
    }),
  );
  t.after(() => c.close());
  return c;
}
const plan = {
  study: "demo",
  product: example.product,
  objective: example.objective,
  environment: example.environment,
  date: example.date,
  persona: "novice",
  build: "test",
  journey: "export",
  start: "Landing",
};
const setup = {
  study: "demo",
  run: "demo.1",
  context: "fresh",
  isolated: true,
  startConfirmed: true,
  channel: "screen",
  guideAvailable: false,
};
const { outcome, answer, events, assisted, unexpectedEffect, cue } =
  example.attempts[0].trace;
const evidence = {
  study: "demo",
  run: "demo.1",
  context: "fresh",
  result: {
    outcome,
    answer,
    events,
    assisted,
    unexpectedEffect,
    channel: "screen",
    guideUsed: false,
  },
  review: { cue },
};
test("automatic host delivers only the packet, closes each context and never repeats an active run", async (t) => {
  const c = await connect(t);
  const paired = { ...plan, mode: "paired", guide: "Reference-1" };
  const log = [];
  const host = {
    async prepare(next) {
      assert.equal(next.report, undefined);
      assert.equal(next.product, plan.product);
      assert.equal(next.build, plan.build);
      assert.equal(next.maxInputs, 30);
      log.push("prepare " + next.run);
      return {
        context: "ctx-" + next.run,
        channel: "screen",
        isolated: true,
        startConfirmed: true,
        guideAvailable: next.guideAvailable,
        async perform(packet, signal) {
          assert.equal(signal.aborted, false);
          assert.equal(packet.guide, next.guide);
          assert.equal(packet.start, undefined);
          assert.equal(packet.expected, undefined);
          assert.equal(packet.runs, undefined);
          log.push("perform");
          return { ...evidence.result, guideUsed: next.guideAvailable };
        },
        async close() {
          log.push("close");
        },
      };
    },
    async review() {
      log.push("review");
      return evidence.review;
    },
  };
  const response = await runStudy(c, paired, host);
  assert.equal(response.report.totals.correct, 2);
  assert.equal((await runStudy(c, paired, host)).phase, "complete");
  assert.deepEqual(log, [
    "prepare demo.1",
    "perform",
    "close",
    "review",
    "prepare demo.2",
    "perform",
    "close",
    "review",
  ]);
  const failed = { ...plan, study: "failed" };
  const invalid = {
    ...host,
    prepare: async (n) => ({
      ...(await host.prepare(n)),
      perform: async () => {
        throw Error("lost controller");
      },
    }),
  };
  await assert.rejects(runStudy(c, failed, invalid), /lost controller/);
  assert.equal(log.at(-1), "close");
  assert.equal((await runStudy(c, failed, host)).phase, "dispatched");
  assert.equal(log.at(-1), "close");
});
test("host aborts a stalled controller and retains the assignment for reconciliation", async (t) => {
  const c = await connect(t);
  let closed = false,
    aborted = false;
  const host = {
    prepare: async () => ({
      ...setup,
      perform: (_, signal) =>
        new Promise(() =>
          signal.addEventListener("abort", () => {
            aborted = true;
          }),
        ),
      close: async () => {
        closed = true;
      },
    }),
  };
  await assert.rejects(
    runStudy(c, { ...plan, maxSeconds: 1 }, host),
    /time limit/,
  );
  assert.ok(aborted && closed);
  assert.equal(
    (await runStudy(c, { ...plan, maxSeconds: 1 }, host)).phase,
    "dispatched",
  );
});

test("local MCP commissions are reviewer-only, process-scoped, recoverable and replay safe", async (t) => {
  const c = await connect(t),
    other = await connect(t),
    operator = await connect(t, true);
  const names = [
    "ace_commission",
    "ace_dispatch",
    "ace_record",
    "ace_status",
    "ace_close",
  ];
  const available = (await c.listTools()).tools.map((x) => x.name);
  const visible = (await operator.listTools()).tools.map((x) => x.name);
  assert.equal(operator.getServerCapabilities().prompts, undefined);
  assert.ok((await c.listPrompts()).prompts.some((p) => p.name === "ace_plan"));
  const prompt = await c.getPrompt({
    name: "ace_plan",
    arguments: { request: "Test Gauntlet with and without its guide." },
  });
  assert.match(prompt.messages[0].content.text, /ace_commission/);
  assert.match(prompt.messages[0].content.text, /Test Gauntlet/);
  for (const name of names) {
    assert.ok(available.includes(name));
    assert.ok(!visible.includes(name));
  }
  const call = (name, args, client = c) =>
    client.callTool({ name, arguments: args });
  const id = { study: "demo" };
  const created = await call("ace_commission", plan);
  assert.equal(created.structuredContent.phase, "ready");
  assert.deepEqual(await call("ace_commission", plan), created);
  assert.ok(
    (await call("ace_commission", { ...plan, start: "changed" })).isError,
  );
  assert.ok((await call("ace_status", id, other)).isError);
  assert.ok((await call("ace_record", evidence)).isError);
  assert.equal(
    (await call("ace_dispatch", setup)).structuredContent.operator.objective,
    plan.objective,
  );
  assert.equal(
    (await call("ace_status", id)).structuredContent.phase,
    "dispatched",
  );
  const [one, two] = await Promise.all([
    call("ace_record", evidence),
    call("ace_record", evidence),
  ]);
  assert.deepEqual(one, two);
  assert.equal(one.structuredContent.report.totals.correct, 1);
  assert.deepEqual(await call("ace_status", id), one);
  assert.ok(
    (await call("ace_record", { ...evidence, review: { cue: "unverified" } }))
      .isError,
  );
  assert.equal((await call("ace_close", id)).structuredContent.phase, "closed");
  assert.ok((await call("ace_status", id)).isError);
  assert.ok((await call("ace_commission", plan)).isError);
});
