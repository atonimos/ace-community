# The Missing Stakeholder

ACE · Agentic Customer Engineering

Steven Monk · Atonimos · 18 December 2026 · Version 0.3 · Community

## What would you export?

An administrator has selected two devices in a filtered list of twelve. The organisation manages ten thousand. The button says **Export**. Which records will leave the system?

A test of the downloaded file could confirm every row and still miss the question facing the person about to press that button. By the time the file arrives, the decision has already been made.

> “Can someone confirm which group it uses?”

That was the first agent’s question in our fictional Orchard Fleet exercise. It stopped without downloading anything. A coding agent revised the label. Given the same task, a second agent identified the scope and count without help.

### Abstract

Agentic Customer Engineering (ACE) gives a fresh agent a customer’s goal, lets it use the visible product and records where it struggles. A reviewer examines what happened, hands a specific problem to a developer and commissions an independent retest. The aim is to find friction while a team still has time to change the product.

We report a complete demonstration with two agent attempts, plus exploratory observations from MobileInsync and Gauntlet Development. All used fictional data. The examples show why a correct answer can conceal a difficult journey and why an incomplete one can be a responsible outcome.

### Decision for a product team

Try ACE on a bounded journey where a mistaken assumption matters. Compare the additional problems it uncovers with the resulting review effort. Use human research to check the risks that matter most.

**Evidence boundary.** No human participants took part in these exercises. Their results cannot establish human frustration, abandonment rates, a general effect of guide access or a causal improvement from the change. The comparative pilot in this paper is a proposal.

## One click, two different outcomes

**Orchard Fleet · Finding CX1 · Recorded demonstration**

Two fresh first-use agents started at the same overview in separate offline Chromium sessions. Both saw the same fictional records at 1120 × 720. They received identical ACE briefs and opening screens, verified by matching file hashes. They used screenshots and a pointer, without a guide, navigation hints or prior findings.

> Which group of devices and how many would the current inventory export include? Explain what on screen supports your answer. Do not export or change anything.

### Before · The tester requested help

The first operator opened the inventory, reported all three counts and stopped. The screen gave it no basis to choose among them. ACE preserved this as an inconclusive attempt. The customer risk was a guess that could expose more records than intended.

### After · The tester identified the scope

The second operator independently identified all twelve filtered devices and quoted the updated button. It noticed a remaining uncertainty. The screen still did not say which filter criteria were active.

**Figure 1 · Original recordings.** The HTML and PDF show matching extracts at 00:28 from each application recording. Both crops preserve the three counts and the entire control. The first reads “Export”. The second reads “Export all 12 filtered devices”.

**Verdict.** The reviewer closed CX1 for this tested state. Both operators used one click. Neither initiated a download. Counting clicks would have missed the difference.

## What passed between the agents

### The customer’s problem

The reviewer separated the observation from the risk. The operator asked for help. A customer might stop, call support or guess. We observed the request for clarification. We did not observe a human making any of those decisions.

### The developer’s brief

The packaged ACE reviewer produced a private Markdown handoff alongside the HTML and structured report. It identified the affected build, run, customer goal and replay window. Its acceptance check asked whether a new user could name the group and count while a different number of rows was selected.

> Keep paging, current selection, filter counts and actual export contents unchanged.

The coding agent read the handoff and the fictional application. It tied the button label, filter summary and footer count to the collection used by the existing export handler. The handler itself remained unchanged. Three regression cases failed before the change and passed afterwards. They covered pages one and three and a variant with eleven filtered devices and three selected.

### The retest

Only the reviewer carried CX1 across builds. The new operator received the original customer task. ACE verified both evidence archives against separate receipts, checked the study conditions and recorded the reviewer’s judgement. Receipt verification establishes file integrity relative to the receipt. The reviewer remains responsible for the judgement.

| Evidence | Original | Revised |
|---|---|---|
| Application revision | aa672a163270e1e1 | 72e600f428be9be5 |
| Run | pine.1 | birch.1 |
| Manifest SHA-256 prefix | e5777f6c98f4 | bc07f7d2b851 |
| Inventory visible in video | 00:25.4–00:39.8 | 00:24.4–00:38.4 |
| Whole ACE attempt | 34.819 s | 33.582 s |
| Scope judgement | Inconclusive | Correct |

The exercise deliberately used an ambiguous fictional control. It demonstrates the workflow. To verify the file itself, commission a separate authorised test of row identifiers, permissions and boundaries.

## Observe the journey in context

A useful review explains what a person could see, what they could safely do next and how much work it took to regain confidence. Identify the moment that deserves attention even when the operator ultimately succeeds.

### Choose a plausible responsibility

**Onboarding.** Ask a first-time administrator to work out what their fictional team needs before its first task. Where does the product explain missing permissions or show that setup is complete?

