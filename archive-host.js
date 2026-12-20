import { mkdir, writeFile, appendFile, lstat } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { commissionInput } from "./commission.ts";
import { runStudy } from "./orchestrate.js";
import { collectEvidence, verifyEvidence } from "./archive.js";

// Trusted host only. The screen adapter owns window selection, recording and
// redaction. Never give the operator the recorder or access to this directory.
export async function runRecordedStudy(
  client,
  input,
  host,
  directory,
  guideBytes,
) {
  const plan = commissionInput.parse(input);
  if (plan.channel !== "screen" || !!guideBytes !== !!plan.guide)
    throw Error("Screen study and matching guide required");
  if (
    guideBytes &&
    !plan.guide
      .toLowerCase()
      .includes(createHash("sha256").update(guideBytes).digest("hex"))
  )
    throw Error("Wrong guide digest");
  await mkdir(directory, { mode: 0o700 });
  const put = (name, data) =>
    writeFile(join(directory, name), data, { flag: "wx", mode: 0o600 });
  const save = (name, data) =>
    put(name + ".json", JSON.stringify(data, null, 2) + "\n");
  await save("private-plan", plan);
  const capture = { version: 1, runs: [] };
  if (guideBytes) {
    capture.guide = "guide.txt";
    await put(capture.guide, guideBytes);
  }
  const state = await runStudy(client, plan, {
    async prepare(next) {
      const index = capture.runs.length;
      if (next.run !== plan.study + "." + (index + 1))
        throw Error("Recording requires a fresh study");
      const id = index ? "B" : "A";
      const frames = "frames-" + id;
      await mkdir(join(directory, frames), { mode: 0o700 });
      const run = { frames };
      const reserved = new Map();
      let lastObservation = 0;
      capture.runs.push(run);
      let n = 0,
        closed = false;
      function check(surface) {
        if (
          closed ||
          !(surface === "app" || (surface === "guide" && next.guideAvailable))
        )
          throw Error("Unavailable capture surface");
      }
      const session = await host.prepare(next, {
        startVideo(surface = "app", format = "mkv") {
          check(surface);
          if (
            !["mkv", "mp4", "webm"].includes(format) ||
            (surface === "app" ? run.video : run.guideTrack)
          )
            throw Error("Invalid or duplicate track");
          const track = {
            video: id + "-" + surface + "." + format,
          };
          if (surface === "app") Object.assign(run, track);
          else run.guideTrack = track;
          reserved.set(surface, Date.now());
          return join(directory, track.video);
        },
        // The adapter confirms an encoded frame, not just a spawned process.
        videoReady(surface = "app", started = Date.now()) {
          check(surface);
          const track = surface === "app" ? run : run.guideTrack;
          if (!track?.video || track.started !== undefined)
            throw Error("Missing or already confirmed recording");
          if (
            !Number.isSafeInteger(started) ||
            started < reserved.get(surface) ||
            started > Date.now()
          )
            throw Error("Invalid first frame timestamp");
          track.started = started;
        },
        async frame(jpeg, surface = "app", at = Date.now()) {
          check(surface);
          if (
            run.started === undefined ||
            (surface === "guide" && run.guideTrack?.started === undefined) ||
            !Number.isSafeInteger(at) ||
            at > Date.now() ||
            at < lastObservation ||
            at < run.started ||
            (surface === "guide" && at < run.guideTrack.started) ||
            n >= 512 ||
            !(jpeg instanceof Uint8Array) ||
            !jpeg.length
          )
            throw Error("Invalid capture");
          lastObservation = at;
          const i = n++;
          await put(frames + "/" + i + ".jpg", jpeg);
          await appendFile(
            join(directory, frames, "times.log"),
            [i, at, surface, false].join(" ") + "\n",
            { mode: 0o600 },
          );
        },
      });
      const { context, channel, isolated, startConfirmed, guideAvailable } =
        session;
      try {
        await save(id + "-setup", {
          context,
          channel,
          isolated,
          startConfirmed,
          guideAvailable,
        });
      } catch (error) {
        closed = true;
        await session.close();
        throw error;
      }
      return {
        context,
        channel,
        isolated,
        startConfirmed,
        guideAvailable,
        readOnly: session.readOnly,
        async preflight(signal) {
          if (session.preflight && (await session.preflight(signal)) !== true)
            return false;
          for (const track of [run, run.guideTrack].filter(Boolean)) {
            if (track.started === undefined) return false;
            const info = await lstat(join(directory, track.video));
            if (!info.isFile() || !info.size) return false;
          }
          return !signal.aborted;
        },
        preflightTimeoutMs: session.preflightTimeoutMs,
        perform: (...args) => session.perform(...args),
        async close() {
          closed = true;
          await session.close();
        },
      };
    },
    review: (...args) => host.review(...args),
    async checkpoint(record) {
      const id = capture.runs.length === 1 ? "A" : "B";
      await save(id + "-result", record.result);
      await save(id + "-review", record.review);
      await host.checkpoint?.(record);
    },
  });
  if (!state.report || !capture.runs.length)
    throw Error("No complete fresh assessment to seal");
  await save("capture", capture);
  const receipt = await collectEvidence(directory);
  await verifyEvidence(directory, receipt);
  return { state, receipt };
}
