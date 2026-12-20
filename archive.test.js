import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { collectEvidence, verifyEvidence } from "./archive.js";

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "ace-archive-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const put = (file, data) =>
    writeFile(
      join(dir, file),
      typeof data === "string" ? data : JSON.stringify(data),
    );
  await mkdir(join(dir, "frames"));
  const capture = {
    version: 1,
    runs: [{ frames: "frames", video: "screen.mkv", started: 1000 }],
  };
  await put("capture.json", capture);
  await put("frames/times.log", "0 1001 app false\n");
  await put("frames/0.jpg", "scripted sample");
  await put("screen.mkv", "scripted media");
  await put("private-plan.json", {
    study: "demo",
    product: "Demo",
    build: "demo-1",
    environment: "Test",
    date: "2026-12-17",
    objective: "Check the audit",
    start: "Home",
    persona: "auditor",
    journey: "audit",
    channel: "screen",
  });
  await put("A-setup.json", {
    context: "ctx",
    isolated: true,
    startConfirmed: true,
    channel: "screen",
    guideAvailable: false,
  });
  await put("A-result.json", {
    outcome: "invalid",
    answer: { matches: [], unknown: ["scope"] },
    events: [{ kind: "view", state: "start", atMs: 0 }],
    assisted: false,
    unexpectedEffect: false,
    guideUsed: false,
    channel: "screen",
  });
  await put("A-review.json", { cue: "unverified", evidence: "screen-A" });
  return { dir, put, capture };
}

test("a foreign assignment cannot be relabelled during collection", async (t) => {
  const { dir, put } = await fixture(t);
  const setup = JSON.parse(await readFile(join(dir, "A-setup.json"), "utf8"));
  await put("A-setup.json", { ...setup, run: "foreign.1" });
  await assert.rejects(collectEvidence(dir), /Invalid or inconsistent/);
});
test("pin all input bytes, verify idempotently and reject replacement or lost media", async (t) => {
  const { dir, put } = await fixture(t);
  const pin = await collectEvidence(dir);
  assert.deepEqual(await collectEvidence(dir), pin);
  assert.equal(
    (await verifyEvidence(dir, pin)).manifest.runs[0].frames[0].at,
    1001,
  );
  await assert.rejects(verifyEvidence(dir, { ...pin, sha256: "0".repeat(64) }));
  await put("frames/0.jpg", "changed");
  await assert.rejects(collectEvidence(dir));
  await assert.rejects(verifyEvidence(dir, pin));
  await put("frames/0.jpg", "scripted sample");
  await rm(join(dir, "screen.mkv"));
  await assert.rejects(verifyEvidence(dir, pin));
});
test("reject missing frames, unaided guide exposure and paths outside the archive", async (t) => {
  const { dir, put, capture } = await fixture(t);
  for (const log of [
    "1 1001 app false",
    "0 1001 guide false",
    "0 1001 app false\n1 1002 app false",
    "",
  ]) {
    await put("frames/times.log", log);
    await assert.rejects(collectEvidence(dir));
  }
  await put("frames/times.log", "0 1001 app false");
  for (const video of ["../screen.mkv", "/screen.mkv", "x:y.mkv"]) {
    await put("capture.json", {
      ...capture,
      runs: [{ ...capture.runs[0], video }],
    });
    await assert.rejects(collectEvidence(dir));
  }
  await put("capture.json", capture);
  await rm(join(dir, "screen.mkv"));
  await symlink(join(dir, "private-plan.json"), join(dir, "screen.mkv"));
  await assert.rejects(collectEvidence(dir));
});

import { withReviewer } from "./archive-client.js";
test("local reviewer replay preserves invalid runs and refuses changed reviews", async (t) => {
  const { dir, put } = await fixture(t);
  await withReviewer(dir, async (call) => {
    const pin = await call("collect");
    assert.deepEqual((await call("verify", pin)).frames, [1]);
    const replay = await call("replay", pin);
    assert.equal(replay.report.totals.scored, 0);
    assert.equal(replay.timeline[0].reference, "screen-A");
    assert.equal(replay.timeline[0].frames[0].offsetMs, 1);
    assert.ok(!JSON.stringify(replay).includes(dir));
    await put("A-review.json", { cue: "changed" });
    await assert.rejects(call("replay", pin), /Evidence operation failed/);
  });
});
test("operator cannot discover reviewer tools", async (t) => {
  const { dir } = await fixture(t);
  await withReviewer(
    dir,
    async (_, client) => {
      assert.ok(
        !(await client.listTools()).tools.some((tool) =>
          tool.name.startsWith("ace_evidence_"),
        ),
      );
    },
    ["--operator"],
  );
});

