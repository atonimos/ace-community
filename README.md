# ACE Community

Agentic Customer Engineering helps developers discover where a new customer might hesitate, get stuck or give up. Give a fresh agent a real task. Review its journey, pass a specific finding to your coding agent, then repeat the task independently after a fix.

[Read The Missing Stakeholder v0.3 (PDF)](whitepaper/whitepaper.pdf) · [Text edition](whitepaper/whitepaper.md) · [Atonimos](https://atonimos.com/open-source)

ACE Community is a local Model Context Protocol (MCP) server. Bring a client that supports local stdio servers. For a screen assessment, your host must also provide a fresh, isolated agent and computer control. Your provider may charge for those capabilities.

## Install

Use Node.js 24 and Git. In a new private location run

```sh
git clone https://github.com/atonimos/ace-community.git
cd ace-community
npm ci --ignore-scripts
npm run setup -- profiles
```

Setup runs two scripted attempts and writes **reviewer.json** and **participant.json** inside a new profiles directory. Use the reviewer file's command, arguments and environment in your MCP client's local standard input/output server settings. The paths are absolute. Restart the connection after changing settings. Run `npm run doctor` to recheck without creating a directory.

Keep reviewer access, the repository, answers and all reports outside the participant's context. Give a separate participant only the dispatch brief and authorised screen, with the participant profile if needed. ACE uses your host's own agent, isolation and computer control. A text-only client can still commission and review. Setup does not prove screen access.

## Ask your reviewer

> Use ACE to test first-time onboarding in my fictional test workspace. Give a fresh agent the customer goal and screen access only, without a guide or navigation hints. Stop before making changes. Show where the agent hesitates, what it sees while waiting and why it might give up. Prepare a developer brief and a fresh retest. Ask me for missing setup details first.

Agree an observable goal, private expected identifiers and stop point before dispatch. Leave sign-in to the customer. Open [the installation guide](INSTALL.md) for host controls and recording.

## Try the fictional exercise

Open [the original application](examples/before.html) locally in a dedicated browser. Ask a fresh operator which group and how many devices would be exported without downloading anything. Record uncertainty. Give a new operator the identical task on [the revised application](examples/after.html). Use the same viewport and starting conditions. Keep both versions and this guide away from the operators.

For a recorded retest use [commissioning](docs/byoa/commissioning.md), [evidence](docs/byoa/evidence.md) and [developer handoff](docs/byoa/reporting.md). Record the same finding ID in both independent reviews. The reviewer checks the count as well as the group. A scripted check is available via `npm test` and an optional independent client via `python3 docs/byoa/check_commission.py`.

## Handling evidence

Use fictional or authorised redacted data. Store profiles and recordings outside version control. Inspect developer.md before sharing. Keep the operator away from source, evaluator answers and prior results. Findings about possible human frustration need follow-up with real users.

## Support and rights

Use [GitHub issues](https://github.com/atonimos/ace-community/issues) for reproducible problems with fictional data. Follow the [security policy](SECURITY.md) for private reports. Read [contributing](CONTRIBUTING.md), [governance](GOVERNANCE.md) and the [code of conduct](CODE_OF_CONDUCT.md) before participating.

The code is licensed under [Apache-2.0](LICENSE). [NOTICE](NOTICE) identifies the separate whitepaper and branding. The included SHA256SUMS covers the exported files except itself. Run `sha256sum -c SHA256SUMS` in a fresh Linux checkout to check file integrity.
