"""hook.py: an app session's compaction gets the steering text; any other session's gets nothing."""

import contextlib
import io
import unittest

import hook


class RaisingStdin:
    def read(self):
        raise OSError("stdin closed")


class MainTests(unittest.TestCase):
    def test_prints_steering_only_in_an_app_session(self):
        rows = [
            ("app session", io.StringIO("{}"), {"WIGLEY_SESSION_ROW": "row-7"}, hook.STEERING_TEXT, False),
            ("terminal session", io.StringIO("{}"), {}, "", False),
            ("empty row", io.StringIO("{}"), {"WIGLEY_SESSION_ROW": ""}, "", False),
            ("stdin raises", RaisingStdin(), {"WIGLEY_SESSION_ROW": "row-7"}, "", True),
        ]
        for name, stdin, env, expected, reports_error in rows:
            with self.subTest(name):
                stdout = io.StringIO()
                stderr = io.StringIO()
                with contextlib.redirect_stderr(stderr):
                    self.assertEqual(hook.main(stdin, stdout, env), 0)
                self.assertEqual(stdout.getvalue(), expected)
                self.assertEqual(bool(stderr.getvalue()), reports_error)


if __name__ == "__main__":
    unittest.main()
