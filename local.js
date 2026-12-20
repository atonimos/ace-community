import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./core.ts";

export async function connectLocal(fixtures = {}) {
  const flags = process.argv.slice(2);
  const role = flags[0] ?? "--reviewer";
  if (flags.length > 1 ||
      !["--reviewer", "--participant", "--operator", ...Object.keys(fixtures)].includes(role))
    throw Error("Unknown or conflicting ACE role");
  const participant = role === "--operator" || role === "--participant";
  const m = createServer(participant);
  if (role === "--reviewer") {
    const { registerDesk } = await import("./desk.js");
    registerDesk(m, process.env.ACE_DESK);
    if (process.env.ACE_EVIDENCE_DIR) {
      const { registerEvidence } = await import("./archive-mcp.js");
      registerEvidence(m, process.env.ACE_EVIDENCE_DIR, process.env.ACE_BASELINE_DIR);
    }
  }
  if (Object.hasOwn(fixtures, role)) await fixtures[role](m);
  await m.connect(new StdioServerTransport());
}
