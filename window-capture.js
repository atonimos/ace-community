// Optional Windows host adapter. The operator never receives a file path.
import { spawn } from "node:child_process";
import { Worker } from "node:worker_threads";
import { existsSync } from "node:fs";
import { join, basename, dirname } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

// Physical pixels. A host can additionally pin the full authorised content
// rectangle independently of the encoder crop.
export function checkBoundary(
  { hwnd, crop, content },
  sample,
  initial = sample,
) {
  const valid = (n) => Number.isSafeInteger(n) && n > 0;
  if (
    !sample ||
    !valid(hwnd) ||
    sample.hwnd !== hwnd ||
    sample.visible !== true ||
    !["width", "height", "pid"].every(
      (k) => valid(sample[k]) && sample[k] === initial[k],
    ) ||
    !Array.isArray(crop) ||
    crop.length !== 4 ||
    !Array.from(crop).every(
      (n, i) => Number.isSafeInteger(n) && n >= (i < 2 ? 2 : 0) && n % 2 === 0,
    ) ||
    crop[0] + crop[2] > sample.width ||
    crop[1] + crop[3] > sample.height ||
    (content !== undefined &&
      (!Array.isArray(content) ||
        content.length !== 4 ||
        crop.some((n, i) => n !== content[i])))
  )
    throw Error("Invalid or changed capture boundary");
}

export function captureArgs({ hwnd, crop, file }) {
  if (!Number.isSafeInteger(hwnd) || hwnd <= 0)
    throw Error("Select one authorised window");
  if (
    !Array.isArray(crop) ||
    crop.length !== 4 ||
    crop.some(
      (n, i) => !Number.isSafeInteger(n) || n < (i < 2 ? 2 : 0) || n % 2,
    )
  )
    throw Error("Supply even crop dimensions and offsets");
  if (
    typeof file !== "string" ||
    !/^[a-zA-Z0-9_-]{1,64}\.mkv$/.test(file) ||
    file.startsWith("-")
  )
    throw Error("Supply a local recording name");

  return [
    "-loglevel",
    "error",
    "-n",
    "-nostdin",
    "-filter_complex_threads",
    "1",
    "-filter_complex",
    "gfxcapture=hwnd=" +
      hwnd +
      ":max_framerate=24:display_border=1," +
      "hwdownload,format=bgra,crop=" +
      crop.join(":") +
      ",format=yuv420p",
    "-fps_mode",
    "passthrough",
    "-an",
    "-threads",
    "1",
    "-c:v",
    "rawvideo",
    "-f",
    "rawvideo",
    "-flush_packets",
    "1",
    "pipe:1",
  ];
}

const fps = 24;
export function recordWindow(ffmpeg, options) {
  captureArgs(options);
  if (process.platform !== "win32")
    throw Error("Windows capture requires Windows");
  const { hwnd, crop, content, file, directory = "." } = options;
  if (existsSync(join(directory, file)))
    throw Error("Need an unused recording name");
  // Keep the raw pipes and capture clock independent of host-side work.
  const worker = new Worker(new URL("./capture-worker.js", import.meta.url), {
    workerData: { ffmpeg, options: { hwnd, crop, content, file, directory } },
    execArgv: [],
  });
  let frames = 0,
    health = { state: "starting", frames: 0 },
    firstFrameAt,
    failure,
    result,
    closing;
  worker.on("message", (msg) => {
    if (msg.error) {
      failure ??= msg.error;
      return;
    }
    frames = msg.frames;
    health = msg.health;
    firstFrameAt = msg.firstFrameAt;
    if (msg.result) result = msg.result;
  });
  worker.on("error", (error) => {
    failure ??= error;
  });
  const done = new Promise((resolve) => {
    worker.once("exit", (code) => {
      if (code || !result)
        failure ??= Error("Capture worker exited without a recording");
      resolve();
    });
  });
  return {
    get health() {
      return {
        ...health,
        state: failure
          ? "failed"
          : result
            ? "closed"
            : closing
              ? "stopping"
              : health.state,
      };
    },
    get firstFrameAt() {
      return firstFrameAt;
    },
    get frames() {
      return frames;
    },
    get error() {
      return failure;
    },
    stop() {
      if (!closing) {
        worker.postMessage("stop");
        closing = done.then(() => {
          if (failure) throw failure;
          return result;
        });
      }
      return closing;
    },
  };
}

