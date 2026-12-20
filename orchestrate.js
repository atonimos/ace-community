// Optional coordinator for any connected MCP client. The host owns actual
// isolation, access and input controls. No model or browser SDK here.
import { createReadOnlyController } from "./read-only.js";

async function bounded(run, milliseconds, message) {
  if (!Number.isSafeInteger(milliseconds) || milliseconds < 1 || milliseconds > 2147483647)
    throw Error("Invalid controller timeout");
  const controller = new AbortController();
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = Error(message);
      reject(error);
      controller.abort(error);
    }, milliseconds);
  });
  try {
    return await Promise.race([run(controller.signal), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

export async function runStudy(client, plan, host) {
  const call = async (name, args) => {
    const reply = await client.callTool({ name, arguments: args });
    if (reply.isError) throw Error(name + " failed: " + reply.content[0].text);
    return reply.structuredContent ?? JSON.parse(reply.content[0].text);
  };
  let state = await call("ace_commission", plan);
  if (state.phase === "assessment-required")
    state = await call("ace_status", { study: state.study });
  // Never silently relaunch a dispatched operator or authorise a charge.
  while (state.phase === "ready") {
    const { study, run } = state;
    const session = await host.prepare(structuredClone(state));
    const { context, channel, isolated, startConfirmed, guideAvailable } =
      session;
    const identity = { study, run, context };
    let result;
    let control;
    try {
      const adapter = session.readOnly === undefined ? undefined : { ...session.readOnly };
      if (adapter) {
        if (channel !== "screen" || !adapter.app ||
            typeof adapter.observe !== "function" || typeof adapter.send !== "function" ||
            state.guideAvailable !== guideAvailable ||
            (adapter.guide !== undefined) !== guideAvailable)
          throw Error("Read-only controller does not match the assignment");
      }
      if (session.preflight !== undefined) {
        const ready = await bounded(
          (signal) => session.preflight(signal),
          session.preflightTimeoutMs ?? 30000,
          "Controller preflight timed out before dispatch",
        );
        if (ready !== true) throw Error("Controller preflight failed before dispatch");
      }
      const { operator } = await call("ace_dispatch", {
        ...identity,
        channel,
        isolated,
        startConfirmed,
        guideAvailable,
      });
      // Copy the result before releasing the underlying controller.
      result = structuredClone(await bounded(
        (signal) => {
          if (adapter) {
            control = createReadOnlyController({
              ...adapter,
              maxInputs: operator.maxInputs,
              maxSeconds: operator.maxSeconds,
              signal,
            });
          }
          return session.perform(operator, signal, control);
        },
        operator.maxSeconds * 1000,
        "Operator time limit reached. Reconcile captured evidence before continuing.",
      ));
    } finally {
      control?.close();
      await session.close();
    }
    const review = await host.review(structuredClone(result), { ...identity });
    const record = { ...identity, result, review };
    // A trusted host can journal the redacted request for exact retry after
    // a transport error. This callback never runs in the operator context.
    await host.checkpoint?.(structuredClone(record));
    state = await call("ace_record", record);
  }
  return state;
}
