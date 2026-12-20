import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { runCustomer, replayCustomer } from "./runner.js";
const plan = {
  study: "trial",
  product: "Demo",
  environment: "Development",
  date: "2026-12-17",
  build: "demo",
  objective: "Check the events",
  start: "Overview",
  journey: "audit",
  persona: "auditor",
  mode: "paired",
  channel: "screen",
};
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "ace runner "));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const sessions = [];
  const host = {
    async prepare(next, sink) {
      const id = next.recorded;
      const session = {
        context: "operator-" + id,
        isolated: true,
        startConfirmed: true,
        async preflight() {
          for (const surface of next.guideAvailable
            ? ["app", "guide"]
            : ["app"]) {
            await writeFile(sink.startVideo(surface), "scripted capture");
            sink.videoReady(surface);
          }
          return true;
        },
        async perform(packet, view) {
          assert.equal(!!packet.guide, id === 1);
          assert.equal(packet.expected, undefined);
          await view(Buffer.from("screen"));
          if (id) await view(Buffer.from("page"), "guide");
          return {
            outcome: id === 0 ? "invalid" : "inconclusive",
            answer: { matches: [], unknown: ["scope"] },
            assisted: false,
            unexpectedEffect: false,
            observation: "Scope unavailable",
          };
        },
        async close() {
          session.closed = true;
        },
      };
      sessions.push(session);
      return session;
    },
    review() {
      assert.ok(sessions.at(-1).closed);
      return { cue: "unverified", check: "Scope unavailable" };
    },
  };
  return {
    dir,
    host,
    sessions,
    options: {
      plan,
      guide: Buffer.from("guide"),
      directory: join(dir, "archive"),
    },
  };
}
test("customer runner seals paired MCP study, preserves invalid outcomes and recovers reports without live inputs", async (t) => {
  const { options, host, sessions } = await fixture(t);
  const { receipt, report } = await runCustomer(options, host);
  assert.equal(report.totals.unscored, 2);
  assert.deepEqual(
    report.runs.map((r) => r.outcome),
    ["invalid", "inconclusive"],
  );
  assert.equal(report.decision, "investigate");
  assert.ok(!report.runs[1].flags.some((f) => f.code === "error"));
  assert.equal(sessions.length, 2);
  assert.equal(
    await readFile(join(options.directory, "report.html"), "utf8"),
    report.html,
  );
  assert.deepEqual(
    (await replayCustomer(options.directory, receipt)).report,
    report,
  );
  await assert.rejects(runCustomer(options, host), /EEXIST/);
  await writeFile(join(options.directory, "A-app.mkv"), "tampered");
  await assert.rejects(replayCustomer(options.directory, receipt));
});
test("runner stops on missing guide recording and preserves partial work", async (t) => {
  const { options, host, sessions } = await fixture(t);
  const prepare = host.prepare;
  host.prepare = async (next, sink) => {
    const s = await prepare(next, sink);
    s.preflight = async () => {
      await writeFile(sink.startVideo(), "test");
      sink.videoReady();
      return true;
    };
    return s;
  };
  await assert.rejects(runCustomer(options, host), /guide/i);
  assert.ok(sessions.every((s) => s.closed));
  await readFile(join(options.directory, "A-result.json"));
});

test("paired replay distinguishes an unobserved click from an uncertain delivery", async (t) => {
  const { options, host } = await fixture(t);
  const prepare = host.prepare;
  host.prepare = async (next, sink) => {
    const s = await prepare(next, sink);
    const perform = s.perform;
    s.perform = async (...args) => ({
      ...(await perform(...args)),
      outcome: "inconclusive",
      interruption: next.recorded
        ? { kind: "click", delivery: "uncertain" }
        : { kind: "click", delivery: "confirmed", start: Date.now() },
    });
    return s;
  };
  const { receipt, report } = await runCustomer(options, host);
  assert.equal(report.totals.unscored, 2);
  assert.deepEqual(
    report.runs.map((r) => r.inputs),
    [1, 0],
  );
  assert.ok(report.runs[0].flags.some((f) => f.code === "observation-lost"));
  assert.ok(report.runs[1].flags.some((f) => f.code === "delivery-uncertain"));
  assert.deepEqual(
    (await replayCustomer(options.directory, receipt)).report,
    report,
  );
});
test("queued host checks login, tracks progress and delivers only verified reports once", async (t) => {
  const { runQueued, deskStatus } = await import("./queue.js");
  const { dir, host, options, sessions } = await fixture(t);
  await writeFile(join(dir, "plan.json"), JSON.stringify(plan));
  await assert.rejects(runQueued(dir, host, options.guide), /login/i);
  await writeFile(join(dir, "ready"), "yes");
  await assert.rejects(runQueued(dir, {}, options.guide), /host/i);
  assert.equal(sessions.length, 0);
  const review = host.review;
  host.review = async (...args) => {
    assert.equal((await deskStatus(dir)).phase, "reviewing");
    return review(...args);
  };
  const result = await runQueued(dir, host, options.guide);
  const status = await deskStatus(dir);
  assert.equal(status.phase, "complete");
  assert.equal(
    await readFile(join(status.delivery, "report.html"), "utf8"),
    result.report.html,
  );
  assert.deepEqual(
    (await (await import("node:fs/promises")).readdir(status.delivery)).sort(),
    ["developer.md","report.html", "report.json"],
  );
  assert.match(await readFile(join(status.delivery,"developer.md"),"utf8"),/No reviewed/);
  await assert.rejects(runQueued(dir, host, options.guide), /EEXIST|claimed/);
  assert.equal(sessions.length, 2);
});
test("queued failures preserve work and never repeat inputs", async (t) => {
  const { runQueued, deskStatus } = await import("./queue.js");
  const { dir, host, options } = await fixture(t);
  await writeFile(join(dir, "plan.json"), JSON.stringify(plan));
  await writeFile(join(dir, "ready"), "yes");
  host.prepare = () => {
    throw Error("sensitive");
  };
  await assert.rejects(runQueued(dir, host, options.guide), /sensitive/);
  const status = await deskStatus(dir);
  assert.equal(status.phase, "stopped");
  assert.ok(!JSON.stringify(status).includes("sensitive"));
  await assert.rejects(runQueued(dir, host, options.guide));
});
