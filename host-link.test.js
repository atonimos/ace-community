import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connectHost } from "./host-link.js";
import { skyHost } from "./sky-host.js";
import { runInNewContext } from "node:vm";
test("focus the selected window before observing to avoid a covering window", async () => {
  const window = { id: 7, app: "browser", title: "Study" };
  let focused = false;
  const adapter = skyHost(
    {
      async activate_window(args) {
        focused = args.window === window;
      },
      async get_window_state() {
        return {
          window,
          screenshots: [
            {
              url:
                "data:image/jpeg;base64," +
                Buffer.from(focused ? "study" : "other").toString("base64"),
            },
          ],
        };
      },
    },
    window,
  );
  assert.equal((await adapter.observe()).jpeg.toString(), "study");
});

test("existing tools receive only confirmed in-scope input on a fresh unchanged screen", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "ace-link-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const put = (name, value) =>
    writeFile(join(root, name + ".json"), JSON.stringify(value));
  const sent = [];
  let pixels = "initial";
  const tools = {
    async observe() {
      return {
        hwnd: 7,
        width: 100,
        height: 80,
        jpeg: runInNewContext("new Uint8Array(bytes)", { bytes: Buffer.from(pixels) }),
        handle: 8,
      };
    },
    async send(...args) {
      sent.push(args);
    },
  };
  await put("request", {
    hwnd: 7,
    crop: [80, 60, 10, 10],
    guideAvailable: false,
  });
  await put("brief", { maxInputs: 2, maxSeconds: 30 });
  await put("live", { at: Date.now() });
  const link = await connectHost(root, tools, {
    context: "fresh",
    isolated: true,
    startConfirmed: true,
    hwnd: 7,
  });
  await put("ack-0", { frame: 0 });
  await link.view();
  await assert.rejects(link.guide(1));
  await assert.rejects(link.input(0, ["click", 1, 2], false));
  await assert.rejects(link.input(0, ["click", 81, 2], true));
  pixels = "changed";
  await assert.rejects(link.input(0, ["click", 2, 2], true));
  assert.equal(sent.length, 0);
  await put("ack-1", { frame: 1 });
  await link.view();
  await put("ack-2", { frame: 2 });
  await link.input(1, ["click", 2, 3], true);
  assert.deepEqual(sent, [[8, ["click", 12, 13]]]);
  await assert.rejects(link.input(1, ["click", 2, 3], true));
  assert.equal(
    JSON.parse(await readFile(join(root, "event-2.json"))).kind,
    "click",
  );
});

test("the computer-use binding needs neither a process global nor a child process", async () => {
  const source = await readFile(new URL("./host-link.js", import.meta.url), "utf8");
  assert.doesNotMatch(source, /node:child_process|\bprocess\.env/);
});

async function dialogSession(t, sendError = false, pickerWindow) {
  const root = await mkdtemp(join(tmpdir(), "ace-picker-"));
  t.after(() => rm(root, {recursive: true, force: true}));
  const put = (k, data) => writeFile(join(root, k + ".json"), JSON.stringify(data));
  await put("request", { hwnd: 7, crop: [80,60,10,10], guideAvailable: true });
  await put("brief", { maxInputs: 3, maxSeconds: 30, pages: 1 });
  await put("live", { at: Date.now() });
  await put("ack-0", {frame: 0});
  await put("ack-1", {frame: 1});
  await put("ack-2", {frame: 2});
  const state = { sends: 0, missing: 0, hwnd: 7 };
  const link = await connectHost(root, {
    async observe() {
      if (state.missing > 0) {
        state.missing--;
        throw Object.assign(Error("picker"), { code: "ACE_OBSERVATION_UNAVAILABLE" });
      }
      return { hwnd: state.hwnd, width: 100, height: 80, handle: 8, jpeg: Buffer.from("pixels") };
    },
    observePicker: pickerWindow ? async () => ({ hwnd: pickerWindow, width: 100, height: 80, handle: 9, jpeg: Buffer.from("dialog") }) : undefined,
    async send(handle) {
      state.handle = handle;
      state.sends++;
      if (sendError) throw Error("no acknowledgement");
      state.missing = 2;
    },
  }, { hwnd: 7, isolated: true, startConfirmed: true, context: "picker" });
  await link.view();
  return { link, state, event: async () => JSON.parse(await readFile(join(root, "event-1.json"))) };
}

test("picker observation loss retains a delivered click through recovery without resending", async t => {
  const { link, state, event } = await dialogSession(t);
  await assert.rejects(link.input(0, ["click", 2, 3], true), /delivered.*observation/i);
  await assert.rejects(link.guide(1));
  await assert.rejects(link.input(0, ["click", 2, 3], true));
  assert.equal(await link.view(), 1);
  assert.equal((await event()).kind, "click");
  assert.equal(state.sends, 1);
});

test("uncertain delivery closes input and records uncertainty without a phantom click", async t => {
  const { link, state, event } = await dialogSession(t, true);
  await assert.rejects(link.input(0, ["click", 2, 3], true), /uncertain/i);
  await assert.rejects(link.view());
  await assert.rejects(link.guide(1));
  await link.finish({ outcome: "inconclusive" });
  assert.equal((await event()).result.interruption.delivery, "uncertain");
  assert.equal(state.sends, 1);
});

test("picker fallback checks window identity and preserves a confirmed interruption", async t => {
  const { link, state, event } = await dialogSession(t, false, 9);
  await assert.rejects(link.input(0, ["click", 2, 3], true), /Wrong screen/);
  await assert.rejects(link.finish({outcome:"submitted"}));
  await link.finish({outcome:"inconclusive"});
  assert.equal((await event()).result.interruption.delivery, "confirmed");
  assert.equal(state.sends, 1);
});

test("a same-window picker observation restores the screen after a single click", async t => {
  const { link, state, event } = await dialogSession(t, false, 7);
  assert.equal(await link.input(0, ["click", 2, 3], true), 1);
  assert.equal((await event()).delivery, "confirmed");
  assert.equal(state.sends, 1);
  assert.equal(await link.input(1, ["click", 12, 15], true), 2);
  assert.equal(state.handle, 9);
  assert.equal(state.sends, 2);
});

test("sky labels transient observation failures without issuing a key or click", async () => {
  const binding = skyHost({
    async activate_window() {},
    async get_window_state() { throw Error("could not capture accessibility state for browser window 7"); },
  }, { id: 7, app: "browser" });
  await assert.rejects(binding.observe(), {code:"ACE_OBSERVATION_UNAVAILABLE"});
});

test("heartbeat tolerates a brief Windows lock but fails on persistent or unrelated errors", async () => {
  const { replaceHeartbeat } = await import("./host-link.js");
  let attempts = 0;
  const locked = () => {
    attempts++;
    throw Object.assign(Error("locked"), {code:"EPERM"});
  };
  await replaceHeartbeat(() => attempts < 2 ? locked() : Promise.resolve());
  assert.equal(attempts, 2);
  attempts = 0;
  await assert.rejects(replaceHeartbeat(locked), /locked/);
  assert.ok(attempts > 1 && attempts <= 6);
  attempts = 0;
  await assert.rejects(replaceHeartbeat(() => {
    attempts++;
    throw Object.assign(Error("disk"), {code:"ENOSPC"});
  }), /disk/);
  assert.equal(attempts, 1);
});
