"""Run with python -B windows-agent/test_voice_worker.py. No audio leaves the machine."""
import unittest
from unittest.mock import Mock, patch

import voice_worker as worker


class VoiceTest(unittest.TestCase):
    def setUp(self):
        self.http = patch.object(worker, "requests").start()
        self.addCleanup(patch.stopall)
        self.http.post.return_value.status_code = 200
        self.http.post.return_value.json.return_value = {"claim": "job", "url": "https://storage.invalid/audio"}
        media = self.http.get.return_value.__enter__.return_value
        media.status_code = 200
        media.iter_content.return_value = [b"audio"]
        self.http.patch.return_value.status_code = 204
        self.model = Mock()
        self.model.transcribe.return_value = ([Mock(text=" سلام "), Mock(text="دنیا")], None)

    def process(self):
        return worker.process(self.model, "fa", "https://office.invalid", {"Authorization": "Bearer test"})

    def test_save(self):
        self.assertEqual(self.process(), "saved")
        self.assertNotIn("headers", self.http.get.call_args.kwargs)
        self.assertEqual(self.http.patch.call_args.kwargs["json"], {"claim": "job", "text": "سلام دنیا"})

    def test_override(self):
        self.http.post.return_value.json.return_value["language"] = "ar"
        self.assertEqual(self.process(), "saved")
        self.assertEqual(self.model.transcribe.call_args.kwargs["language"], "ar")

    def test_idle(self):
        self.http.post.return_value.status_code = 204
        self.assertEqual(self.process(), "idle")
        self.http.get.assert_not_called()

    def test_silence(self):
        self.model.transcribe.return_value = ([], None)
        self.assertEqual(self.process(), "no speech detected")
        self.http.patch.assert_not_called()

    def test_deleted(self):
        self.http.patch.return_value.status_code = 409
        self.assertEqual(self.process(), "expired or removed")


if __name__ == "__main__":
    unittest.main()