import { runRecordedStudy } from "./archive-host.js";
import { readFile } from "node:fs/promises";
test("host journals a fresh scripted control through real stdio and replay", async (t) => {
  const { dir } = await fixture(t);
  const get = async (name) =>
    JSON.parse(await readFile(join(dir, name + ".json"), "utf8"));
  const dest = join(dir, "new");
  let closed = false,
    checkpointed = false;
  let started;
  const host = {
    async prepare(next, sink) {
      const video = sink.startVideo();
      await assert.rejects(sink.frame(Buffer.from("too early")));
      await writeFile(video, "scripted video");
      started = Date.now();
      assert.throws(() => sink.videoReady("app", started + 60000));
      sink.videoReady("app", started);
      assert.throws(() => sink.videoReady());
      await assert.rejects(sink.frame(Buffer.from("guide"), "guide"));
      return {
        ...(await get("A-setup")),
        async perform(operator) {
          assert.ok(!JSON.stringify(operator).includes(dest));
          await assert.rejects(
            sink.frame(Buffer.from("early"), "app", started - 1),
          );
          await sink.frame(Buffer.from("scripted control"), "app", started);
          return get("A-result");
        },
        async close() {
          closed = true;
        },
      };
    },
    review: () => get("A-review"),
    checkpoint() {
      checkpointed = true;
    },
  };
  await withReviewer(dest, async (call, client) => {
    const plan = await get("private-plan");
    const { state, receipt } = await runRecordedStudy(client, plan, host, dest);
    assert.ok(closed && checkpointed);
    assert.equal(
      (await call("replay", receipt)).timeline[0].frames[0].offsetMs,
      0,
    );
    assert.deepEqual((await call("replay", receipt)).report, state.report);
    await assert.rejects(runRecordedStudy(client, plan, host, dest), {
      code: "EEXIST",
    });
  });
});

test("an unconfirmed or empty track blocks dispatch and closes the session", async (t) => {
  const { dir } = await fixture(t);
  const get = async (name) =>
    JSON.parse(await readFile(join(dir, name + ".json"), "utf8"));
  for (const confirmed of [true, false]) {
    const dest = join(dir, "blocked-" + confirmed);
    let closed = false;
    const host = {
      async prepare(next, sink) {
        const video = sink.startVideo();
        await writeFile(video, confirmed ? "" : "header");
        if (confirmed) sink.videoReady();
        return {
          ...(await get("A-setup")),
          perform() {
            assert.fail("dispatched too early");
          },
          close() {
            closed = true;
          },
        };
      },
    };
    await withReviewer(dest, async (_, client) => {
      const plan = await get("private-plan");
      await assert.rejects(
        runRecordedStudy(client, plan, host, dest),
        /preflight failed/,
      );
      assert.ok(closed);
    });
  }
});

test("reviewer compares two sealed journeys and keeps unexercised recovery open", async t => {
  async function run(study, kind, extra={}) {
    const {dir,put} = await fixture(t);
    await put("private-plan.json", {
      study, product:"Demo", environment:"Test", build:study, date:"2026-12-18",
      objective:"Check the audit", start:"Home", persona:"auditor", journey:"audit",
      conditions:"Same fictional workspace", ...extra
    });
    await put("A-setup.json",{context:study, isolated:true, startConfirmed:true,
      channel:"screen", guideAvailable:false});
    await put("A-result.json",{outcome:"submitted", answer:{matches:["G3"],unknown:[]},
      events:[{kind:"submit",state:"done",atMs:2000}], assisted:false,
      unexpectedEffect:false, guideUsed:false, channel:"screen"});
    await put("A-review.json",{cue:"visible", evidence:"clip", experience:{
      stoppedBecause:"Finished", preserve:"Read only", moments:[{
        id:"CX1",kind, observed:"Visible status", impact:"May seek help",
        source:"video",from:"Error",to:"Status",startMs:150,endMs:900,
        investigate:"Review status",acceptance:"Clear next action"
      }]
    }});
    return {dir,put,pin:await collectEvidence(dir)};
  }
  const a=await run("first","recovery"), b=await run("second","success");
  const request={before:a.pin,after:b.pin, finding:"CX1", slot:1,
    change:"Clarify next step", checks:"Read only verified", judgement:"resolved",
    reason:"Safe next action visible", exercised:true, conditionsMatched:true,
    regressionsChecked:true};
  const changed=await run("third","success",{persona:"novice"});
  await withReviewer(changed.dir,async call=>{
    const r=await call("retest",{...request,after:changed.pin});
    assert.equal(r.status,"inconclusive");
    assert.ok(r.limits.includes("Changed persona"));
  },[],a.dir);
  await withReviewer(a.dir,async call=>{
    await assert.rejects(call("retest",{...request,after:a.pin}));
  },[],a.dir);
  await withReviewer(b.dir,async call=>{
    const r=await call("retest",request);
    assert.equal(r.status,"resolved");
    assert.match(r.markdown,/750 ms/);
    assert.ok(!JSON.stringify(r).includes("G3"));
    for(const key of ["exercised","conditionsMatched","regressionsChecked"])
      assert.equal((await call("retest",{...request,[key]:false})).status,"inconclusive");
    await assert.rejects(call("retest",{...request,finding:"unknown"}));
    await a.put("screen.mkv","tampered");
    await assert.rejects(call("retest",request));
  },[],a.dir);
});
