"""Unit tests for ml/download_data.py downloader, Range resume, 403 handling, and /kaggle/input detection."""

from __future__ import annotations

import hashlib
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import MagicMock, patch

ML_DIR = Path(__file__).resolve().parent.parent
if str(ML_DIR) not in sys.path:
    sys.path.insert(0, str(ML_DIR))

import download_data


class TestDownloadData(unittest.TestCase):
    def test_fetch_mendeley_file_info_parses_list_response(self) -> None:
        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.json.return_value = [
            {"filename": "Augmented Image.zip", "size": 100, "content_details": {"download_url": "https://example.com/aug"}},
            {
                "filename": "Original Image.zip",
                "size": 2794170228,
                "content_details": {
                    "download_url": "https://example.com/orig",
                    "sha256": "abc123",
                },
            },
        ]
        with patch("download_data._request_with_retries", return_value=mock_resp):
            url, size, sha = download_data.fetch_mendeley_file_info()
        self.assertEqual(url, "https://example.com/orig")
        self.assertEqual(size, 2794170228)
        self.assertEqual(sha, "abc123")

    def test_403_stops_immediately_with_exact_message(self) -> None:
        mock_resp = MagicMock()
        mock_resp.status_code = 403
        with patch("download_data.requests.request", return_value=mock_resp) as req_mock:
            with self.assertRaises(RuntimeError) as ctx:
                download_data._request_with_retries("GET", "https://example.com/file")
        self.assertEqual(str(ctx.exception), download_data.MENDELEY_403_ERROR)
        self.assertEqual(req_mock.call_count, 1)

    def test_range_resume_206_appends_and_verifies_sha256(self) -> None:
        full_data = b"hello-freshlens-original-zip-bytes"
        full_sha = hashlib.sha256(full_data).hexdigest()
        part1, part2 = full_data[:10], full_data[10:]

        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp) / "Original Image.zip"
            part_dest = Path(tmp) / "Original Image.zip.part"
            part_dest.write_bytes(part1)

            mock_resp = MagicMock()
            mock_resp.status_code = 206
            mock_resp.headers = {"content-length": str(len(part2))}
            mock_resp.iter_content.return_value = [part2]
            mock_resp.__enter__ = MagicMock(return_value=mock_resp)
            mock_resp.__exit__ = MagicMock(return_value=False)

            with patch("download_data._request_with_retries", return_value=mock_resp) as req_mock:
                download_data.download_file_with_resume(
                    "https://example.com/orig.zip",
                    dest,
                    expected_size=len(full_data),
                    expected_sha256=full_sha,
                )

            req_mock.assert_called_once()
            _, kwargs = req_mock.call_args
            self.assertEqual(kwargs["headers"], {"Range": f"bytes={len(part1)}-"})
            self.assertEqual(dest.read_bytes(), full_data)

    def test_dropped_connection_resumes_from_part_without_restarting(self) -> None:
        full_data = b"chunk1-bytes|chunk2-bytes"
        full_sha = hashlib.sha256(full_data).hexdigest()
        part1, part2 = full_data[:13], full_data[13:]

        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp) / "Original Image.zip"

            def fake_iter_drop(chunk_size=None):
                yield part1
                raise ConnectionResetError("dropped")

            resp1 = MagicMock()
            resp1.status_code = 200
            resp1.headers = {"content-length": str(len(full_data))}
            resp1.iter_content = fake_iter_drop
            resp1.__enter__ = MagicMock(return_value=resp1)
            resp1.__exit__ = MagicMock(return_value=False)

            resp2 = MagicMock()
            resp2.status_code = 206
            resp2.headers = {"content-length": str(len(part2))}
            resp2.iter_content.return_value = [part2]
            resp2.__enter__ = MagicMock(return_value=resp2)
            resp2.__exit__ = MagicMock(return_value=False)

            with patch("download_data._request_with_retries", side_effect=[resp1, resp2]) as req_mock, patch(
                "download_data.time.sleep"
            ):
                download_data.download_file_with_resume(
                    "https://example.com/orig.zip",
                    dest,
                    expected_size=len(full_data),
                    expected_sha256=full_sha,
                )

            self.assertEqual(req_mock.call_count, 2)
            self.assertEqual(req_mock.call_args_list[1][1]["headers"], {"Range": f"bytes={len(part1)}-"})
            self.assertEqual(dest.read_bytes(), full_data)

    def test_find_kaggle_input_zip_and_extract(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            kaggle_ds = root / "kaggle_input" / "freshlens-original-produce"
            kaggle_ds.mkdir(parents=True)
            zip_src = kaggle_ds / "Original Image.zip"
            with zipfile.ZipFile(zip_src, "w") as zf:
                zf.writestr("Original Image/FreshApple/a.jpg", b"img1")
                zf.writestr("Original Image/RottenApple/b.jpg", b"img2")

            raw_dir = root / "raw"
            with patch("download_data.fetch_mendeley_file_info") as api_mock:
                download_data.download_mendeley_dataset(raw_dir, force=False, kaggle_root=root / "kaggle_input")
            api_mock.assert_not_called()
            self.assertTrue((raw_dir / "Original Image" / "FreshApple" / "a.jpg").is_file())
            self.assertTrue((raw_dir / "Original Image" / "RottenApple" / "b.jpg").is_file())

    def test_find_kaggle_input_originals_and_copy(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            kaggle_in = root / "kaggle_input" / "fresh-rotten-fruits" / "Original Image"
            (kaggle_in / "FreshApple").mkdir(parents=True)
            (kaggle_in / "RottenApple").mkdir(parents=True)
            (kaggle_in / "FreshApple" / "a.jpg").write_bytes(b"img1")
            (kaggle_in / "RottenApple" / "b.jpg").write_bytes(b"img2")

            raw_dir = root / "raw"
            with patch("download_data.fetch_mendeley_file_info") as api_mock:
                download_data.download_mendeley_dataset(raw_dir, force=False, kaggle_root=root / "kaggle_input")
            api_mock.assert_not_called()
            self.assertTrue((raw_dir / "Original Image" / "FreshApple" / "a.jpg").is_file())
            self.assertTrue((raw_dir / "Original Image" / "RottenApple" / "b.jpg").is_file())


if __name__ == "__main__":
    unittest.main()
