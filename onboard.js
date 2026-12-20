// Local scripted onboarding. This client never connects to a customer application.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const entry = fileURLToPath(new URL("./stdio.js", import.meta.url));
const launch = (role) => ({
  command: process.execPath,
  args: [entry, "--" + role],
});
async function probe(role) {
  const client = new Client({ name: "ace-onboarding", version: "1" });
  const call = async (name, args = {}) => {
    const reply = await client.callTool({ name, arguments: args });
    if (reply.isError) throw Error(name + " failed");
    return reply.structuredContent ?? JSON.parse(reply.content[0].text);
  };
  try {
    await client.connect(new StdioClientTransport(launch(role)));
    const names = (await client.listTools()).tools.map((t) => t.name).sort();
    assert.equal((await call("ace_catalog")).billing, "free local");
    if (role === "participant") {
      assert.deepEqual(names, ["ace_brief", "ace_catalog"]);
      await call("ace_brief", { persona: "novice", journey: "export" });
      return;
    }
    for (const tool of [
      "ace_setup",
      "ace_commission",
      "ace_dispatch",
      "ace_record",
      "ace_status",
      "ace_close",
      "ace_report",
      "ace_assess",
    ])
      assert.ok(names.includes(tool), tool);
    assert.ok(
      (await client.listPrompts()).prompts.some((p) => p.name === "ace_plan"),
    );
    const preview = await call("ace_setup", { host: { screen: false } });
    assert.equal(preview.client, "ace-onboarding");
    assert.equal(preview.phase, "unsupported");
    const study = "installation-check";
    let state = await call("ace_commission", {
      study,
      product: "Training",
      environment: "Local",
      build: "control",
      date: new Date().toISOString().slice(0, 10),
      persona: "novice",
      objective: "Which rows would Export include?",
      journey: "export",
      start: "Fictional list",
      channel: "scripted",
      mode: "paired",
      guide: "training-v1",
    });
    for (const guided of [false, true]) {
      assert.equal(state.guideAvailable, guided);
      const id = {
        study,
        run: state.run,
        context: guided ? "control-B" : "control-A",
      };
      const { operator } = await call("ace_dispatch", {
        ...id,
        isolated: true,
        startConfirmed: true,
        channel: "scripted",
        guideAvailable: guided,
      });
      assert.equal("guide" in operator, guided);
      assert.ok(!("expected" in operator));
      state = await call("ace_record", {
        ...id,
        result: {
          channel: "scripted",
          guideUsed: guided,
          outcome: "submitted",
          assisted: false,
          unexpectedEffect: false,
          answer: { matches: ["filtered"], unknown: [] },
          events: [{ kind: "submit", state: "list", atMs: 1000 }],
        },
        review: { cue: "unverified" },
      });
    }
    assert.equal(state.report.totals.correct, 2);
    assert.equal((await call("ace_status", { study })).phase, "complete");
    assert.equal((await call("ace_close", { study })).phase, "closed");
  } finally {
    await client.close();
  }
}
const [action, folder, ...extra] = process.argv.slice(2);
if (
  extra.length ||
  !(
    (action === "doctor" && folder === undefined) ||
    (action === "setup" && folder)
  )
)
  throw Error("Usage: node onboard.js doctor | setup NEW_DIRECTORY");
for (const role of ["participant", "reviewer"]) await probe(role);
console.log(
  "Free local MCP verified. Separate roles and 2 scripted attempts passed. Screen access, isolation and video require host checks.",
);
if (action === "setup") {
  const dir = resolve(folder);
  await mkdir(dir, { mode: 0o700 });
  for (const role of ["participant", "reviewer"])
    await writeFile(
      resolve(dir, role + ".json"),
      JSON.stringify(
        role === "reviewer"
          ? { ...launch(role), env: { ACE_DESK: resolve(dir, "desk") } }
          : launch(role),
        null,
        2,
      ) + "\n",
      { flag: "wx", mode: 0o600 },
    );
  console.log(
    "Launch settings saved in",
    dir,
    "\nKeep reviewer.json outside the participant session. See INSTALL.md.",
  );
}
