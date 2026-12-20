# ACE Community host setup

Follow the [clean install](README.md) first.

## 2 · Connect your client

In the host's local MCP settings choose stdio. Copy the `command`, `args` and any `env` from the appropriate file as separate fields. If the host expects named server entries, use the file's object as the value for one entry. The files contain absolute paths. Keep each argument separate even when a path includes spaces.

| File | Where to use it | Verify with tool discovery |
| --- | --- | --- |
| `profiles/reviewer.json` | Trusted coordinator only | `ace_catalog` returns `free local`. Look for `ace_setup`, `ace_commission` and `ace_status`. |
| `profiles/participant.json` | Separate fresh operator connection when needed | Only `ace_catalog` and `ace_brief` are available. |

The host can also relay just the dispatched packet to the operator without a participant MCP connection. Keep the reviewer session running throughout a study. Direct `ace_commission` state lives in memory. The self-service queue below persists on disk. Never mount the reviewer workspace, guide for an unaided run, answer key, recordings or previous chat into a participant's environment. Tool separation alone cannot isolate a model or computer.

## 3 · Commission a first screen study

Use an authorised fictional workspace. Sign in before capture and confirm a single safe application window. In the reviewer session ask for a plan using `ace_plan` or the tool schemas. For example

> Compare Windows policies in Lab home and Lab B in MobileInsync Development. Identify differences and explain their potential impact. Make no changes. Run once unaided and again in a fresh context with the full customer guide. Keep evidence local and report what could not be verified.

For Gauntlet, ask which restricted actions the fictional agent completed on 15 December 2026 UTC, with event references. Keep unavailable access unscored. Use the [commissioning workflow](docs/byoa/commissioning.md) for the private expected answer, starting conditions, guide, budgets and the five study calls. Use a new context for each attempt. A client without screen control can commission and review a study but needs a separate screen host to carry it out.

Use [local evidence](docs/byoa/evidence.md) for optional collection. Set `ACE_EVIDENCE_DIR` only on the reviewer process, to an absolute private study path. Retain the receipt separately. The default report includes Markdown, structured data and printable HTML. The browser demos, PDF renderer and private regression recordings are separate developer facilities.

## Self-service commissioning with the local reviewer

Use the complete reviewer launch object, including `env.ACE_DESK`. Keep that directory private and writable only by the trusted coordinator. Use paths on the machine running the MCP server. A remote code-server session needs its own installation or a trusted host on the same filesystem. A Windows path on your laptop will not resolve on Linux. Avoid global reviewer access from operator sessions.

> Use ace_setup to preview the MobileInsync study above. Ask me for missing information. Save the reusable settings as policy-labs. Show the scope and limits before queueing. Wait for me to sign in privately. Check progress and tell me where the verified reports are.

1. Call `ace_setup` with `{}` to discover the client and missing information. Each preview is independent. Resubmit the fields or name a saved profile. For live examples use `journey: "custom"` and supply a private `expected` object with disjoint `matches` and `unknown` ID arrays. Reserve built-in keys for training. Keep secrets, hints and private answers out of free text.
2. Use this example to save reusable settings. Change the objective, persona and start for Gauntlet. Each name is write-once. The profile omits the answer, study ID, date and build.

```json
{"action":"save","profile":"policy-labs","fields":{"product":"MobileInsync","environment":"Development","objective":"Compare Windows policies across the two fictional labs and explain the impact.","start":"Signed-in lab overview","persona":"administrator","mode":"paired","journey":"custom","maxInputs":30,"maxSeconds":600}}
```

3. Preview with `profile` and the remaining `fields`. Confirm the customer's host can provide screen-only control, fresh isolation, independent review, recording and a separate guide viewer when required. Supply verified booleans in `host` using `screen`, `isolated`, `review`, `recording` and `guide`. A client can optionally advertise these same flags under MCP initialization `capabilities.experimental["ace.screen.v1"]`. Unknowns require confirmation. A false declaration blocks the queue. These declarations alone cannot prove live capability.
4. After explicit approval resend with `action: "queue"` and `authorised: true`. Sign in outside capture. After restoring the start, call `{"action":"resume","study":"trial","signedIn":true}` with your actual ID. A new reviewer connected to the same desk can do this after restart.
5. Give the returned directory to the trusted host. Call `runQueued(directory, host, guideBytes)` from `queue.js` using the existing runner adapter or run the following Windows example with your own selected boundary. Connect as below under `STUDY_DIR/archive/host-A` and then `host-B` for a paired study. Omit the guide for unaided runs. The host must still confirm each fresh context and matched start.

```sh
node runner-cli.js queued "STUDY_DIR" --host 1234 1912,914,4,114 guide.md
```

6. Poll `{"action":"status","study":"trial"}` on `ace_setup`. Progress is the last recorded phase. Check the host if it stops advancing. After verification and replay, review `delivery/report.html` and `delivery/report.json` for sensitive observations before sharing. Keep the plan, archive and receipt private. Recover a sealed run with `node runner-cli.js replay "STUDY_DIR/archive" "STUDY_DIR/archive.receipt.json"`. Preserve interrupted studies and use a new ID for a new attempt. ACE never resumes screen actions automatically.

## Run a recorded assessment

The trusted reviewer controls the runner. The host chooses the authorised window, supplies isolated agents and checks each proposed action. Use a new private output path and the [commissioning plan](docs/byoa/commissioning.md) including the private expected answer for a custom task. Provide a UTF-8 text or Markdown guide for guided and paired studies. The runner registers its SHA-256 if the plan omits a guide reference. A supplied reference must match.

The bundled Windows adapter requires FFmpeg with gfxcapture and libx264, Windows PowerShell for the boundary monitor and PowerShell 7 for the text viewer. Set ACE_FFMPEG to the executable path if needed. In the installed folder run

