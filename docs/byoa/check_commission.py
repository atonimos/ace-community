"""Standalone MCP stdio smoke test. Scripted fictional controls, no live UI."""
import itertools
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[2]


def main():
    ids = itertools.count(1)
    with subprocess.Popen(
        ["node", "stdio.js"], cwd=ROOT, text=True, encoding="utf-8",
        stdin=subprocess.PIPE, stdout=subprocess.PIPE,
    ) as process:
        def send(method, params, *, notify=False):
            request = {"jsonrpc": "2.0", "method": method, "params": params}
            if not notify:
                request["id"] = next(ids)
            process.stdin.write(json.dumps(request) + "\n")
            process.stdin.flush()
            if notify:
                return
            response = json.loads(process.stdout.readline())
            if response.get("id") != request["id"] or "error" in response:
                raise RuntimeError(response)
            return response["result"]

        def call(tool, **values):
            reply = send("tools/call", {"name": tool, "arguments": values})
            if reply.get("isError"):
                raise RuntimeError(reply["content"][0]["text"])
            # Deliberately use only the text channel.
            return json.loads(reply["content"][0]["text"])

        send("initialize", {
            "protocolVersion": "2025-06-18", "capabilities": {"experimental": {"ace.screen.v1": {"screen": False, "review": True}}},
            "clientInfo": {"name": "ace-stdio-control", "version": "1"},
        })
        send("notifications/initialized", {}, notify=True)
        names = {t["name"] for t in send("tools/list", {})["tools"]}
        assert {"ace_commission", "ace_dispatch", "ace_record", "ace_status", "ace_close"} <= names
        draft = call("ace_setup", host={"screen": True})
        assert draft["client"] == "ace-stdio-control"
        assert draft["phase"] == "unsupported" and draft["unsupported"] == ["screen"]
        assert "review" not in draft["unconfirmed"] and "isolated" in draft["unconfirmed"]
        study = "portable-demo"
        state = call(
            "ace_commission", study=study, product="Training", build="A",
            environment="Offline", date="2026-12-17", persona="novice",
            objective="Which rows would Export include?", journey="export",
            start="Fictional list", channel="scripted", mode="paired", guide="training-v1",
        )
        for index, guided in enumerate([False, True], start=1):
            assert state["phase"] == "ready" and state["guideAvailable"] == guided
            identity = dict(study=study, run=state["run"], context=f"control-{index}")
            packet = call(
                "ace_dispatch", **identity, isolated=True, startConfirmed=True,
                channel="scripted", guideAvailable=guided,
            )["operator"]
            assert ("guide" in packet) == guided
            assert not {"runs", "expected", "start", "review"} & packet.keys()
            state = call("ace_record", **identity, result={
                "channel": "scripted", "guideUsed": guided,
                "outcome": "submitted", "assisted": False, "unexpectedEffect": False,
                "answer": {"matches": ["filtered"], "unknown": []},
                "events": [{"kind": "submit", "state": "list", "atMs": 1000}],
            }, review={"cue": "unverified", "experience": {
                "stoppedBecause": "Finished", "preserve": "Read only",
                "moments": [{"id": "CX1", "kind": "recovery", "source": "video",
                             "observed": "Retried", "impact": "May seek help",
                             "from": "Wait", "to": "Result", "startMs": 20, "endMs": 920,
                             "investigate": "Review the delay", "acceptance": "Clear status"}]
            }})
        assert state["phase"] == "complete"
        assert call("ace_status", study=study) == state
        assert state["report"]["totals"]["correct"] == 2
        assert state["report"]["decision"] == "investigate"
        assert state["report"]["briefs"][0]["durationMs"] == 900
        assert "Clear status" in state["report"]["developerMarkdown"]
        assert call("ace_close", study=study)["phase"] == "closed"
        print("Standalone stdio control passed. Two scripted answers, scope unverified.")


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run with Python assertions enabled.")
    main()