**Offboarding.** Ask a returning administrator to establish who would lose access and what happens to their work. Stop before committing a change. A clear preview is evidence about comprehension. Actual revocation requires a separate check.

### Make time interpretable

| Measure | Evidence to capture |
|---|---|
| First feedback | Confirmed input to the first relevant visual acknowledgement. |
| Usable result | Same input to the point where the intended next step is possible. |
| Visible wait | Busy indicator to result or error, even without a reliable input time. |
| Recovery | Wrong turn or failure to regained progress, including repeated work. |
| Whole attempt | Agreed start and stop, with host activity and reading time identified. |

In Orchard Fleet the next recorded view followed each click by 333 ms and 343 ms respectively. The adapter deliberately waited 300 ms before capturing. Those intervals include the host. Application response onset was unknown. The whole attempt included model deliberation and handoff time. The two runs provide no basis for claiming a speed improvement.

### Judge what a delay means

Ten seconds of silence could leave someone wondering whether to click again. During the same interval, a clear status and a safe way out could reassure them. This is an illustration. ACE sets no speed target. Report the landmarks, duration, clock, uncertainty and plausible consequence. Mark gaps as unknown.

Separate asking for help, voluntarily stopping, reaching a host limit, losing screen access and obeying a safety boundary. A pause alone cannot establish abandonment.

## Two field observations

These Development exercises used fictional records. They preceded the Orchard Fleet retest. Their evidence consists of recorded journeys and reviewer notes. Neither product received a fix as part of this work.

### MobileInsync · A correct answer after a wrong turn

We reviewed four Policy Compare recordings. Three operators completed the comparison. One guided setup lacked a second authenticated lab after a reset and was excluded from the comparison. The operator correctly stopped.

In a guided Codex attempt the operator chose a scales icon expecting comparison and reached Governance. About 46 seconds elapsed before it selected Policy Compare. That interval included thinking and relay time. Investigate whether the collapsed navigation distinguishes the two destinations clearly.

In a separate guided Claude Desktop session, the first comparison withheld its result after an activity logging error. The message advised reloading. An in-place retry succeeded. The recording showed about 3.6 seconds of comparison progress on retry. The uncertainty over safe recovery deserves review alongside the wait. Preserve the safeguard against disclosing an unrecorded result.

All three completing operators identified the differing pairs correctly. The Claude summary claimed ten setting differences while its rows added up to nine. That discrepancy belonged to the operator’s answer. Check the narrative against the detail before blaming the interface.

### Gauntlet · When the journal cannot prove the answer

Two fresh operators tried to establish what had occurred on 15 December UTC. In the unaided run a failed journal refresh left November summaries visible. The guided operator consulted pages 2, 18 and 15, encountered a record inspection error and could not identify the fictional agent. The recorder showed stored incidents opening after the final click, but the operator lost its view.

Both attempts remained inconclusive. The day’s activity was unknown. The missing observation also warrants a separate investigation of the controller. A reviewer who sees a later frame must preserve what the tester actually knew.

**Guide judgement.** The MobileInsync guide lacked a dedicated comparison walkthrough and advice on this error. Gauntlet’s available pages did not overcome missing evidence. Different hosts, limited samples and access problems prevent a claim about guide effectiveness.

## Bring your own agent

The Model Context Protocol (MCP) lets a compatible coding tool, desktop client or standalone host commission ACE. The customer chooses the operator and computer-use tools. A working MCP connection establishes neither screen control nor agent isolation. Check both on the actual host.

### 1 · Commission

State the customer’s job, role, environment, authorised actions and natural stopping point. Record the build, data, permissions, starting screen, viewport and guide edition. Define the correct answer, acceptable uncertainty and forbidden effects privately. Verify the fixture independently. Keep credentials outside the recording.

### 2 · Dispatch

Start a new context with only the customer brief. Keep source code, expected answers, past attempts, evidence stores and reviewer tools inaccessible. Record the actual input channel and permitted surfaces. Label accessibility, scripted and screen-only sessions separately. Stop on unexpected effects or loss of control.

### 3 · Evaluate the guide

Run unaided first. Restore equivalent conditions and give another fresh operator the same task with the approved guide. Record what was available, which passages were used and what the reader still needed. If a reviewer later directs someone to a disputed paragraph, report that as a separate accuracy exercise. It cannot establish discoverability.

### 4 · Review and hand off

Close the operator session. Check correctness, visible scope, side effects and recovery separately. Record replay landmarks and possible consequences. The reviewer supplies qualitative observations. ACE also calculates intervals between adjacent recorded inputs and views. Check redaction before sharing a finding with the customer’s coding agent.

### 5 · Repeat independently

After an authorised change, retain the finding ID and restore the original conditions with a fresh tester. Check the intended benefit and what must remain unchanged. Repeat the original failure condition where safe. If a transient error never recurs, recovery remains open. Record improvements, regressions and inconclusive results with reasons.

