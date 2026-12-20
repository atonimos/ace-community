import { runQueued } from "./queue.js";
import { cropFrame } from "./runner-crop.js";
import { receiveEvent } from "./runner-status.js";
import { spawn, execFile } from "node:child_process";
import {
  mkdir,
  readFile,
  writeFile,
  appendFile,
  unlink,
} from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { setTimeout as wait } from "node:timers/promises";
import { runCustomer, replayCustomer } from "./runner.js";
import { publish, receive } from "./host-link.js";
import { captureArgs, startWindowTrack } from "./window-capture.js";
const exec = promisify(execFile);
const [command, planPath, directory, windowId, rectangle, guidePath] =
  process.argv.slice(2);
const ff = process.env.ACE_FFMPEG || "ffmpeg";
const json = async (path) => JSON.parse(await readFile(path, "utf8"));

async function doctor(guided) {
  if (process.platform !== "win32")
    throw Error(
      "The bundled recorder needs Windows. Use runCustomer with your host adapter.",
    );
  const run = async (...args) =>
    (
      await exec(ff, ["-hide_banner", ...args], {
        windowsHide: true,
        timeout: 10000,
      })
    ).stdout;
  if (
    !(await run("-filters")).includes("gfxcapture") ||
    !(await run("-encoders")).includes("libx264")
  )
    throw Error("Need gfxcapture and libx264");
  if (guided)
    await exec(
      "pwsh",
      ["-NoProfile", "-Command", "Add-Type -AssemblyName System.Windows.Forms"],
      { windowsHide: true, timeout: 15000 },
    );
  console.log(
    "Windows capture available. Customer host must confirm observe, send, fresh contexts and review.",
  );
}
async function viewer(dir, guide, signal) {
  await writeFile(join(dir, "guide.txt"), guide, { flag: "wx" });
  const child = spawn(
    "pwsh",
    [
      "-NoProfile",
      "-NonInteractive",
      "-File",
      fileURLToPath(new URL("./runner-guide.ps1", import.meta.url)),
    ],
    { cwd: dir, windowsHide: true, stdio: ["ignore", "ignore", "inherit"] },
  );
  let failed;
  child.once("error", (e) => (failed = e));
  const check = () => {
    signal.throwIfAborted();
    if (failed || child.exitCode !== null)
      throw failed ?? Error("Guide closed");
  };
  async function number(name) {
    check();
    try {
      return Number(await readFile(join(dir, name + ".txt"), "utf8"));
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
  }
  try {
    let hwnd;
    while (!(hwnd = await number("handle"))) await wait(100);
    const pages = await number("pages");
    return {
      hwnd,
      pages,
      check,
      close: () => child.kill(),
      async show(page) {
        if (!Number.isInteger(page) || page < 1 || page > pages)
          throw Error("Invalid guide page");
        await writeFile(join(dir, "page.txt"), String(page));
        const until = Date.now() + 5000;
        while ((await number("shown")) !== page) {
          if (Date.now() > until) throw Error("Guide timeout");
          await wait(80);
        }
        await wait(400);
        return readFile(join(dir, "guide" + page + ".jpg"));
      },
    };
  } catch (e) {
    child.kill();
    throw e;
  }
}
async function main() {
  if (command === "doctor") return doctor(true);
  if (command === "replay") {
    const { report } = await replayCustomer(planPath, await json(directory));
    await writeFile(join(planPath, "recovered.html"), report.html, {
      flag: "wx",
    });
    return;
  }
  const queued = command === "queued";
  if (
    (!queued && command !== "run") ||
    !rectangle ||
    (queued && directory !== "--host")
  )
    throw Error(
      "run PLAN OUTPUT HWND WIDTH,HEIGHT,LEFT,TOP [GUIDE] | queued STUDY_DIR --host HWND WIDTH,HEIGHT,LEFT,TOP [GUIDE] | doctor | replay OUTPUT RECEIPT",
    );
  const hwnd = Number(windowId),
    crop = rectangle.split(",").map(Number);
  captureArgs({ hwnd, crop, file: "probe.mkv" });
  const root = queued ? resolve(planPath, "archive") : resolve(directory),
    plan = await json(queued ? join(planPath, "plan.json") : planPath),
    guide = guidePath ? await readFile(guidePath) : undefined;
  if (!!guide !== (plan.mode === "guided" || plan.mode === "paired"))
    throw Error("Guide and mode must agree");
  if (
    guide &&
    (!guide.length ||
      guide.length > 2 ** 20 ||
      guide.includes(0) ||
      guide.subarray(0, 4).toString() === "%PDF")
  )
    throw Error("Use a UTF-8 text guide");
  await doctor(!!guide);
  let dir;
  const host = {
    async prepare(next, sink) {
      dir = join(root, "host-" + (next.recorded ? "B" : "A"));
      await mkdir(dir, { mode: 0o700 });
      await publish(dir, "request", {
        hwnd,
        crop,
        guideAvailable: next.guideAvailable,
        start: next.start,
      });
      console.log("Awaiting trusted host", dir);
      const selection = await receive(
        dir,
        "start",
        AbortSignal.timeout(900000),
      );
      if (selection.hwnd !== hwnd) throw Error("Wrong window");
      const tracks = [];
      let book,
        closed = false;
      const controller = new AbortController();
      const signal = controller.signal;
      async function track(surface, target, rect) {
        const rec = await startWindowTrack(
          sink,
          ff,
          {
            hwnd: target,
            crop: rect,
            content: surface === "app" ? selection.content : rect,
          },
          surface,
        );
        tracks.push({ surface, rec });
        if (closed) {
          await rec.stop();
          throw Error("Preparation expired");
        }
      }
      async function monitor() {
        while (!closed) {
          const at = Date.now();
          book?.check();
          for (const { surface, rec } of tracks) {
            const health = rec.health;
            if (
              rec.error ||
              health.state !== "recording" ||
              Math.abs(at - health.sampledAt) > 2500
            )
              throw rec.error ?? Error("Recording heartbeat lost");
            await appendFile(
              join(dir, "health.log"),
              JSON.stringify({ surface, ...health }) + "\n",
            );
          }
          if (!closed) await publish(dir, "live", { at });
          await wait(450);
        }
      }
      let monitoring;
      return {
        context: selection.context,
        isolated: selection.isolated,
        startConfirmed: selection.startConfirmed,
        preflightTimeoutMs: 90000,
        async preflight(deadline) {
          const [w, h, x, y] = crop;
          if (
            w + x > selection.width ||
            h + y > selection.height ||
            !Array.isArray(selection.content)
          )
            throw Error("Confirm content boundary");
          if (next.guideAvailable) book = await viewer(dir, guide, signal);
          deadline.throwIfAborted();
          await track("app", hwnd, crop);
          const health = tracks[0].rec.health;
          if (
            health.width !== selection.width ||
            health.height !== selection.height
          )
            throw Error("Wrong window dimensions");
          if (book) await track("guide", book.hwnd, [1344, 880, 0, 0]);
          monitoring = monitor().catch((e) => controller.abort(e));
          return !signal.aborted;
        },
        async perform(packet, view, deadline) {
          const active = AbortSignal.any([signal, deadline]);
          await publish(dir, "brief", {
            ...packet,
            ...(book ? { pages: book.pages } : {}),
          });
          for (let i = 0; ; i++) {
            const event = await receiveEvent(
              dir,
              i,
              active,
              ff,
              crop,
              selection,
            );
            if (event.kind === "finish") return event.result;
            let jpeg,
              surface = "app",
              input,
              at = event.at;
            if (event.kind === "guide") {
              if (!book) throw Error("Guide not available");
              jpeg = await book.show(event.page);
              surface = "guide";
              at = Date.now();
            } else {
              if (!["click", "scroll", "view"].includes(event.kind))
                throw Error("Invalid input");
              if (event.kind !== "view")
                input = { kind: event.kind, at: event.start };
              const source = join(dir, i + ".jpg");
              try {
                jpeg = await cropFrame(ff, source, crop);
              } finally {
                await unlink(source);
              }
            }
            active.throwIfAborted();
            await view(jpeg, surface, input, at);
            await publish(dir, "ack-" + i, { frame: i });
          }
        },
        async close() {
          closed = true;
          await monitoring;
          const failure = signal.reason;
          controller.abort();
          try {
            const stops = await Promise.allSettled(
              tracks.map(async ({ surface, rec }) => {
                const start = Date.now(),
                  info = await rec.stop();
                return {
                  surface,
                  ...info,
                  started: rec.firstFrameAt,
                  shutdownMs: Date.now() - start,
                  health: rec.health,
                };
              }),
            );
            for (const s of stops) if (s.status === "rejected") throw s.reason;
            if (failure) throw failure;
            await publish(
              dir,
              "closed",
              stops.map((s) => s.value),
            );
          } finally {
            book?.close();
          }
        },
      };
    },
    review: () => receive(dir, "review", AbortSignal.timeout(900000)),
  };
  const result = queued
    ? await runQueued(resolve(planPath), host, guide)
    : await runCustomer({ plan, directory: root, guide }, host);
  console.log(result.verified, result.report.decision, result.report.totals);
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
