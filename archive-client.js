import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";

export async function withReviewer(directory, action, args = [], baseline) {
  const client = new Client({ name: "ace-local-review", version: "1" });
  try {
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [fileURLToPath(new URL("./stdio.js", import.meta.url)), ...args],
        env: { ACE_EVIDENCE_DIR: directory, ...(baseline ? { ACE_BASELINE_DIR: baseline } : {}) },
      }),
    );
    const call = async (name, input = {}) => {
      const response = await client.callTool(
        { name: "ace_evidence_" + name, arguments: input },
        undefined,
        { timeout: 300000 },
      );
      if (response.isError) throw Error(response.content[0].text);
      return response.structuredContent;
    };
    return await action(call, client);
  } finally {
    await client.close();
  }
}
