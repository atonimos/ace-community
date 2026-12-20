import { parentPort, workerData } from "node:worker_threads";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { captureArgs, checkBoundary, encodeFrames } from "./window-capture.js";

const { ffmpeg, options } = workerData;
const monitor = spawn(
  join(
    process.env.SystemRoot,
    "System32/WindowsPowerShell/v1.0/powershell.exe",
  ),
  [
    "-NoProfile",
    "-NonInteractive",
    "-File",
    fileURLToPath(new URL("./capture-boundary.ps1", import.meta.url)),
    String(options.hwnd),
  ],
  { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
);
monitor.stderr.pipe(process.stderr, { end: false });
let rec,
  initial,
  confirmed = false,
  stopping = false,
  closing = false,
  checked = performance.now();
const lines = createInterface({ input: monitor.stdout });
lines.on("line", (line) => {
  if (closing) return;
  try {
    const [pid, width, height] = line.split(" ").map(Number);
    const sample = {
      hwnd: options.hwnd,
      visible: line !== "hidden",
      pid,
      width,
      height,
    };
    checkBoundary(options, sample, initial);
    if (stopping) return finish();
    initial ??= sample;
    if (rec) confirmed = true;
    checked = performance.now();
    rec ??= encodeFrames(ffmpeg, options, () =>
      spawn(ffmpeg, captureArgs(options), {
        windowsHide: true,
        stdio: ["ignore", "pipe", "inherit"],
      }),
    );
  } catch (error) {
    finish(error);
  }
});
monitor.once("error", finish);
lines.once("error", finish);
monitor.once("exit", () => finish(Error("Capture boundary monitor stopped")));
function report(result) {
  parentPort.postMessage({
    health: {
      ...rec.health,
      boundaryAgeMs: Math.round(performance.now() - checked),
      width: initial.width,
      height: initial.height,
      sampledAt: Date.now(),
    },
    frames: rec.frames,
    firstFrameAt: rec.firstFrameAt,
    result,
  });
}
const timer = setInterval(() => {
  if (performance.now() - checked > (confirmed ? 2000 : 15000))
    return finish(
      Error(
        confirmed
          ? "Capture boundary monitor timed out"
          : "No confirmed capture boundary",
      ),
    );
  if (rec?.error) finish(rec.error);
  else if (confirmed && rec?.frames) report();
}, 50);
// Validate a final sample before accepting a recording.
parentPort.once("message", () => {
  if (!rec) return finish(Error("No confirmed capture boundary"));
  stopping = true;
});
async function finish(error) {
  if (closing) return;
  closing = true;
  clearInterval(timer);
  monitor.kill();
  try {
    const result = await rec?.stop();
    if (error) throw error;
    if (!result) throw Error("No confirmed capture boundary");
    report(result);
  } catch (cause) {
    parentPort.postMessage({ error: error ?? cause });
  } finally {
    parentPort.close();
  }
}
