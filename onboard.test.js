import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("portable setup works from unrelated cwd and keeps roles separate", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "ace setup "));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (...args) =>
    execFileSync(process.execPath, [resolve("onboard.js"), ...args], {
      cwd,
      encoding: "utf8",
      stdio: "pipe",
    });
  assert.match(run("setup", "my profiles"), /2 scripted/);
  for (const role of ["reviewer", "participant"]) {
    const config = JSON.parse(
      readFileSync(join(cwd, "my profiles", role + ".json")),
    );
    assert.deepEqual(config, {
      ...(role === "reviewer"
        ? { env: { ACE_DESK: join(cwd, "my profiles", "desk") } }
        : {}),
      command: process.execPath,
      args: [resolve("stdio.js"), "--" + role],
    });
  }
  assert.throws(() => run("setup", "my profiles"), /exist/i);
  assert.throws(() => run("setup"), /usage/i);
  assert.throws(
    () =>
      execFileSync(process.execPath, [resolve("stdio.js"), "--operatr"], {
        stdio: "pipe",
        timeout: 5000,
      }),
    /unknown/i,
  );
});

test("local stdio runs with hosted modules denied", () => {
  const deny = 'import {registerHooks} from "node:module";registerHooks({resolve(s,c,next){if(/@x402|ledger[.]ts|server[.]ts$/.test(s))throw Error("hosted dependency "+s);return next(s,c)}})';
  const env = {...process.env, NODE_OPTIONS:"--import=data:text/javascript,"+encodeURIComponent(deny)};
  // stdio transports filter NODE_OPTIONS, so test the entry point directly.
  execFileSync(process.execPath, ["stdio.js","--reviewer"], {env,input:"",stdio:"pipe"});
});
