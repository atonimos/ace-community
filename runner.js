// Trusted host entry point. Never expose the plan, review or filesystem to an operator.
import { createHash } from "node:crypto";
import { writeFile, access } from "node:fs/promises";
import { resolve, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { withReviewer } from "./archive-client.js";
import { runRecordedStudy } from "./archive-host.js";
import { commissionInput } from "./commission.ts";

export function capabilities(host) {
  return {
    prepare: typeof host?.prepare === "function",
    review: typeof host?.review === "function",
    mcp: "stdio",
    channel: "screen",
  };
}
const save = (path, value) =>
  writeFile(
    path,
    typeof value === "string" ? value : JSON.stringify(value, null, 2),
    { flag: "wx", mode: 0o600 },
  );
export function replayCustomer(directory, receipt) {
  return withReviewer(resolve(directory), (call) => call("replay", receipt));
}
export async function runCustomer({ plan, guide, directory }, host) {
  const { prepare, review } = capabilities(host);
  if (!prepare || !review)
    throw Error("A trusted host and independent review are required");
  const root = resolve(directory),
    pin = root + ".receipt.json";
  await access(pin).then(
    () => {
      throw Error("EEXIST: retain the original receipt");
    },
    (e) => {
      if (e.code !== "ENOENT") throw e;
    },
  );
  if (guide) {
    const digest = createHash("sha256").update(guide).digest("hex");
    plan = { ...plan, guide: plan.guide ?? "SHA256 " + digest };
  }
  plan = commissionInput.parse(plan);
  const seen = new Set();
  return withReviewer(root, async (call, client) => {
    const catalog = await client.callTool({
      name: "ace_catalog",
      arguments: {},
    });
    if (
      catalog.isError ||
      (catalog.structuredContent ?? JSON.parse(catalog.content[0].text))
        .billing !== "free local"
    )
      throw Error("Local reviewer required");
    const { state, receipt } = await runRecordedStudy(
      client,
      plan,
      {
        async prepare(next, sink) {
          let guideConfirmed = false;
          const session = await host.prepare(next, {
            ...sink,
            videoReady(surface, at) {
              sink.videoReady(surface, at);
              if (surface === "guide") guideConfirmed = true;
            },
          });
          return {
            context: session.context,
            channel: "screen",
            isolated: session.isolated,
            startConfirmed: session.startConfirmed,
            guideAvailable: next.guideAvailable,
            async preflight(signal) {
              if (
                !session.isolated ||
                !session.startConfirmed ||
                !session.context ||
                seen.has(session.context)
              )
                throw Error(
                  "Fresh isolated context and matched start required",
                );
              seen.add(session.context);
              if ((await session.preflight(signal)) !== true) return false;
              if (next.guideAvailable && !guideConfirmed)
                throw Error("Missing guide recording");
              return true;
            },
            preflightTimeoutMs: session.preflightTimeoutMs,
            async perform(packet, signal) {
              const events = [],
                start = Date.now();
              let used = false,
                n = 0,
                inputs = 0,
                active = true;
              const event = (kind, state, at) =>
                events.push({ kind, state, atMs: Math.max(0, at - start) });
              try {
                const { interruption, ...result } = await session.perform(
                  packet,
                  async (jpeg, surface = "app", input, at = Date.now()) => {
                    if (
                      !active ||
                      signal.aborted ||
                      events.length > 237 ||
                      at < start
                    )
                      throw Error("Observation unavailable");
                    if (input) {
                      if (
                        !["click", "scroll"].includes(input.kind) ||
                        ++inputs > packet.maxInputs ||
                        input.at < start ||
                        input.at > at
                      )
                        throw Error("Invalid input or budget exceeded");
                      event(input.kind, "to-" + n, input.at);
                    }
                    await sink.frame(jpeg, surface, at);
                    if (surface === "guide") used = true;
                    event("view", surface + "-" + n++, at);
                  },
                  signal,
                );
                if (!n || signal.aborted) throw Error("No valid observation");
                if (interruption) {
                  const { kind, delivery, start: at } = interruption;
                  if (result.outcome === "submitted" || !["click","scroll"].includes(kind) ||
                      !["confirmed","uncertain"].includes(delivery) || ++inputs > packet.maxInputs)
                    throw Error("Invalid interruption");
                  if (delivery === "confirmed") {
                    if (!Number.isSafeInteger(at) || at < start || at > Date.now())
                      throw Error("Invalid interrupted input time");
                    event(kind, "unobserved-" + n, at);
                  }
                  event("error", delivery === "confirmed" ? "observation-lost" : "delivery-uncertain", Date.now());
                }
                event(
                  ["submitted", "inconclusive"].includes(result.outcome) ? "submit" : "error",
                  "end",
                  Date.now(),
                );
                return {
                  ...result,
                  events,
                  guideUsed: used,
                  channel: "screen",
                };
              } finally {
                active = false;
              }
            },
            close: () => session.close(),
          };
        },
        async review(result, identity) {
          const review = await host.review(result, identity);
          return { ...review, evidence: identity.run };
        },
      },
      root,
      guide,
    );
    await save(pin, receipt);
    const verified = await call("verify", receipt);
    const { report, timeline } = await call("replay", receipt);
    if (
      !isDeepStrictEqual(report, state.report) ||
      verified.withoutOffset.some(Boolean)
    )
      throw Error("Report or media verification failed");
    await save(join(root, "verified.json"), verified);
    await save(join(root, "timeline.json"), timeline);
    await save(join(root, "report.html"), report.html);
    await save(join(root, "developer.md"), report.developerMarkdown);
    await save(join(root, "report.json"), report);
    return { report, receipt, verified };
  });
}