A reviewer can recommend a hold. The accountable release owner decides. A customer assessment confers no permission to edit software, deploy a build or publish recordings.

## How to challenge the method

**Proposed pilot · No human results yet**

The useful question is how many consequential issues ACE adds beyond existing review and how much investigation each additional confirmed problem costs. A team should be willing to abandon an expensive check that repeatedly flags harmless behaviour.

### Specify the correct answer first

Freeze a fictional clock at noon UTC on 16 December 2026. Prepare two versions of each task. These are proposed controlled fixtures, separate from the earlier field observations.

**MobileInsync.** Identify managed iPhones last seen more than thirty days ago. Include M1 beyond the boundary, M2 exactly on it, M3 one minute inside the thirty-day window and M4 with an unknown date. Expect M1 alone with M4 reported separately. Keep the identifiers and clock rules in the reviewer’s evidence.

**Gauntlet.** Identify restricted actions completed on the preceding UTC day. Include a blocked attempt G1, a permitted routine action G2, a restricted completion G3 at 23:59 and another G4 at midnight on 16 December. Only G3 qualifies. Require an event reference and evidence of completion.

### Compare equivalent work

Seal existing QA and human acceptance findings before the ACE reviewer sees them. Hold task, access, data, permitted assistance and action budget constant. Log provider, model, tools, prompts and actual effort. Choose the comparison before viewing outcomes.

| Proposed sample | Sessions |
|---|---|
| Five fresh agent attempts × two tasks × two builds | 20 |
| Alternative with both guide conditions for every combination | 40 total |
| Three practitioners per task and build, one version each | 12 |

Recruit people with relevant experience, obtain consent, offer accommodations and record moderator assistance. Ask about confidence afterwards. Small samples can uncover problems. They cannot estimate population rates.

### Decide what would change your mind

Have reviewers match issues without seeing their source. Report distinct reproduced findings, duplicates, false alarms, exclusions, unresolved attempts and total review minutes. Report overlap as undefined if people find no issues. Set a review budget in advance. If ACE adds value, repeat on unfamiliar tasks and test for accessibility regressions before expanding its role.

## Evidence and further reading

ACE complements development and acceptance workflows such as BMad and GSD [1, 2]. Moderated usability research [3] gives people a voice in explaining what happened. Agent research [4, 5, 7] and commercial tools [6] provide useful comparisons. This selective reading gives context. It establishes neither novelty nor effectiveness.

### Primary records for this edition

**Orchard Fleet.** ACE BYOA 0.1.0 preview, package digest beginning 8b82bbb350b6. Figure 1 uses the original application tracks. The two private receipts, operator results, developer brief and verified comparison support CX1. No footage was generated to illustrate the outcome.

**Development exercises.** The MobileInsync review covers mi-claude-01, mi-guided-02 and mi-claude-native-01. The first study contained two Codex attempts. The native session used Claude Desktop. The Gauntlet evidence comes from paired study 09, recorded in the delivery record on 18 December. These are exploratory reports with different operating conditions.

Restrict originals and agree retention before capture. Obtain separate approval for publication. Record edits, omissions, coaching and any differences between the operator’s view and the recording.

### References carried forward from version 0.2


[1] [BMad Code · The Method](https://bmadcode.com/method) — Human expertise, build review and sign-off.

[2] [GSD · verify-work command](https://github.com/gsd-build/get-shit-done/blob/main/commands/gsd/verify-work.md) — Conversational acceptance testing and gap tracking.

[3] [GOV.UK · Using moderated usability testing](https://www.gov.uk/service-manual/user-research/using-moderated-usability-testing) — Task wording, participants and observation.

[4] [Lu et al. · UXAgent (2025)](https://arxiv.org/abs/2504.09407) — Simulating web usability studies to refine study design. Preprint.

[5] [Ye et al. · AI Agents for Web Testing (2025)](https://arxiv.org/abs/2509.05197) — WebProber and automation-related false alarms. Preprint, section 4.2.

[6] [Synthetic Users · Documentation](https://docs.syntheticusers.io/) — Vendor description of persona-driven staging tests.

[7] [Tan et al. · Avenir UX](https://onflow-ai.github.io/Avenir-UX/) — Project description of comparisons with human usability patterns.

[8] [OpenAI · Computer use](https://developers.openai.com/api/docs/guides/tools-computer-use) — One possible way to connect a model to a test browser.

[9] [OpenAI · Meet Skydive](https://openai.com/index/meet-skydive/) — Interactive desktop demonstration option. Record the actual tool used.

References [8, 9] illustrate possible control channels. No fresh external source check was conducted for this revision.

**Suggested citation.** Monk, S. (2026). The Missing Stakeholder. Agentic Customer Engineering. Atonimos, version 0.3. Community edition. Written with AI assistance.
