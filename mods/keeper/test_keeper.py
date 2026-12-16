import unittest

import keeper

SID = "01234567-89ab-cdef-0123-456789abcdef"


class Flags(unittest.TestCase):
    def test_keeps_allowed_drops_prompt_bypass_and_session_flags(self):
        argv = ["claude", "--model", "opus", "--dangerously-skip-permissions", "--resume", SID, "fix the bug", "--add-dir=/x"]
        self.assertEqual(keeper.parse_flags("claude", argv), ["--model", "opus", "--add-dir=/x"])

    def test_codex_bypass_dropped(self):
        argv = ["codex", "-m", "o3", "--dangerously-bypass-approvals-and-sandbox", "-s", "danger-full-access",
                "-a", "never", "-c", "sandbox_mode=danger-full-access", "--profile", "yolo", "--sandbox=danger-full-access", "hello"]
        self.assertEqual(keeper.parse_flags("codex", argv), ["-m", "o3"])


    def test_claude_settings_dropped(self):
        argv = ["claude", "--settings", "{}", "--permission-mode", "bypassPermissions", "--effort", "high"]
        self.assertEqual(keeper.parse_flags("claude", argv), ["--effort", "high"])


class Line(unittest.TestCase):
    def rec(self, **kw):
        return {"agent": "claude", "session": SID, "cwd": "/a b/it's", "flags": ["--model", "x; rm -rf /"], **kw}

    def test_quotes_folder_and_flags(self):
        self.assertEqual(keeper.resume_line(self.rec()),
                         "cd '/a b/it'\"'\"'s' && claude --model 'x; rm -rf /' --resume " + SID)

    def test_codex_form(self):
        self.assertEqual(keeper.resume_line(self.rec(agent="codex", cwd="/p", flags=[])), "cd /p && codex resume " + SID)

    def test_rejects_bad_session_and_folder(self):
        for bad in ({"session": "x; reboot"}, {"cwd": "relative"}, {"cwd": "/a\nrm"}):
            with self.assertRaises(ValueError):
                keeper.resume_line(self.rec(**bad))


if __name__ == "__main__":
    unittest.main()
