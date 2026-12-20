// Trusted host only. No browser APIs, model credentials or autonomous input loop.
import { readFile, writeFile, rename, unlink } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { createReadOnlyController } from "./read-only.js";
import { types } from "node:util";

const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

// One host-reviewed, non-interactive rectangle in cropped screenshot coordinates.
export function statusBox(region, [w, h, left, top], x, y) {
  if (!Array.isArray(region) || region.length !== 4)
    throw Error("Invalid status area");
  const [l, t, width, height] = region;
  if (![l, t, width, height].every(Number.isSafeInteger) ||
      l < 0 || t < 0 || width <= 0 || height <= 0 ||
      l + width > w || t + height > h ||
      width > 320 || height > 128 || width * height > w * h * 0.04 ||
      (x >= l - 64 && x < l + width + 64 &&
       y >= t - 64 && y < t + height + 64))
    throw Error("Unsafe status area");
  return [l + left, t + top, width, height];
}

// Windows readers can briefly lock the heartbeat destination. Retry only
// the atomic rename, preserving the sampled time and the freshness deadline.
export async function replaceHeartbeat(replace) {
  const delays = [20, 40, 80, 160, 320];
  for (let i = 0; ; i++) {
    try {
      return await replace();
    } catch (error) {
      if (i >= delays.length || !["EPERM", "EBUSY", "EACCES"].includes(error.code))
        throw error;
      await wait(delays[i]);
    }
  }
}

