import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  assess,
  input,
  journey,
  persona,
  journeys,
  personas,
  type Trace,
} from "./assessment.ts";
import { generateReport, reportInput } from "./report.ts";
import { registerCommissions, type Studies } from "./commission-mcp.ts";

export function result(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data) }] };
}
export const analyse = async (args: Trace) => result(assess(input.parse(args)));

export function createServer(
  operator = false,
  options?: {
    studies?: Studies;
    canReport: (trace: Trace) => Promise<boolean>;
    billing: string;
    description: string;
    evaluate: (args: Trace, extra: unknown) => Promise<import("@modelcontextprotocol/sdk/types.js").CallToolResult>;
  },
) {
  const m = new McpServer({ name: "atonimos-ace", version: "0.1.0" });
  m.registerTool(
    "ace_catalog",
    {
      description: "List personas, journeys and billing mode for free.",
      inputSchema: {},
    },
    async () =>
      result({
        personas,
        journeys,
        billing: options?.billing ?? "free local",
      }),
  );
  m.registerTool(
    "ace_brief",
    {
      description:
        "Get a fresh operator brief. Do not pass reviewer keys to the operator.",
      inputSchema: { persona, journey },
    },
    async (a) =>
      result({
        role: personas[a.persona],
        goal: journeys[a.journey],
        limit:
          "Use only approved test data. Stop on unexpected impact. Report uncertainty.",
      }),
  );
  if (operator) return m;
  if (!options || options.studies) registerCommissions(m, options?.studies, options?.canReport);
  m.registerTool(
    "ace_report",
    {
      description:
        "Build a customer report from 1–20 unique redacted traces and optional reviewer observations. Returns Markdown and structured data. " +
        (options
          ? "Use the original traces of completed assessments for this tenant. No additional charge."
          : "Local review is free."),
      inputSchema: reportInput,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      const request = reportInput.parse(args);
      if (options) {
        for (const { trace } of request.attempts) {
          if (!(await options.canReport(trace)))
            return {
              isError: true,
              content: [
                {
                  type: "text",
                  text: "Every trace requires a completed assessment for this tenant and quote.",
                },
              ],
            };
        }
      }
      const report = generateReport(request);
      return {
        content: [{ type: "text", text: report.markdown }],
        structuredContent: report,
      };
    },
  );
  m.registerTool(
    "ace_assess",
    {
      description: options?.description ?? "Evaluate one redacted trace locally for free.",
      inputSchema: input,
    },
    options?.evaluate ?? analyse,
  );
  return m;
}
