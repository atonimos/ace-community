# Commission a local journey

Use a trusted local reviewer. The MCP host supplies the customer agent and its screen tools. Discover the tool schemas and use the ace_plan prompt with a customer request or call the tools directly.

1. Preview **ace_setup** to identify missing host capabilities. Verify isolation, capture boundaries, permissions and the fictional starting state first. The customer handles login.
2. **ace_commission** freezes the reviewer plan. Give each study a unique ID, build and date. Use a custom journey with a private expected set for a new product. Set mode to unaided, guided or paired. A paired run uses an unaided operator first.
3. Restore the starting state and use **ace_dispatch** with a new context ID. Send only the returned operator packet to a fresh participant. Do not disclose the evaluation key, archive, developer notes or earlier runs. Keep the guide out of the unaided attempt.
4. Close the session. Independently review the screen evidence and submit **ace_record**. Include experience moments with stable identifiers. Record a genuinely unresolved question as inconclusive with a final submit event, empty matches and a nonempty unknown set. Stop for unexpected effects.
5. Follow **ace_status** through the same reviewer connection. Save the verified report before using **ace_close** to discard the in-memory study. Closing does not remove private files.

[The host loop](../../orchestrate.js) coordinates dispatch. [The runner](../../runner.js) binds it to evidence capture and replay. Refer to the [host contract](../../INSTALL.md), [evidence guide](evidence.md) and [reporting guide](reporting.md). Host budget limits are operational safeguards. Report observed waits with uncertainty and avoid inferring human sentiment from a delay.
