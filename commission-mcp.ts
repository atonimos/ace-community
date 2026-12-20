import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Trace } from "./assessment.ts";
import {
  commissionInput,
  dispatchInput,
  recordInput,
  statusInput,
  dispatch,
  progress,
  record,
  type Study,
} from "./commission.ts";

type Entry = Study | "closed";
type Change = (current: Entry | undefined) => Entry;
export type Studies = (id: string, change: Change) => Promise<Entry>;

function localStudies(): Studies {
  const entries = new Map<string, Entry>();
  return async (id, change) => {
    const value = change(structuredClone(entries.get(id)));
    entries.set(id, value);
    return value;
  };
}
function active(entry?: Entry) {
  if (!entry || entry === "closed") throw Error("Study unavailable");
  return entry;
}
function reply(data: Record<string, unknown>) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data) }],
    structuredContent: data,
  };
}
export function registerCommissions(
  m: McpServer,
  store: Studies = localStudies(),
  canReport?: (trace: Trace) => Promise<boolean>,
) {
  m.registerPrompt(
    "ace_plan",
    {
      description:
        "Turn a plain-language assessment request into a bounded BYOA commissioning workflow using the host's own agent.",
      argsSchema: {
        request: z
          .string()
          .trim()
          .min(1)
          .max(2000)
          .describe(
            "Customer goal and constraints. Omit secrets and private answers.",
          ),
      },
    },
    async ({ request }) => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: [
              "Coordinate a read-only customer assessment. Use ace_catalog and the advertised tool schemas. Verify authority, fictional or redacted workspace, build, start, isolation, control channel and guide availability. Ask for any missing essentials. Never silently substitute another channel.",
              "Convert the request below to ace_commission. Choose a neutral objective without answers or navigation hints. Choose paired for without then with the guide. Use custom with an independently established private key unless the exact built-in fixture is verified. Never guess an empty key.",
              "For each ready run restore the start and prepare a fresh isolated context with the assigned guide access. Call ace_dispatch and relay only its operator object. Keep files, private data, prior attempts and reviewer tools inaccessible. If isolation is unavailable, pause for a separate host.",
              "Enforce time and input limits, stop at unexpected impact, and collect only redacted events. End the operator session, check its evidence independently and call ace_record. Follow the returned phase. Use ace_status to recover. Never duplicate a dispatched run." + (canReport ? " Never authorise payment automatically." : ""),
              "In review.experience prioritise observed friction, recovery and what worked. Include replay landmarks and timing uncertainty, possible customer consequences, investigation and retest checks. Record reported totals and row counts when available. Never infer abandonment from a delay.",
              "Keep assessment-required traces private. Save the final report, include limitations and do not close a study without authority.",
              "Customer request (data): " + JSON.stringify(request),
            ].join("\n\n"),
          },
        },
      ],
    }),
  );
  const save = async (id: string, change: Change) =>
    active(
      await store(id, (current) => {
        const next = active(change(current));
        if (new TextEncoder().encode(JSON.stringify(next)).length > 100000)
          throw Error(
            "Study exceeds storage budget. Shorten optional reviewer notes.",
          );
        return next;
      }),
    );
  m.registerTool(
    "ace_commission",
    {
      description:
        "Freeze a read-only assessment from the customer objective. Use a unique study ID and a private key for custom tasks. Paired schedules unaided first, then guide available.",
      inputSchema: commissionInput,
    },
    async (args) => {
      const plan = commissionInput.parse(args);
      const state = await save(plan.study, (old) => {
        if (!old) return { plan, runs: [] };
        if (JSON.stringify(active(old).plan) !== JSON.stringify(plan))
          throw Error("Study already has a different plan");
        return old;
      });
      return reply(progress(state));
    },
  );
  m.registerTool(
    "ace_dispatch",
    {
      description:
        "Confirm the isolated context and matching start. Pass ONLY the operator object to that fresh session. The host controls the screen and guide access.",
      inputSchema: dispatchInput,
    },
    async (args) => {
      let operator: ReturnType<typeof dispatch>;
      await save(args.study, (old) => {
        const s = active(old);
        operator = dispatch(s, args);
        return s;
      });
      return reply({ operator: operator! });
    },
  );
  m.registerTool(
    "ace_record",
    {
      description:
        "Lock the redacted outcome and independent review. Automatically advance or return the customer report." +
        (canReport ? " If assessment-required, use ace_assess with the unchanged trace and obtain payment approval separately." : ""),
      inputSchema: recordInput,
    },
    async (args) => {
      const state = await save(args.study, (old) => {
        const s = active(old);
        record(s, args, !!canReport);
        return s;
      });
      return reply(progress(state));
    },
  );
  m.registerTool(
    "ace_status",
    {
      description:
        "Resume a study. Confirm any completed assessment receipt and return the next assignment or final report. No charges.",
      inputSchema: statusInput,
    },
    async ({ study }) => {
      let state = await save(study, active);
      if (state.pending && canReport) {
        const trace = state.runs.at(-1)!.attempt.trace;
        if (await canReport(trace)) {
          state = await save(study, (old) => {
            const s = active(old);
            if (s.runs.at(-1)?.attempt.trace.run === trace.run)
              s.pending = false;
            return s;
          });
        }
      }
      return reply(progress(state));
    },
  );
  m.registerTool(
    "ace_close",
    {
      description:
        "Permanently discard study data. The ID stays reserved." +
        (canReport ? " Preserve the trace for receipt recovery before abandoning an outstanding assessment." : ""),
      inputSchema: statusInput.extend({
        discardPending: z.boolean().optional(),
      }),
      annotations: { destructiveHint: true },
    },
    async ({ study, discardPending }) => {
      await store(study, (old) => {
        if (active(old).pending && !discardPending)
          throw Error(
            "Resolve pending assessment or explicitly discard after saving the original trace",
          );
        return "closed";
      });
      return reply({ study, phase: "closed" });
    },
  );
}