// The graphics reader may block indefinitely between desktop changes. It
// never owns the output file. Only the encoder needs to finalise a container.
export function encodeFrames(ffmpeg, options, openSource) {
  captureArgs(options);
  const {
    file,
    crop: [width, height],
    directory = ".",
  } = options;
  const path = join(directory, file);
  if (existsSync(path)) throw Error("Need an unused recording name");
  const size = (width * height * 3) / 2;
  if (size > 128 * 1024 * 1024) throw Error("Capture too large");
  const source = openSource();
  let encoder;
  try {
    encoder = spawn(
      ffmpeg,
      [
        "-loglevel",
        "error",
        "-n",
        "-stats_period",
        "0.1",
        "-f",
        "rawvideo",
        "-pixel_format",
        "yuv420p",
        "-video_size",
        width + "x" + height,
        "-framerate",
        String(fps),
        "-i",
        "pipe:0",
        "-an",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-tune",
        "zerolatency",
        "-crf",
        "15",
        "-threads",
        "4",
        "-g",
        "48",
        "-cluster_time_limit",
        "250",
        "-flush_packets",
        "1",
        "-progress",
        "pipe:1",
        path,
      ],
      { windowsHide: true, stdio: ["pipe", "pipe", "inherit"] },
    );
  } catch (error) {
    source.kill();
    throw error;
  }
  let frames = 0,
    written = 0,
    latest,
    lastWritten,
    partial = Buffer.allocUnsafe(size),
    offset = 0;
  let failure,
    closing,
    start,
    pending = "",
    blocked = false,
    ending = false;
  const started = Date.now();
  let firstFrameAt,
    sourceAt,
    progressAt,
    sourceFrames = 0,
    complete = false;
  const timer = setInterval(pump, 10);
  function fail(error) {
    failure ??= error;
    clearInterval(timer);
    source.kill();
    if (!encoder.stdin.destroyed) encoder.stdin.destroy();
    encoder.kill();
  }
  const done = (child) =>
    new Promise((resolve) => {
      child.once("error", fail);
      child.once("close", (code) => resolve(code));
    });
  const reader = done(source),
    writer = done(encoder);
  reader.then(() => {
    if (!closing) fail(Error("Capture source stopped unexpectedly"));
  });
  writer.then((code) => {
    if (code !== 0 || !ending)
      fail(Error("Encoder failed to finalise recording"));
  });
  source.stdout.on("error", fail);
  source.stdout.once("end", () => {
    if (!closing) fail(Error("Capture stream ended unexpectedly"));
  });
  encoder.stdin.on("error", fail);
  encoder.stdout.on("error", fail);
  encoder.stdout.setEncoding("utf8").on("data", (chunk) => {
    const lines = (pending + chunk).split(/\r?\n/);
    pending = lines.pop();
    for (const line of lines) {
      if (!/^frame=\d+$/.test(line)) continue;
      const next = Number(line.slice(6));
      if (next > frames) progressAt = performance.now();
      frames = next;
    }
  });
  source.stdout.on("data", (chunk) => {
    if (closing || failure) return;
    for (let i = 0; i < chunk.length;) {
      const count = chunk.copy(partial, offset, i, i + size - offset);
      i += count;
      offset += count;
      if (offset === size) {
        latest = partial;
        partial = Buffer.allocUnsafe(size);
        offset = 0;
        start ??= performance.now();
        sourceAt = performance.now();
        sourceFrames++;
        firstFrameAt ??= Date.now();
        pump();
      }
    }
  });
  encoder.stdin.on("drain", () => {
    blocked = false;
    pump();
  });
  function pump() {
    if (failure || ending) return;
    if (progressAt !== undefined && performance.now() - progressAt > 3000)
      return fail(Error("Capture encoder stopped reporting progress"));
    if (!frames && Date.now() - started > 15000)
      return fail(Error("First frame timed out"));
    if (!latest) return;
    const due = Math.max(
      Math.floor((((stopAt ?? performance.now()) - start) * fps) / 1000) + 1,
      closing && latest !== lastWritten ? written + 1 : 0,
    );
    if (due - written > fps * 2)
      return fail(Error("Capture encoder fell behind"));
    // A full pipe may never drain. Keep checking the clock while blocked.
    if (blocked) return;
    while (written < due) {
      written++;
      lastWritten = latest;
      if (!encoder.stdin.write(latest)) {
        blocked = true;
        return;
      }
    }
    if (closing) {
      ending = true;
      encoder.stdin.end();
    }
  }
  let stopAt;
  async function finish() {
    source.kill();
    if (!latest) fail(Error("No complete capture frame"));
    else pump();
    let deadline;
    const timeout = new Promise((_, reject) => {
      deadline = setTimeout(() => {
        fail(Error("Capture shutdown timed out"));
        reject(failure);
      }, 8000);
    });
    try {
      await Promise.race([Promise.all([reader, writer]), timeout]);
      if (failure) throw failure;
      if (!frames || frames !== written)
        throw Error("Incomplete recording. Inspect local evidence.");
      complete = true;
      return { frames, durationMs: Math.round((frames * 1000) / fps) };
    } catch (error) {
      failure ??= error;
      throw failure;
    } finally {
      clearTimeout(deadline);
      clearInterval(timer);
    }
  }
  return {
    get health() {
      const now = performance.now();
      const age = (at) => (at === undefined ? null : Math.round(now - at));
      return {
        state: failure
          ? "failed"
          : complete
            ? "closed"
            : closing
              ? "stopping"
              : frames
                ? "recording"
                : "starting",
        frames,
        sourceFrames,
        sourceAgeMs: age(sourceAt),
        progressAgeMs: age(progressAt),
        pendingFrames: Math.max(0, written - frames),
      };
    },
    get firstFrameAt() {
      return firstFrameAt;
    },
    get frames() {
      return frames;
    },
    get error() {
      return failure;
    },
    stop() {
      if (!closing) {
        stopAt = performance.now();
        closing = Promise.resolve().then(finish);
      }
      return closing;
    },
  };
}

// Trusted prepare hook. Call after login and close the returned recorder in
// session.close. The recorder is never passed to the operator.
export async function startWindowTrack(
  sink,
  ffmpeg,
  { hwnd, crop, content },
  surface = "app",
) {
  captureArgs({ hwnd, crop, file: "check.mkv" });
  const path = sink.startVideo(surface);
  const rec = recordWindow(ffmpeg, {
    hwnd,
    crop,
    content,
    directory: dirname(path),
    file: basename(path),
  });
  try {
    while (!rec.frames && !rec.error) await wait(25);
    if (rec.error) throw rec.error;
    sink.videoReady(surface, rec.firstFrameAt);
    return rec;
  } catch (error) {
    await rec.stop().catch(() => {});
    throw error;
  }
}
