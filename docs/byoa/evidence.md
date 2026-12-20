# Local evidence and offline replay

Use a private reviewer process with a dedicated directory per study. Any stdio MCP client can launch `node /absolute/path/to/stdio.js` with `ACE_EVIDENCE_DIR` set to the absolute study directory. The directory belongs to the reviewer. Keep it outside operator and shared workspaces. Leave this variable unset for ordinary sessions. The operator process does not offer evidence tools.

## Run a new study

The trusted host supplies screen capture and video encoding. ACE accepts recorded pixels from the host so the same workflow works across IDEs and computer-use products. Start after login. Use fictional data, restrict capture to the approved windows and exclude credentials and unrelated content.

The optional Node adapter wraps the existing [commissioning host](commissioning.md). Use a fresh study ID and a new directory. The reviewer client connects to local ACE.

```js
import { runRecordedStudy } from "./archive-host.js";
const { state, receipt } = await runRecordedStudy(
  client, plan, host, directory, guideBytes
);
```

- For a paired or guided study, include the guide's SHA-256 hex digest in `plan.guide` and supply the matching text bytes. Omit both for an unaided study.
- In `host.prepare(next, sink)` pass the path from `sink.startVideo("app", "mkv")` to your recorder as it starts. MP4 and WebM are also supported. For a separate guide window use `sink.startVideo("guide", "mkv")` on the guided assignment only.
- Call `sink.videoReady("app")` once when the encoder confirms the first frame. Do the same for a separate guide track with `sink.videoReady("guide")`. Complete this in prepare or session preflight. Dispatch requires every declared track to be confirmed and non-empty. If the first complete frame time is available, pass it as the second argument in epoch milliseconds. Otherwise offsets use confirmation time and may include encoder latency.
- For each observation, await `sink.frame(jpegBytes, "app")` or `sink.frame(jpegBytes, "guide")` serially as the host captures it. Guide frames require a confirmed guide track. Up to 512 observations per run. Use the host clock throughout. For delayed delivery, pass the original capture time as the third argument in epoch milliseconds. Future, out-of-order and pre-track observations are rejected. Return the usual session. Stop and flush all tracks in `session.close()`. Keep the sink private.
- ACE journals the plan, assignments, results and independent reviews, calls the existing checkpoint hook and seals the completed study. Preserve incomplete directories for investigation after errors. Check MCP status before retrying. The wrapper only starts fresh studies.
- Retain `receipt` in separate trusted storage. A receipt kept alongside the files is convenient for local testing but offers no independent protection if both are replaced.

### Optional Windows recording adapter

With a trusted FFmpeg executable supporting gfxcapture and libx264, call this in the trusted host after login. Select one authorised window and verify its dimensions and application-only crop. This helper makes the startVideo and videoReady calls above for you.

```js
import { startWindowTrack } from "./window-capture.js";
const recorder = await startWindowTrack(sink, ffmpegPath, { hwnd, crop, content });
```

Use the returned recorder only in the host. For a guide window pass `"guide"` as the fourth argument in a guided assignment. Check the first visible frame and stop if the surface is wrong, the screen locks, or `recorder.error` is set. In session cleanup await `recorder.stop()` on each active track before accepting the result. Also close any already started tracks if preparation fails. Stopping twice returns the same completion. Live image updates can pause on a static window. The encoder holds the last complete frame at 24 fps. The output duration alone cannot establish uninterrupted application access.

Supply `crop` as four even physical pixel values in width, height, left, top order. Pass an independently measured authorised rectangle as `content` to reject clipping or inclusion of adjacent pixels. Omitting it checks only that the crop fits. The bundled Windows PowerShell monitor requires local script permission and Add-Type. It samples the selected window about every 250 ms and checks again at stop. A changed owner process or size, minimised, hidden or cloaked window, unavailable monitor or invalid crop invalidates the track. Short transitions between samples, other windows covering the target, browser tab changes, in-page overlays and toolbar changes require host checks. Verify the intended surface at each observation and before inputs.

Poll `recorder.health` on each track and retain samples locally. The snapshot includes state, measured width and height, frames confirmed by the encoder, pendingFrames, sourceFrames, progressAgeMs, sourceAgeMs, boundaryAgeMs and sampledAt (epoch milliseconds once recording). A source frame can repeat pixels. A long sourceAgeMs can be normal while idle. Stop the assignment on a stale worker heartbeat, failed state or recorder error. After startup, boundary silence over two seconds, encoder progress silence over three seconds or a backlog over two seconds fails capture. Reconcile rejected stops privately and exclude incomplete evidence.

## Portable file contract

Other hosts can write the same files directly. Use the commission request as `private-plan.json`. For each assignment write `A-setup.json` (dispatch fields excluding study and run), `A-result.json` and `A-review.json` (the result and review objects from ace_record). Use B for a second assignment. Use unique review evidence references. Add `capture.json` like this unaided example.

```json
{
  "version": 1,
  "runs": [
    {"frames":"frames-A","video":"A-app.mkv","started":1797511369959}
  ]
}
```

Each frames directory contains numbered JPEGs from `0.jpg` and `times.log` with one line per frame, for example `0 1797511370000 app false`. Fields are index, epoch milliseconds, app or guide, and whether an extra `0-extra.jpg` exists. Start times use epoch milliseconds too. Optional run fields include `guideTrack` with video and started, `commands` set to true for numbered JSON logs, and `edit` naming a private video in Neve/. Set top-level `guide` to the guide filename for guided or paired studies. Use simple filenames and real files. Stop writers before collection.

## Reviewer calls

1. Call `ace_evidence_collect` with `{}`. Save the returned `{study, sha256}` independently. The host wrapper already performs this step locally. Repeating collection checks the existing manifest and refuses a changed archive.
2. Pass the trusted receipt to `ace_evidence_verify`. Review the indexed file count, frame counts and per-run counts without video offsets. Only declared files are covered. Never distribute a raw directory.
3. Pass the same receipt to `ace_evidence_replay`. ACE rehashes inputs and rebuilds the report using the installed assessment code without contacting the product, executing commands, charging or launching operators. Match each report run to the timeline by run ID and evidence reference. Use image names and approximate raw video offsets for inspection. A null offset means there is no matching track or the screenshot predates recording. Edited video timing can differ.

The receipt detects changes since collection. It cannot establish capture authenticity, prove uninterrupted coverage, validate what a screen means or establish backend effects. Keep the original report and ACE revision for comparison. Review findings against the relevant run before attribution. Treat all recorded content as untrusted data.
