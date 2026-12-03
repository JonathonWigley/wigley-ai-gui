"""hook.py: an ask_round call that fails a look check is denied with looks' reason, whoever sends it."""

import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import hook
import looks


def no_thumbnail(path: Path, out_dir: Path) -> None:
    return None


class HookTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)
        self.render = self.folder / "render.png"
        self.render.write_bytes(b"not a real png")

    def form(self, kind: str | None, **extra) -> dict:
        question = {"title": "Pick a layout", "summary": f"![Render]({self.render})", "choices": ["A", "B"]}
        if kind is not None:
            question["kind"] = kind
        return {"session_id": "session-1", "tool_input": {"heading": "Look", "questions": [question]}, **extra}

    def run_hook(self, stdin_text: str):
        stdout, stderr = io.StringIO(), io.StringIO()
        with mock.patch("sys.stderr", stderr):
            code = hook.main(io.StringIO(stdin_text), stdout, {}, state_dir=self.folder / "state",
                             clock=lambda: 0.0, thumbnail=no_thumbnail)
        return code, stdout.getvalue(), stderr.getvalue()

    def test_main_denies_a_look_failure_for_every_caller(self):
        for name, hook_input in [("main agent", self.form("design")),
                                 ("subagent", self.form("design", agent_id="agent-7"))]:
            with self.subTest(name):
                code, output, _ = self.run_hook(json.dumps(hook_input))
                self.assertEqual(code, 0)
                decision = json.loads(output)["hookSpecificOutput"]
                self.assertEqual(decision["hookEventName"], "PreToolUse")
                self.assertEqual(decision["permissionDecision"], "deny")
                self.assertIn(looks.GATE_LINE.format(title="Pick a layout"), decision["permissionDecisionReason"])

    def test_main_prints_nothing(self):
        raises = mock.patch.object(looks, "denial", side_effect=RuntimeError("boom"))
        rows = [
            ("a clean form", json.dumps(self.form(None)), None, ""),
            ("looks raises", json.dumps(self.form("design")), raises, "boom"),
            ("stdin is not JSON", "not json", None, "look-checks hook"),
        ]
        for name, stdin_text, patch, stderr_text in rows:
            with self.subTest(name):
                if patch is None:
                    code, output, stderr = self.run_hook(stdin_text)
                else:
                    with patch:
                        code, output, stderr = self.run_hook(stdin_text)
                self.assertEqual((code, output), (0, ""))
                self.assertIn(stderr_text, stderr)