```sh
node runner-cli.js doctor
node runner-cli.js run plan.json trial-01 1234 1912,914,4,114 guide.md
```

Replace the example handle and physical pixel rectangle (width, height, left, top) using the customer's window selector. Verify the whole authorised content fits. Omit the guide argument for an unaided study. Keep trial-01 and trial-01.receipt.json private. A temporary full window JPEG passes through the host folder before cropping. Use a dedicated window with no private browser chrome and protect the directory with OS permissions.

In the trusted computer-use host import `connectHost` from `host-link.js`. Supply tools with `observe()` returning `{hwnd,width,height,jpeg,handle}` (JPEG bytes and a current input handle) and `send(handle,action)` delivering a single click or vertical scroll and waiting for the view to settle. An optional `skyHost(sky,window)` from `sky-host.js` binds a selected window in an existing Sky host. No IDE or provider account is required by ACE.

```js
const link = await connectHost("trial-01/host-A", tools, {
  context: "new-customer-1", isolated: true, startConfirmed: true,
  hwnd: selectedWindow.id, content: measuredContent
});
const first = await link.view();
```

Pass only link.brief and individual numbered JPEGs from frames-A to a fresh operator. Never expose the directory, host connection or review. Call link.view() for a new observation or link.guide(pageNumber) for a requested page. The viewer shows source text, including diagram syntax. Each returns the next frame number. After independently checking a requested read-only action on the latest app frame, call link.input(frameNumber, ["click", x, y], true) or use ["scroll", x, y, signedPixels]. Coordinates are relative to the cropped image. Never approve unknown controls. After a stale screen, obtain a new observation and let the operator decide again. Stop on uncertain delivery.

Use link.finish({outcome, answer, assisted, unexpectedEffect, observation, guideNotes}) with the operator's response, where answer has matches and unknown arrays. Use invalid for unavailable access. The runner builds events and guide usage. Review the original capture independently, then call link.review({cue, check}) with optional details and actions as defined in the report schema. For paired mode restore the start, use host-B and frames-B and create a separate context. The runner writes the verified timeline, HTML and JSON report and a sibling receipt. Retain the receipt separately.

On other platforms import runCustomer from runner.js and pass {plan, directory, guide} (guide bytes when required) and a trusted host. Its prepare(next,sink) returns context, isolated, startConfirmed, preflight(signal), perform(packet,view,signal) and close(). Use the [recording contract](docs/byoa/evidence.md) for each required track. During perform call await view(jpeg, surface, input, epochMs) for each observation, supplying input {kind,at} for executed clicks and scrolls. Return the same response as link.finish. host.review(result,identity) returns the independent review. Close all tracks on error and honour cancellation.

## Recovery and removal

For a sealed study, run `node runner-cli.js replay trial-01 trusted-receipt.json` to verify and regenerate recovered.html without replaying screen actions. After interruption retain partial evidence and reconcile any uncertain input before starting a new study. A partial study is never silently resumed or reported as complete.

If no tools appear, check `node --version` and rerun doctor from the extracted folder. A manually launched stdio process waits for MCP messages. If setup refuses an existing directory, choose a new one. Regenerate paths after moving or upgrading. If reviewer tools appear in a participant session, stop, discard that context and fix the host permissions. Close studies and save reports before restarting. To uninstall, disconnect both host entries and remove the dedicated installation directory after preserving required evidence and receipts.

### Inconclusive answers

When the operator cannot establish an answer from the evidence, use `outcome: "inconclusive"` with `answer: { matches: [], unknown: ["scope"] }`. Record the missing evidence in the observation. The runner records a submission and the report marks it unscored. Keep unavailable access as `invalid`. A claim that nothing happened is a submitted answer with both arrays empty.

### Live status indicators

The default input check requires identical screenshots. For a changing clock or connection badge, the trusted host can approve one non-interactive rectangle for one action. Inspect consecutive observations first. Confirm that the area cannot affect the action, identity, access, scope or safety. Never delegate this choice to the operator.

For example, `await link.input(frameNumber, ["click", x, y], true, [left, top, width, height])` uses cropped application pixels for both the input and the status area. Set ACE_FFMPEG or put FFmpeg on PATH for the runner. The computer-use host needs no decoder or process access. Use the host binding and runner from the same kit. ACE compares the full decoded images outside this box and uses the fresh screenshot handle. Chrome remains protected. The box must be inside the app, at most 320 by 128 pixels and at most 4% of the crop. Keep the input at least 64 pixels away. The host records the rectangle with the delivered event and keeps the original evidence. Reassess the area after every screen change. On denial, obtain a fresh observation. Never retry an uncertain delivery.

### Native date pickers and interrupted observations

After a confirmed input, the binding retries a temporarily unavailable screenshot once. No click or key is repeated. If the picker stays inaccessible, use `link.view()` for a new observation. The next confirmed view includes the original input once. No further input or guide switching is allowed while the observation is missing. Finish inconclusive if the screen remains unavailable. If delivery itself is uncertain, stop immediately and check the recording. Never send a blind Escape or guess a date.

Adapters can signal a temporary screenshot failure with error code `ACE_OBSERVATION_UNAVAILABLE`. For a click, an optional `tools.observePicker()` can return a fresh screenshot and input handle using the same contract as `tools.observe()`. The approved window and dimensions must still match. Use this only where the existing computer-use tool can show the popup inside that window. The supplied Sky adapter retries its normal screen observation and cannot capture a separate native window. Report whether the date range was visibly applied.

## Review a journey and verify a fix

Use the [reporting guide](docs/byoa/reporting.md) to supply reviewer observations, deliver developer.md to your chosen coding tool after redaction and compare two verified recordings with ace_evidence_retest. The customer retains control of changes and test environments.
