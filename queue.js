import { mkdir, readFile, writeFile, readdir, rename } from "node:fs/promises";
import { join } from "node:path";
import { runCustomer, capabilities } from "./runner.js";
import { commissionInput } from "./commission.ts";
const put = (dir, name, data = "") =>
  writeFile(join(dir, name), data, { flag: "wx", mode: 0o600 });
export async function deskStatus(dir) {
  const names = await readdir(dir);
  if (!names.includes("plan.json")) throw Error("Incomplete queue entry");
  const receipt = names.includes("archive.receipt.json");
  if (names.includes("delivery"))
    return {
      phase: "complete",
      delivery: join(dir, "delivery"),
      next: "Review both report files before sharing.",
    };
  if (names.includes("stopped"))
    return {
      phase: "stopped",
      next: receipt
        ? "Verify and replay the archive with its receipt."
        : "Preserve partial evidence. Use a new study and fresh contexts.",
    };
  if (names.includes("claimed")) {
    const latest = names
      .filter((n) => /^step-\d-/.test(n))
      .sort()
      .at(-1);
    const [, , phase, attempt] = latest?.split("-") ?? [];
    return {
      phase: phase ?? "starting",
      attempt,
      next:
        "Check host activity. If the host exited, preserve evidence and " +
        (receipt
          ? "replay with the receipt."
          : "commission a new study. Never repeat an input."),
    };
  }
  if (names.includes("ready"))
    return {
      phase: "ready",
      directory: dir,
      next: "Connect the trusted customer host with runQueued or runner-cli.js queued. Confirm matched start for each attempt.",
    };
  return {
    phase: "login",
    next: "Sign in outside ACE, restore the agreed start and confirm with resume and signedIn true.",
  };
}
export async function runQueued(dir, host, guide) {
  const state = await deskStatus(dir);
  if (state.phase === "login") throw Error("Complete login first");
  if (state.phase !== "ready") throw Error("Study already claimed");
  const checks = capabilities(host);
  if (!checks.prepare || !checks.review) throw Error("Trusted host required");
  const plan = JSON.parse(await readFile(join(dir, "plan.json"), "utf8"));
  commissionInput.parse({
    ...plan,
    ...(guide ? { guide: "Pending digest" } : {}),
  });
  if (guide && !guide.length) throw Error("Empty guide");
  await put(dir, "claimed");
  let n = 0,
    attempt = 0;
  const step = (phase) => put(dir, "step-" + ++n + "-" + phase + "-" + attempt);
  try {
    const result = await runCustomer(
      { plan, directory: join(dir, "archive"), guide },
      {
        async prepare(next, sink) {
          attempt++;
          await step("preparing");
          const session = await host.prepare(next, sink);
          return {
            ...session,
            preflight: (signal) => session.preflight(signal),
            close: () => session.close(),
            async perform(...args) {
              await step("running");
              return session.perform(...args);
            },
          };
        },
        async review(...args) {
          await step("reviewing");
          const reviewed = await host.review(...args);
          if (attempt === (plan.mode === "paired" ? 2 : 1))
            await step("verifying");
          return reviewed;
        },
      },
    );
    const stage = join(dir, "pending");
    await mkdir(stage, { mode: 0o700 });
    await put(stage, "report.html", result.report.html);
    await put(stage, "developer.md", result.report.developerMarkdown);
    await put(stage, "report.json", JSON.stringify(result.report, null, 2));
    await rename(stage, join(dir, "delivery"));
    return result;
  } catch (error) {
    await put(dir, "stopped");
    throw error;
  }
}