export async function publish(root, name, data) {
  const tmp = join(root, randomUUID());
  await writeFile(tmp, JSON.stringify(data), { mode: 0o600, flag: "wx" });
  const replace = () => rename(tmp, join(root, name + ".json"));
  if (name === "live") await replaceHeartbeat(replace);
  else await replace();
}
export async function receive(root, name, signal = AbortSignal.timeout(60000)) {
  for (;;) {
    signal.throwIfAborted();
    try {
      return JSON.parse(await readFile(join(root, name + ".json"), "utf8"));
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
    await wait(100, undefined, { signal });
  }
}
export async function connectHost(root, tools, selection) {
  const { hwnd, crop, guideAvailable } = await receive(root, "request");
  const [w, h, left, top] = crop;
  if (
    !selection.isolated ||
    !selection.startConfirmed ||
    selection.hwnd !== hwnd ||
    !selection.context ||
    typeof tools.observe !== "function" ||
    typeof tools.send !== "function"
  )
    throw Error("Confirm the selected window and isolated context");
  const screen = async (observe = () => tools.observe()) => {
    const s = await observe();
    if (
      s.hwnd !== hwnd ||
      s.width < w + left ||
      s.height < h + top ||
      !types.isUint8Array(s.jpeg) ||
      !s.jpeg.length
    )
      throw Error("Wrong screen");
    const jpeg = Buffer.from(s.jpeg);
    return {
      ...s,
      jpeg,
      observeAgain: observe,
      target: String(hwnd),
      digest: hash(jpeg),
    };
  };
  const first = await screen();
  await writeFile(join(root, "claimed"), "", { flag: "wx", mode: 0o600 });
  await publish(root, "start", {
    ...selection,
    width: first.width,
    height: first.height,
  });
  const brief = await receive(root, "brief");
  let n = 0,
    last,
    used = 0,
    ended = false,
    busy = false;
  let status, pending, observeAgain, checked = false;
  const eventName = () => "event-" + n + (checked ? "-final" : "");
  async function compare(prior, fresh, region, x, y) {
    const id = randomUUID();
    const path = join(root, "status-" + id + ".jpg");
    // The host has no decoder. Bind the response to both exact screenshots.
    await writeFile(path, Buffer.concat([prior.jpeg, fresh.jpeg]), {
      flag: "wx", mode: 0o600,
    });
    try {
      await publish(root, eventName(), {
        kind: "status", id, region, x, y, split: prior.jpeg.length,
        before: prior.digest, after: fresh.digest,
      });
      checked = true;
      const reply = await receive(root, "status-" + id, AbortSignal.timeout(15000));
      if (reply.id !== id || reply.before !== prior.digest ||
          reply.after !== fresh.digest || reply.equal !== true)
        throw Error("Read-only input denied");
    } finally {
      await unlink(path);
    }
  }
  const control = createReadOnlyController({
    ...brief,
    app: String(hwnd),
    observe: async () => {
      const fresh = await screen(observeAgain);
      if (status) {
        await compare(status.prior, fresh, status.region, status.x, status.y);
        fresh.digest = status.prior.digest;
      }
      return fresh;
    },
    send: async (handle, a) => {
      const live = await receive(root, "live", AbortSignal.timeout(1500));
      if (
        !Number.isSafeInteger(live.at) ||
        Math.abs(Date.now() - live.at) > 2500
      )
        throw Error("Recording heartbeat lost");
      try {
        await tools.send(handle, a);
      } catch (cause) {
        pending = { kind: a[0], delivery: "uncertain" };
        throw Error("Input delivery uncertain. Stop and review.", { cause });
      }
    },
  });
  async function guard(fn) {
    if (ended || busy) throw Error("Session unavailable");
    busy = true;
    try {
      return await fn();
    } finally {
      busy = false;
    }
  }
  async function post(event) {
    await publish(root, eventName(), event);
    const ack = await receive(root, "ack-" + n);
    if (ack.frame !== n) throw Error("Unexpected frame");
    checked = false;
    return n++;
  }
  async function view() {
    last = undefined;
    if (pending?.delivery === "uncertain") throw Error("Input delivery uncertain");
    let current;
    try {
      current = await screen();
    } catch (cause) {
      if (!pending || cause.code !== "ACE_OBSERVATION_UNAVAILABLE") throw cause;
      // Native dialogs may briefly interrupt observation. Never repeat the input.
      await wait(250);
      try {
        current = await screen(tools.observePicker && pending.kind === "click"
          ? () => tools.observePicker() : undefined);
      } catch (error) {
        if (error.code !== "ACE_OBSERVATION_UNAVAILABLE") throw error;
        throw Error("Input delivered. Await a fresh observation or finish inconclusive.", { cause: error });
      }
    }
    if (current.width !== first.width || current.height !== first.height)
      throw Error("Window resized");
    const at = Date.now();
    await writeFile(join(root, n + ".jpg"), current.jpeg, {
      flag: "wx",
      mode: 0o600,
    });
    const id = await post({ kind: "view", ...pending, at });
    pending = undefined;
    last = current;
    return id;
  }
  return {
    brief,
    view: () => guard(view),
    guide: (page) =>
      guard(async () => {
        if (
          pending || !guideAvailable ||
          !Number.isInteger(page) ||
          page < 1 ||
          page > brief.pages ||
          used >= brief.maxInputs
        )
          throw Error("Guide unavailable");
        last = undefined;
        used++;
        return post({ kind: "guide", page });
      }),
    input: (frame, action, approved, statusRegion) =>
      guard(async () => {
        if (
          approved !== true ||
          frame !== n - 1 ||
          !last ||
          used >= brief.maxInputs ||
          !Array.isArray(action)
        )
          throw Error("Unconfirmed or stale input");
        const [kind, x, y, ...rest] = action;
        if (
          !["click", "scroll"].includes(kind) ||
          !Number.isInteger(x) ||
          !Number.isInteger(y) ||
          x < 0 ||
          x >= w ||
          y < 0 ||
          y >= h
        )
          throw Error("Outside application");
        const box = [[x + left, y + top, x + left + 1, y + top + 1]];
        const prior = last;
        last = undefined;
        const area = statusRegion === undefined
          ? undefined
          : statusBox(statusRegion, crop, x, y);
        const event = area
          ? { kind, statusRegion: [area[0] - left, area[1] - top, area[2], area[3]] }
          : { kind };
        const ticket = control.arm(
          prior,
          kind === "click" ? { clicks: box } : { scrolls: box },
        );
        const start = Date.now();
        // Revalidate picker pixels through the same bound capture method.
        observeAgain = prior.observeAgain;
        status = area && { prior, region: event.statusRegion, x, y };
        try {
          await control.perform(ticket, [kind, x + left, y + top, ...rest]);
        } finally {
          observeAgain = undefined;
          status = undefined;
        }
        used++;
        pending = { ...event, start, delivery: "confirmed" };
        return view();
      }),
    finish: (result) =>
      guard(async () => {
        if (pending && result.outcome === "submitted")
          throw Error("Unresolved input requires an unscored outcome");
        ended = true;
        control.close();
        await publish(root, eventName(), {
          kind: "finish",
          result: pending ? { ...result, interruption: pending } : result,
        });
      }),
    review: async (review) => {
      if (!ended) throw Error("Operator still active");
      await receive(root, "closed");
      await publish(root, "review", review);
    },
  };
}
