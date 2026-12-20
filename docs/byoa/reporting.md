# Automatic customer reports

Use the reviewer connection. The customer’s agent host can be an IDE, terminal or standalone MCP client. The operator never needs the report, reviewer key or evidence store. [Commissioned studies](commissioning.md) return the report automatically. Use the standalone tool below for previously collected traces.

## First report

1. Discover `ace_report` with `tools/list`. Use the local reviewer launched by `node /path/to/ace/stdio.js`. Operator mode omits this tool.
2. Send the [fictional example](example-report.json) as the arguments of `tools/call` with name `ace_report`. Local review is free. The example yields a correct answer and an investigation because the visible scope was absent.
3. Read `content[0].text` for Markdown. Clients supporting structured results can read `structuredContent` with version, context, decision, totals, runs and markdown. Set `printable` to true to include `structuredContent.html`, a self-contained document with no remote resources. Handle an MCP error before saving anything.
4. Check the evidence, particularly assistance, unresolved effects and stopping conditions. The report is a private draft. A named reviewer owns the decision and any release.

For example, a reviewer can tell a capable host:

> Generate an ACE customer report from these approved redacted traces. Include all blocked and excluded attempts. Distinguish guided and unguided sessions, list missing evidence and show me the print edition for review.

The host supplies structured arguments and handles the files. ACE does not inspect the desktop, discover local files or infer events from prose.

## Request contract

Use the schema returned by tool discovery. All text fields are single-line. Keep each label within 100 characters and each note within 600. Pass only approved, redacted data. Validation cannot identify every secret.

| Field | Meaning |
|---|---|
| product, environment, date, objective | Required labels, ISO calendar date and customer question |
| attempts | One to twenty attempts with unique run IDs in presentation order |
| conditions, limitations, custody | Optional method, missing checks, evidence location and access or retention owner |
| printable | Optional HTML in addition to Markdown and structured results |

Each attempt needs a `trace` matching the original `ace_assess` arguments, including the reviewer key for custom journeys. Keep that request private. Do not substitute an assessment reply, payment metadata, raw screenshots or a claimed score. The report omits the expected key. Reported answers, input state aliases and notes remain visible.

| Optional attempt fields | Use |
|---|---|
| task, start, channel | Name, initial state and screen, accessible, scripted, human or other |
| observation, check | Operator account and separate reviewer check, including audit coverage |
| guide, guideNotes | none, available, used or directed. Record edition, passages and discrepancies. Extra coaching belongs in the trace. |
| excluded | True only for invalid setup records that should be listed separately |
| details | Up to 50 reviewer rows with reference, observation and implication |
| actions | Up to six reviewer proposals with finding, owner, recommendation and retest |

## From a customer journey to a fix

Ask the fresh operator for the customer outcome, confusing moments, useful feedback and reasons to stop. End that session before review. Add the following optional `experience` object inside `ace_record.review`, the host's review return value or an individual `ace_report` attempt. This fictional example uses original video offsets in milliseconds.

```json
{
  "stoppedBecause": "Completed after a retry",
  "preserve": "Keep the selected account visible",
  "totals": {"reported": 10, "rows": [2,1,1,2,1,1,0,1]},
  "moments": [{
    "id": "CX1", "kind": "recovery",
    "observed": "A retry restored the summary",
    "impact": "An evaluator might stop after the first error",
    "source": "video", "from": "Progress appeared", "to": "Summary visible",
    "startMs": 59917, "endMs": 63542,
    "uncertainty": "Approximate video landmarks. Input time unknown.",
    "investigate": "Check why the first request failed",
    "acceptance": "Show a safe next action and retain the selected account"
  }]
}
```

Use stable IDs once per run and order moments by customer impact. Record discovery, feedback, result, wait, error, recovery, help, stop or success. Keep actual abandonment in the trace outcome. Separate a controlled interruption from a voluntary stop. Supply guide passages and remaining questions in guideNotes. Omit totals unless the summary and complete row counts are available. Identifier correctness and arithmetic consistency are separate checks.

Choose video, host, confirmed-input or operator as the source. Define the landmarks in the same clock. Omit missing offsets and give uncertainty. Separate the first visible acknowledgement from usable completion. Trace observations automatically measure adjacent input and view events. Delays can include host overhead. No speed threshold applies. ACE does not infer emotions or inspect video frames automatically.

The verified runner delivers `developer.md` alongside the reports. Other clients can read `developerMarkdown` and `briefs` from the report. Redact observations, starting conditions and evidence references before handing the relevant finding to your coding agent. Independently approve the fix. Obtain its revision, checks and reset instructions.

## Verify a change

1. Repeat the original commission with a new study, date, changed build and fresh context aliases. Preserve the objective, conditions, role, guide digest, mode, private key and limits. Only pass the new dispatch operator packet to the tester. Never supply the brief, route or previous findings.
2. After the session, record the same finding ID in the same attempt slot. Use success only when the relevant condition was exercised successfully. Preserve both archives and receipts. If the symptom did not recur and recovery could not be tested, record that uncertainty.
3. Start a separate local reviewer with `ACE_BASELINE_DIR` pointing to the original archive and `ACE_EVIDENCE_DIR` to the new archive. Call `ace_evidence_retest` with before and after receipt objects, finding ID in `finding`, one-based `slot`, and the following reviewer evidence.
4. Supply `change`, `checks` and `reason` as redacted text. Confirm `exercised`, `conditionsMatched` and `regressionsChecked` separately as booleans. Use resolved, improved, unchanged, worse or inconclusive for `judgement`. Save the returned structured record, Markdown or HTML privately.

The tool verifies archive integrity and checks commissioning metadata. Human or trusted reviewer confirmation is still required for the actual environment, fix, exercised condition and regression checks. A shorter wait alone proves no fix. The tool performs no product actions. Older archives without matching reviewed moments need new baseline evidence.

## Interpreting results

ACE recomputes each assessment with the current evaluator. It derives the answer comparison, assistance, scope, reported effects, flags and next checks. Reviewer annotations are supplied context. They never change scores. Update annotations without changing recorded events. A future evaluator revision could yield a different report, so preserve the original result.

An unexpected effect takes priority and produces stop. An entirely invalid set produces rerun. Unresolved active assessments produce investigate. Otherwise confirm the evidence. No decision grants release approval.

The attempted count excludes explicit setup exclusions. Invalid attempts without an exclusion remain in the attempted and unscored totals. Assisted counts overlap these totals. The tool does not infer guide effectiveness from combined counts. Input counts exclude final answer submissions. Zero final elapsed times mean unavailable. Other times are reported as supplied and can include setup.

## Inconclusive evidence

Use the inconclusive outcome with a final submit event, no matches and at least one unresolved identifier. This attempt remains in the report and calls for investigation. Earlier audit submissions with unverified scope, no matches and only the unknown identifier `scope` receive the same treatment. The original trace stays intact. Other submitted answers still use exact set comparison, including expected unknowns, partial claims and claims of an empty result. Preserve earlier reports alongside any reassessment.
