import test from "node:test";
import assert from "node:assert/strict";
import { createReadOnlyController } from "./read-only.js";
import { runStudy } from "./orchestrate.js";

const frame = { target: "one", width: 100, height: 80, digest: "a".repeat(64) };
const policy = { clicks: [[10, 20, 30, 40]], scrolls: [[0, 45, 100, 80]] };
function setup(extra = {}) {
  const sent = [];
  const gate = createReadOnlyController({
    app: "one", maxInputs: 3, maxSeconds: 60,
    observe: async () => ({ ...frame, handle: "fresh" }),
    send: (handle, input) => sent.push([handle, input]),
    ...extra,
  });
  return { gate, sent };
}

test("allow one reviewed input on the current handle and consume its ticket", async () => {
  const { gate, sent } = setup();
  const ticket = gate.arm(frame, policy);
  const input = ["click", 10, 20];
  const first = gate.perform(ticket, input);
  input[1] = 90;
  await assert.rejects(gate.perform(ticket, input));
  await first;
  assert.deepEqual(sent, [["fresh", ["click", 10, 20]]]);
  await assert.rejects(gate.perform(ticket, ["click", 10, 20]));
  await gate.perform(gate.arm(frame, policy), ["scroll", 50, 55, -240]);
  gate.close();
  assert.throws(() => gate.arm(frame, policy));
});

test("deny unreviewed areas, malformed inputs and all application typing", async () => {
  const { gate, sent } = setup();
  for (const action of [
    ["click", 30, 25], ["click", 11, 40], ["click", 10.5, 22],
    ["click", 15, 30, "double"], ["scroll", 10, 20, 1],
    ["scroll", 50, 55, 5000], ["key", "Return"], ["key", "Page_Down"],
    ["text", "hello"], ["switch", "guide"], ["approve"],
  ]) await assert.rejects(gate.perform(gate.arm(frame, policy), action));
  assert.throws(() => gate.arm(frame, { clicks: [[0, 0, 101, 1]] }));
  assert.throws(() => gate.arm({ ...frame, target: "other" }, policy));
  assert.equal(sent.length, 0);
});

test("deny changed pixels, windows, size, superseded tickets and cancelled reads", async () => {
  for (const patch of [{ digest: "b".repeat(64) }, { target: "two" }, { width: 90 }, { height: 90 }]) {
    const { gate, sent } = setup({ observe: () => ({ ...frame, ...patch, handle: 1 }) });
    await assert.rejects(gate.perform(gate.arm(frame, policy), ["click", 11, 21]));
    assert.equal(sent.length, 0);
  }
  const controller = new AbortController();
  const { gate, sent } = setup({ signal: controller.signal });
  const old = gate.arm(frame, policy);
  const current = gate.arm(frame, policy);
  await assert.rejects(gate.perform(old, ["click", 12, 30]));
  const pending = gate.perform(current, ["click", 12, 30]);
  controller.abort();
  await assert.rejects(pending);
  assert.equal(sent.length, 0);
});

test("guide paging is isolated, budgets and ambiguous delivery fail closed", async () => {
  const doc = { ...frame, target: "two" };
  const { gate, sent } = setup({ guide: "two", maxInputs: 2,
    observe: (target) => ({ ...doc, target, handle: target }) });
  await gate.perform(gate.arm(frame, {}), ["switch", "guide"]);
  assert.throws(() => gate.arm(frame, {}));
  await assert.rejects(gate.perform(gate.arm(doc, {}), ["key", "Ctrl+r"]));
  await gate.perform(gate.arm(doc, { paging: true }), ["key", "Page_Down"]);
  assert.equal(sent.length, 2);
  assert.throws(() => gate.arm(doc, {}));
  const bad = setup({ send: () => { throw Error("lost"); } }).gate;
  await assert.rejects(bad.perform(bad.arm(frame, policy), ["click", 12, 30]));
  assert.throws(() => bad.arm(frame, policy));
});

test("host binds guide condition before dispatch and revokes the gate before teardown", async () => {
  for (const guide of ["unexpected", undefined]) {
    let issued = 0;
    let closed = false;
    let gate;
    const client = {
      async callTool({ name }) {
        if (name === "ace_dispatch") issued++;
        return { structuredContent: name === "ace_commission"
          ? { phase: "ready", guideAvailable: false }
          : { operator: { maxSeconds: 60, maxInputs: 1 } } };
      },
    };
    const host = {
      prepare: () => ({
        channel: "screen", guideAvailable: false,
        readOnly: { app: "one", guide, observe() {}, send() {} },
        perform(packet, signal, control) {
          gate = control;
          assert.equal(control.arm(frame, policy), 1);
          throw Error("interrupted");
        },
        close() {
          if (gate) assert.throws(() => gate.arm(frame, policy));
          closed = true;
        },
      }),
    };
    await assert.rejects(runStudy(client, {}, host), guide ? /assignment/ : /interrupted/);
    assert.equal(issued, guide ? 0 : 1);
    assert.ok(closed);
  }
});
