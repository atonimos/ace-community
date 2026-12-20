import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const fields = {
  product: "Gauntlet",
  environment: "Development",
  objective: "Check the journal",
  persona: "auditor",
  start: "Overview",
  mode: "paired",
  journey: "custom",
  study: "trial",
  date: "2026-12-18",
  build: "demo",
  expected: { matches: ["fictional-key-930"], unknown: [] },
};
const host = {
  screen: true,
  isolated: true,
  review: true,
  recording: true,
  guide: true,
};
async function desk(t) {
  const dir = await mkdtemp(join(tmpdir(), "ace desk "));
  t.after(() => rm(dir, { recursive: true, force: true }));
  async function connect() {
    const client = new Client({ name: "independent-client", version: "1" });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [resolve("stdio.js"), "--reviewer"],
        env: { ACE_DESK: dir },
      }),
    );
    t.after(() => client.close());
    return async (args) => {
      const r = await client.callTool({ name: "ace_setup", arguments: args });
      if (r.isError) throw Error(r.content[0].text);
      return r.structuredContent;
    };
  }
  return { dir, connect, call: await connect() };
}
test("reviewer discovers client without assuming screen control and guides missing inputs", async (t) => {
  const { call } = await desk(t);
  const draft = await call({});
  assert.equal(draft.client, "independent-client");
  assert.ok(draft.missing.includes("objective"));
  assert.ok(draft.unconfirmed.includes("screen"));
  assert.equal(
    (await call({ fields, host: { ...host, screen: false } })).phase,
    "unsupported",
  );
  assert.equal((await call({ fields, host })).phase, "confirm");
  await assert.rejects(call({ action: "queue", fields, host }));
  await assert.rejects(call({ action: "queue", fields, authorised: true }));
});
test("profiles omit run data and private answers and survive a new client", async (t) => {
  const { dir, call, connect } = await desk(t);
  await call({ action: "save", profile: "daily", fields });
  const saved = JSON.parse(await readFile(join(dir, "profile-daily.json")));
  for (const k of ["study", "date", "build", "expected"])
    assert.ok(!(k in saved));
  await assert.rejects(call({ action: "save", profile: "daily", fields }));
  await assert.rejects(call({ action: "save", profile: "../bad", fields }));
  const next = await connect();
  const draft = await next({ profile: "daily" });
  assert.deepEqual(draft.missing.sort(), [
    "build",
    "date",
    "expected",
    "study",
  ]);
  assert.equal(draft.fields.product, "Gauntlet");
  const args = {
    action: "queue",
    authorised: true,
    profile: "daily",
    host,
    fields: {
      study: fields.study,
      date: fields.date,
      build: fields.build,
      expected: fields.expected,
    },
  };
  const queued = await next(args);
  assert.equal(
    JSON.parse(await readFile(join(dir, "study-trial", "plan.json"))).mode,
    "paired",
  );
  assert.equal(queued.phase, "login");
  assert.ok(!JSON.stringify(queued).includes("fictional-key-930"));
  await assert.rejects(next(args));
});
test("login survives restart and requires explicit confirmation", async (t) => {
  const { call, connect } = await desk(t);
  await call({ fields, host, action: "queue", authorised: true });
  const next = await connect();
  const status = { action: "status", study: "trial" };
  assert.equal((await next(status)).phase, "login");
  await assert.rejects(next({ ...status, action: "resume" }));
  assert.equal(
    (await next({ ...status, action: "resume", signedIn: true })).phase,
    "ready",
  );
  assert.equal((await call(status)).phase, "ready");
});
