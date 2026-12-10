"""Tests for run.py (Python standard library only): python3 -m unittest discover tests"""

import json
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import run  # noqa: E402

SAMPLE = json.loads((ROOT / "tests" / "fixtures" / "outfit-1.json").read_text())


class FakeVortex(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/users/1/outfit":
            body = json.dumps(SAMPLE).encode()
            self.send_response(200)
        else:
            body = b'{"error":"not found"}'
            self.send_response(404)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


class OutfitTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), FakeVortex)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.api = f"http://127.0.0.1:{cls.server.server_address[1]}"
        cls.tmp = tempfile.TemporaryDirectory()
        run.CACHE_DIR = Path(cls.tmp.name)

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.tmp.cleanup()

    def test_sample_outfit_is_kept(self):
        o = run.clean_outfit(SAMPLE)
        self.assertEqual(o["body_type"], "male")
        self.assertEqual(len(o["body_colors"]), 6)
        self.assertEqual(o["accessory_ids"], [338, 395, 362, 366, 381])
        self.assertEqual([i["type"] for i in o["items"]][:3], ["shirt", "pant", "face"])

    def test_bad_values_are_dropped(self):
        o = run.clean_outfit({
            "body_type": "<script>", "body_colors": ["red", "#12345g", "#123456"],
            "items": [{"id": "1", "type": "hat"}, {"id": 5, "type": "Bad Type"}, {"id": 6, "type": "hat", "name": 7}],
            "accessory_ids": [True, -1, 9],
        })
        self.assertEqual(o["body_type"], "male")
        self.assertEqual(o["body_colors"], ["#123456"])
        self.assertEqual(o["items"], [{"id": 6, "name": "", "type": "hat"}])
        self.assertEqual(o["accessory_ids"], [9])

    def test_fetch_and_offline_cache(self):
        r = run.fetch_outfit("1", self.api)
        self.assertTrue(r["ok"])
        self.assertFalse(r["cached"])
        # The API goes away: the saved copy is used.
        r2 = run.fetch_outfit("1", "http://127.0.0.1:9")
        self.assertTrue(r2["ok"])
        self.assertTrue(r2["cached"])
        self.assertEqual(r2["outfit"], r["outfit"])

    def test_unknown_user_without_cache_fails(self):
        self.assertFalse(run.fetch_outfit("2", self.api)["ok"])


if __name__ == "__main__":
    unittest.main()
