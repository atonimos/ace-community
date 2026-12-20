import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Worker, parentPort, workerData } from "node:worker_threads";
import { publish, receive, statusBox } from "./host-link.js";

const execute = promisify(execFile);
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
async function stableDigest(ff, { jpeg, width, height }, [x, y, w, h]) {
  const header = Buffer.from(`P6\n${width} ${height}\n255\n`);
  const size = header.length + width * height * 3;
  if (!Number.isSafeInteger(size) || size > 64 * 1024 * 1024)
    throw Error("Unsupported screen size");
  const task = execute(ff, [
    "-v", "error", "-xerror", "-nostdin", "-f", "mjpeg", "-i", "pipe:0",
    "-frames:v", "1", "-f", "image2pipe", "-c:v", "ppm", "pipe:1",
  ], { windowsHide: true, encoding: "buffer", timeout: 5000, maxBuffer: size });
  const stdin = task.child.stdin;
  stdin?.on("error", () => task.child.kill());
  stdin?.end(jpeg);
  const { stdout } = await task;
  if (stdout.length !== size || !stdout.subarray(0, header.length).equals(header))
    throw Error("Unexpected screen dimensions");
  // Change only a temporary decoded buffer. Keep chrome and original evidence intact.
  for (let row = y; row < y + h; row++) {
    const start = header.length + (row * width + x) * 3;
    stdout.fill(0, start, start + w * 3);
  }
  return hash(stdout);
}

// Windows process startup can stall the recording heartbeat on the main thread.
if (workerData?.operation === "compare-status") {
  const { dir, ff, width, height, box, event } = workerData;
  const { id, split, before, after } = event;
  const pair = await readFile(join(dir, "status-" + id + ".jpg"));
  if (!Number.isSafeInteger(split) || split <= 0 || split >= pair.length)
    throw Error("Invalid screenshot pair");
  const a = pair.subarray(0, split), b = pair.subarray(split);
  if (hash(a) !== before || hash(b) !== after) throw Error("Screen digest mismatch");
  const decode = jpeg => stableDigest(ff, { jpeg, width, height }, box);
  const results = await Promise.allSettled([decode(a), decode(b)]);
  const equal = results.every(r => r.status === "fulfilled") &&
    results[0].value === results[1].value;
  parentPort.postMessage(equal);
}

// A comparison belongs to the next event slot. It never creates an operator
// observation or consumes an input. Failed comparisons still allow a new view.
export async function receiveEvent(dir, index, signal, ff, crop, { width, height }) {
  const name = "event-" + index;
  const event = await receive(dir, name, signal);
  if (event.kind !== "status") return event;
  const { id, region, x, y, before, after } = event;
  if (typeof id !== "string" || !/^[a-f0-9-]{36}$/.test(id) || !Number.isSafeInteger(x) ||
      !Number.isSafeInteger(y) || x < 0 || y < 0 || x >= crop[0] || y >= crop[1])
    throw Error("Invalid comparison request");
  const box = statusBox(region, crop, x, y);
  const equal = await new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), {
      workerData: { operation: "compare-status", dir, ff, width, height, box, event },
      execArgv: [],
    });
    worker.once("message", resolve);
    worker.once("error", reject);
    worker.once("exit", () => reject(Error("Comparison worker exited without a result")));
  });
  signal.throwIfAborted();
  await publish(dir, "status-" + id, { id, before, after, equal });
  return receive(dir, name + "-final", signal);
}
