"""Download Mendeley Fresh/Rotten Fruits dataset (Original Image.zip, CC BY 4.0), deduplicate via D4 perceptual hashing + 8-orientation MobileNetV3 embeddings, create stratified grouped splits, run test-vs-train & test-vs-val leakage audits, and write DATA_AUDIT.md."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import random
import re
import shutil
import time
import zipfile
from collections import Counter, defaultdict
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import imagehash
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import requests
import torch
import torch.nn as nn
from PIL import Image
from torchvision import models, transforms
from tqdm import tqdm

from common import (
    IMAGENET_MEAN,
    IMAGENET_STD,
    IMAGE_EXTENSIONS,
    REPO_ROOT,
    load_config,
    resolve_repo_path,
    validate_splits,
)

DATASET_NAME = "Fresh and Rotten Fruits Dataset for Machine-Based Evaluation of Fruit Quality"
DATASET_URL = "https://data.mendeley.com/datasets/bdd69gyhv8/1"
DATASET_DOI = "10.17632/bdd69gyhv8.1"
DATASET_LICENSE = "CC BY 4.0"
MENDELEY_FILES_API_URL = "https://data.mendeley.com/public-api/datasets/bdd69gyhv8/files?folder_id=root&version=1"
TARGET_ARCHIVE_NAME = "Original Image.zip"
TARGET_ARCHIVE_SHA256 = "f89d67d4c4b24810bcd8406db877db6b1ac9834cea0b0cb56d65acebe59e66ff"
MENDELEY_403_ERROR = (
    "Mendeley blocked this notebook. Add the dataset as Kaggle input (Add Data), or switch to the Zenodo dataset."
)
BROWSER_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
    ),
    "Accept": "application/json, application/octet-stream, */*",
}
DOWNLOAD_CHUNK_SIZE = 8 * 1024 * 1024
MAX_DOWNLOAD_RETRIES = 25
MAX_RETRY_BACKOFF_SECONDS = 20

HAMMING_THRESHOLD = 4
COSINE_THRESHOLD = 0.95
MAX_CLUSTER_FRAC = 0.01
SPLIT_SEED = 42
POPCOUNT16 = np.array([bin(i).count("1") for i in range(65536)], dtype=np.uint8)


class UnionFind:
    """Disjoint-set data structure for clustering near-duplicate images."""

    def __init__(self, n: int) -> None:
        self.parent = list(range(n))
        self.rank = [0] * n

    def find(self, x: int) -> int:
        while self.parent[x] != x:
            self.parent[x] = self.parent[self.parent[x]]
            x = self.parent[x]
        return x

    def union(self, a: int, b: int) -> None:
        ra, rb = self.find(a), self.find(b)
        if ra == rb:
            return
        if self.rank[ra] < self.rank[rb]:
            ra, rb = rb, ra
        self.parent[rb] = ra
        if self.rank[ra] == self.rank[rb]:
            self.rank[ra] += 1


def parse_class_folder(folder_name: str) -> Optional[Tuple[int, str, str]]:
    """
    Parse folder names such as 'FreshApple', 'Fresh Apple', 'Apple__Healthy',
    'RottenBanana', 'Rotten Banana', 'Banana__Rotten' into (label, label_name, produce_type).
    """
    low = folder_name.lower()
    if "fresh" in low or "healthy" in low:
        label = 0
        label_name = "FRESH"
    elif "rotten" in low or "spoiled" in low:
        label = 1
        label_name = "SPOILED"
    else:
        return None

    cleaned = re.sub(r"(?i)(fresh|healthy|rotten|spoiled)", "", folder_name)
    cleaned = re.sub(r"[_\-\s]+", " ", cleaned).strip()
    produce_type = cleaned.title() if cleaned else "Unknown"
    return label, label_name, produce_type


def has_extracted_originals(raw_dir: Path) -> bool:
    """Return True if raw_dir contains extracted Original Image class folders with images."""
    if not raw_dir.exists():
        return False
    for root, _, files in os.walk(raw_dir):
        if "augmented" in root.lower():
            continue
        if parse_class_folder(Path(root).name) is not None:
            if any(Path(f).suffix.lower() in IMAGE_EXTENSIONS for f in files):
                return True
    return False


def find_kaggle_input_originals(kaggle_root: Path = Path("/kaggle/input")) -> Optional[Tuple[str, Path]]:
    """Scan /kaggle/input for Original Image.zip or a directory containing Fresh and Rotten class folders."""
    if not kaggle_root.exists():
        return None
    for root, dirs, files in os.walk(kaggle_root):
        if TARGET_ARCHIVE_NAME in files:
            return ("zip", Path(root) / TARGET_ARCHIVE_NAME)
        if "augmented" in root.lower():
            continue
        has_fresh = False
        has_rotten = False
        for d in dirs:
            parsed = parse_class_folder(d)
            if parsed is None:
                continue
            if parsed[0] == 0:
                has_fresh = True
            elif parsed[0] == 1:
                has_rotten = True
        if has_fresh and has_rotten:
            return ("dir", Path(root))
    return None


def _compute_file_sha256(file_path: Path) -> str:
    h = hashlib.sha256()
    with open(file_path, "rb") as f:
        while True:
            chunk = f.read(DOWNLOAD_CHUNK_SIZE)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest().lower()


def _request_with_retries(
    method: str,
    url: str,
    *,
    headers: Optional[Dict[str, str]] = None,
    stream: bool = False,
    timeout: int = 120,
    max_retries: int = MAX_DOWNLOAD_RETRIES,
) -> requests.Response:
    """Execute HTTP request with browser headers, redirect following, immediate 403 fail, and backoff retries."""
    req_headers = dict(BROWSER_HEADERS)
    if headers:
        req_headers.update(headers)

    for attempt in range(max_retries + 1):
        try:
            resp = requests.request(
                method,
                url,
                headers=req_headers,
                stream=stream,
                timeout=timeout,
                allow_redirects=True,
            )
            if resp.status_code == 403:
                resp.close()
                raise RuntimeError(MENDELEY_403_ERROR)
            if resp.status_code >= 500 or resp.status_code == 429:
                resp.close()
                raise requests.HTTPError(f"HTTP {resp.status_code}", response=resp)
            resp.raise_for_status()
            return resp
        except RuntimeError:
            raise
        except requests.HTTPError as exc:
            status = exc.response.status_code if exc.response is not None else None
            if status == 403:
                raise RuntimeError(MENDELEY_403_ERROR) from exc
            if status is not None and status < 500 and status != 429:
                raise
            if attempt >= max_retries:
                raise
        except requests.RequestException:
            if attempt >= max_retries:
                raise

        backoff = min(MAX_RETRY_BACKOFF_SECONDS, 2 ** attempt)
        time.sleep(backoff)

    raise RuntimeError(f"Failed request to {url} after {max_retries} retries.")


def fetch_mendeley_file_info(
    api_url: str = MENDELEY_FILES_API_URL, target_filename: str = TARGET_ARCHIVE_NAME
) -> Tuple[str, Optional[int], Optional[str]]:
    """Query Mendeley files API and return (download_url, size, sha256) for target_filename."""
    resp = _request_with_retries("GET", api_url, timeout=30)
    payload = resp.json()
    entries = payload if isinstance(payload, list) else payload.get("files", [])
    for f_info in entries:
        if f_info.get("filename") == target_filename:
            details = f_info.get("content_details") or {}
            download_url = details.get("download_url")
            expected_size = f_info.get("size")
            expected_sha256 = details.get("sha256") or TARGET_ARCHIVE_SHA256
            if not download_url:
                raise RuntimeError(f"Missing download_url for '{target_filename}' in Mendeley API response.")
            return download_url, expected_size, expected_sha256
    raise RuntimeError(f"Could not find '{target_filename}' in Mendeley API response.")


def download_file_with_resume(
    download_url: str,
    dest_path: Path,
    expected_size: Optional[int] = None,
    expected_sha256: Optional[str] = None,
) -> None:
    """Download file in 8 MiB chunks via a .part file with Range resume across dropped connections and size/SHA-256 verification."""
    dest_path.parent.mkdir(parents=True, exist_ok=True)
    if dest_path.exists() and expected_size and dest_path.stat().st_size == int(expected_size):
        if not expected_sha256 or _compute_file_sha256(dest_path) == expected_sha256.lower():
            print(f"{dest_path} already exists and matches size/SHA-256.")
            return

    part_path = dest_path.with_name(dest_path.name + ".part")
    if dest_path.exists() and not part_path.exists():
        dest_path.replace(part_path)

    for attempt in range(MAX_DOWNLOAD_RETRIES + 1):
        existing_size = part_path.stat().st_size if part_path.exists() else 0
        if expected_size and existing_size >= int(expected_size):
            break

        req_headers = {"Range": f"bytes={existing_size}-"} if existing_size > 0 else {}
        try:
            with _request_with_retries(
                "GET",
                download_url,
                headers=req_headers,
                stream=True,
                timeout=120,
                max_retries=3,
            ) as r:
                if r.status_code == 206 and existing_size > 0:
                    mode = "ab"
                    initial = existing_size
                else:
                    mode = "wb"
                    initial = 0

                content_len = r.headers.get("content-length")
                total_bytes = int(expected_size or (initial + int(content_len) if content_len else 0))
                with open(part_path, mode) as out_f, tqdm(
                    total=total_bytes or None,
                    initial=initial,
                    unit="B",
                    unit_scale=True,
                    desc=f"Downloading {dest_path.name}",
                ) as pbar:
                    for chunk in r.iter_content(chunk_size=DOWNLOAD_CHUNK_SIZE):
                        if chunk:
                            out_f.write(chunk)
                            out_f.flush()
                            pbar.update(len(chunk))
            break
        except RuntimeError:
            raise
        except (requests.RequestException, ConnectionError, TimeoutError, OSError) as exc:
            if attempt >= MAX_DOWNLOAD_RETRIES:
                raise RuntimeError(
                    f"Download failed after {MAX_DOWNLOAD_RETRIES} resume attempts: {exc}"
                ) from exc
            backoff = min(MAX_RETRY_BACKOFF_SECONDS, 2 ** min(attempt, 5))
            cur_bytes = part_path.stat().st_size if part_path.exists() else 0
            print(
                f"Connection dropped at {cur_bytes:,} bytes ({exc}); "
                f"resuming in {backoff}s (attempt {attempt + 1}/{MAX_DOWNLOAD_RETRIES})..."
            )
            time.sleep(backoff)

    actual_size = part_path.stat().st_size if part_path.exists() else 0
    if expected_size and actual_size != int(expected_size):
        part_path.unlink(missing_ok=True)
        raise RuntimeError(
            f"Incomplete download for {dest_path.name}: got {actual_size} bytes, expected {expected_size}."
        )
    if expected_sha256:
        actual_sha256 = _compute_file_sha256(part_path)
        if actual_sha256 != expected_sha256.lower():
            part_path.unlink(missing_ok=True)
            raise RuntimeError(
                f"SHA-256 mismatch for {dest_path.name}: got {actual_sha256}, expected {expected_sha256.lower()}."
            )

    part_path.replace(dest_path)


def download_mendeley_dataset(
    raw_dir: Path,
    force: bool = False,
    kaggle_root: Path = Path("/kaggle/input"),
    download_only: bool = False,
) -> None:
    """Use /kaggle/input if available, otherwise download Original Image.zip from Mendeley (and extract unless download_only)."""
    if not download_only and not force and has_extracted_originals(raw_dir):
        print(f"Original dataset already extracted at {raw_dir}. Skipping download (use --force to re-download).")
        return

    if force and raw_dir.exists() and not download_only:
        shutil.rmtree(raw_dir)
    raw_dir.mkdir(parents=True, exist_ok=True)

    kaggle_src = find_kaggle_input_originals(kaggle_root)
    if kaggle_src is not None and not download_only:
        kind, src_path = kaggle_src
        if kind == "zip":
            print(f"Found Kaggle input archive at {src_path}; extracting into {raw_dir} ...")
            with zipfile.ZipFile(src_path, "r") as zf:
                zf.extractall(raw_dir)
        else:
            dest_orig = raw_dir / "Original Image"
            print(f"Found Kaggle input originals at {src_path}; copying to {dest_orig} ...")
            shutil.copytree(src_path, dest_orig, dirs_exist_ok=True)
        if not has_extracted_originals(raw_dir):
            raise RuntimeError(f"Loaded Kaggle input from {src_path}, but no valid images found.")
        return

    download_url, expected_size, expected_sha256 = fetch_mendeley_file_info()
    zip_path = raw_dir / TARGET_ARCHIVE_NAME
    print(f"Downloading {TARGET_ARCHIVE_NAME} from Mendeley Data into {zip_path} ...")
    download_file_with_resume(
        download_url,
        zip_path,
        expected_size=expected_size,
        expected_sha256=expected_sha256,
    )
    print(f"Verified {zip_path} (size={zip_path.stat().st_size:,} bytes, sha256={expected_sha256}).")

    if download_only:
        return

    print(f"Extracting {zip_path} ...")
    try:
        with zipfile.ZipFile(zip_path, "r") as zf:
            zf.extractall(raw_dir)
    except zipfile.BadZipFile as exc:
        zip_path.unlink(missing_ok=True)
        raise RuntimeError(f"Corrupt zip archive {TARGET_ARCHIVE_NAME}: {exc}") from exc
    zip_path.unlink(missing_ok=True)

    if not has_extracted_originals(raw_dir):
        raise RuntimeError(f"No valid Original Image folders extracted into {raw_dir}.")
    print("Download and extraction complete.")


def compute_canonical_d4_phash(rgb: Image.Image) -> int:
    """Compute canonical minimum 64-bit phash across all 8 D4 symmetries (4 rotations x 2 flips)."""
    small = np.asarray(rgb.convert("L").resize((32, 32), Image.Resampling.LANCZOS), dtype=np.uint8)
    best_hash: Optional[int] = None
    for flipped in (False, True):
        arr = np.fliplr(small) if flipped else small
        for k in range(4):
            rot = np.rot90(arr, k)
            h_val = int(str(imagehash.phash(Image.fromarray(rot))), 16)
            if best_hash is None or h_val < best_hash:
                best_hash = h_val
    assert best_hash is not None
    return best_hash


def discover_images(raw_dir: Path) -> Tuple[List[Dict], int]:
    """Walk Original Image class folders and compute metadata + canonical D4 perceptual hashes."""
    records: List[Dict] = []
    corrupt_count = 0

    candidates: List[Tuple[Path, int, str, str]] = []
    for root, _, files in os.walk(raw_dir):
        if "augmented" in root.lower():
            continue
        parsed = parse_class_folder(Path(root).name)
        if parsed is None:
            continue
        label, label_name, produce_type = parsed

        for fname in sorted(files):
            fpath = Path(root) / fname
            if fpath.suffix.lower() in IMAGE_EXTENSIONS:
                candidates.append((fpath, label, label_name, produce_type))

    if not candidates:
        raise RuntimeError(
            f"No Original Image Fresh/Rotten class folders with images found under {raw_dir}."
        )

    for fpath, label, label_name, produce_type in tqdm(candidates, desc="Hashing & auditing originals"):
        try:
            with Image.open(fpath) as img:
                width, height = img.size
                rgb = img.convert("RGB")
                phash_val = compute_canonical_d4_phash(rgb)
                gray_arr = np.asarray(rgb.convert("L"), dtype=np.float32)
                mean_luma = float(gray_arr.mean())
                border_pixels = np.concatenate([
                    gray_arr[0, :], gray_arr[-1, :], gray_arr[:, 0], gray_arr[:, -1]
                ])
                white_bg_ratio = float(np.mean(border_pixels > 235.0))
        except Exception:
            corrupt_count += 1
            continue

        rel_path = fpath.resolve().relative_to(REPO_ROOT.resolve()).as_posix()
        records.append({
            "rel_path": rel_path,
            "abs_path": str(fpath.resolve()),
            "label": label,
            "label_name": label_name,
            "produce_type": produce_type,
            "is_original": True,
            "width": width,
            "height": height,
            "phash": phash_val,
            "mean_luma": mean_luma,
            "white_bg_ratio": white_bg_ratio,
        })

    return records, corrupt_count


def _d4_orientations(rgb: Image.Image) -> List[Image.Image]:
    """Return all 8 D4 flip/rotation orientations of a PIL RGB image."""
    out: List[Image.Image] = []
    for flipped in (False, True):
        base = rgb.transpose(Image.Transpose.FLIP_LEFT_RIGHT) if flipped else rgb
        for k in range(4):
            if k == 0:
                out.append(base)
            elif k == 1:
                out.append(base.transpose(Image.Transpose.ROTATE_90))
            elif k == 2:
                out.append(base.transpose(Image.Transpose.ROTATE_180))
            else:
                out.append(base.transpose(Image.Transpose.ROTATE_270))
    return out


def compute_d4_mobilenet_embeddings(records: List[Dict], batch_images: int = 16) -> np.ndarray:
    """Compute L2-normalized 576-d MobileNetV3-Small embeddings across all 8 D4 orientations -> (N, 8, 576)."""
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    backbone = models.mobilenet_v3_small(weights=models.MobileNet_V3_Small_Weights.DEFAULT)
    feature_extractor = nn.Sequential(backbone.features, backbone.avgpool, nn.Flatten(1))
    feature_extractor.eval().to(device)

    preprocess = transforms.Compose([
        transforms.Resize(256),
        transforms.CenterCrop(224),
        transforms.ToTensor(),
        transforms.Normalize(mean=IMAGENET_MEAN, std=IMAGENET_STD),
    ])

    embeddings = np.zeros((len(records), 8, 576), dtype=np.float32)
    with torch.no_grad():
        for start in tqdm(range(0, len(records), batch_images), desc="Computing 8x D4 MobileNetV3 embeddings"):
            end = min(start + batch_images, len(records))
            batch_tensors = []
            for rec in records[start:end]:
                with Image.open(rec["abs_path"]) as img:
                    rgb = img.convert("RGB").resize((256, 256), Image.Resampling.BILINEAR)
                    for orient in _d4_orientations(rgb):
                        batch_tensors.append(preprocess(orient))
            batch = torch.stack(batch_tensors, dim=0).to(device)
            feats = feature_extractor(batch)
            feats = torch.nn.functional.normalize(feats, p=2, dim=1)
            embeddings[start:end] = feats.cpu().numpy().reshape(end - start, 8, 576)

    return embeddings


def _hamming_popcount(xor_arr: np.ndarray) -> np.ndarray:
    return (
        POPCOUNT16[xor_arr & 0xFFFF]
        + POPCOUNT16[(xor_arr >> 16) & 0xFFFF]
        + POPCOUNT16[(xor_arr >> 32) & 0xFFFF]
        + POPCOUNT16[(xor_arr >> 48) & 0xFFFF]
    )


def _orientation_max_similarity_matrix(emb_a: np.ndarray, emb_b: np.ndarray, chunk_a: int = 64) -> np.ndarray:
    """Compute max cosine similarity across all 8x8 D4 orientation pairs: (Na, 8, 576) x (Nb, 8, 576) -> (Na, Nb)."""
    na = emb_a.shape[0]
    nb = emb_b.shape[0]
    out = np.empty((na, nb), dtype=np.float32)
    b_flat = emb_b.reshape(nb * 8, 576).T
    for start in range(0, na, chunk_a):
        end = min(start + chunk_a, na)
        a_flat = emb_a[start:end].reshape((end - start) * 8, 576)
        sim = (a_flat @ b_flat).reshape(end - start, 8, nb, 8)
        out[start:end] = sim.max(axis=(1, 3))
    return out


def _complete_linkage_bucket(adj: np.ndarray) -> List[List[int]]:
    """Greedy complete-linkage clustering on boolean adjacency matrix adj (M x M)."""
    m = adj.shape[0]
    clusters: List[List[int]] = []
    assigned = [False] * m
    for i in range(m):
        if assigned[i]:
            continue
        cluster = [i]
        assigned[i] = True
        candidates = np.where(adj[i])[0].tolist()
        for j in candidates:
            if assigned[j]:
                continue
            if all(bool(adj[j, member]) for member in cluster):
                cluster.append(j)
                assigned[j] = True
        clusters.append(cluster)
    return clusters


def cluster_near_duplicates(
    records: List[Dict],
    embeddings: np.ndarray,
    phash_threshold: int = HAMMING_THRESHOLD,
    cosine_threshold: float = COSINE_THRESHOLD,
    strict_cc: bool = False,
) -> Tuple[List[int], str]:
    """
    Cluster near-duplicate originals within each (produce_type, label) using D4-min phash
    and max 8x8 D4 MobileNetV3 cosine similarity. Unless strict_cc=True, falls back to
    complete linkage if any single-linkage cluster exceeds 1% of images.
    """
    n = len(records)
    max_allowed = max(2, int(MAX_CLUSTER_FRAC * n))
    phashes = np.array([r["phash"] for r in records], dtype=np.uint64)

    buckets: Dict[Tuple[str, int], List[int]] = defaultdict(list)
    for idx, rec in enumerate(records):
        buckets[(rec["produce_type"], rec["label"])].append(idx)

    # First pass: single linkage
    uf = UnionFind(n)
    bucket_adjs: Dict[Tuple[str, int], np.ndarray] = {}
    for key, indices in tqdm(sorted(buckets.items()), desc="Clustering near-duplicates"):
        m = len(indices)
        if m <= 1:
            continue
        idx_arr = np.array(indices, dtype=np.int64)
        sub_p = phashes[idx_arr]
        sub_e = embeddings[idx_arr]

        p_xor = np.bitwise_xor(sub_p[:, None], sub_p[None, :])
        p_dist = _hamming_popcount(p_xor)
        cos_sim = _orientation_max_similarity_matrix(sub_e, sub_e)
        adj = (p_dist <= phash_threshold) | (cos_sim >= cosine_threshold)
        bucket_adjs[key] = adj

        rows, cols = np.where(np.triu(adj, k=1))
        for r_idx, c_idx in zip(rows.tolist(), cols.tolist()):
            uf.union(indices[r_idx], indices[c_idx])

    root_to_gid: Dict[int, int] = {}
    group_ids: List[int] = []
    for i in range(n):
        root = uf.find(i)
        if root not in root_to_gid:
            root_to_gid[root] = len(root_to_gid)
        group_ids.append(root_to_gid[root])

    max_single = max(Counter(group_ids).values()) if group_ids else 0
    if strict_cc:
        return group_ids, f"strict-cc (cos>={cosine_threshold:.2f})"
    if max_single <= max_allowed:
        return group_ids, "single-linkage"

    print(
        f"Single-linkage max cluster size {max_single} > 1% limit ({max_allowed}); "
        "re-clustering with complete linkage to prevent chain-linking."
    )
    group_ids = [-1] * n
    next_gid = 0
    for key, indices in sorted(buckets.items()):
        m = len(indices)
        if m == 1:
            group_ids[indices[0]] = next_gid
            next_gid += 1
            continue
        for local_cluster in _complete_linkage_bucket(bucket_adjs[key]):
            for local_idx in local_cluster:
                group_ids[indices[local_idx]] = next_gid
            next_gid += 1

    max_complete = max(Counter(group_ids).values()) if group_ids else 0
    if max_complete > max_allowed:
        raise RuntimeError(
            f"Complete-linkage max cluster size {max_complete} still exceeds 1% limit ({max_allowed})."
        )
    return group_ids, "complete-linkage"


def stratified_grouped_split(
    records: List[Dict], group_ids: List[int], seed: int = SPLIT_SEED
) -> Tuple[List[Dict], List[Dict], List[Dict]]:
    """Perform a 70/15/15 stratified grouped split on originals."""
    rng = random.Random(seed)
    groups: Dict[int, List[Dict]] = defaultdict(list)
    for rec, gid in zip(records, group_ids):
        rec["group_id"] = f"grp_{gid:06d}"
        groups[gid].append(rec)

    strata: Dict[Tuple[int, str], List[List[Dict]]] = defaultdict(list)
    for gid, items in groups.items():
        primary_label = Counter(item["label"] for item in items).most_common(1)[0][0]
        primary_produce = Counter(item["produce_type"] for item in items).most_common(1)[0][0]
        strata[(primary_label, primary_produce)].append(items)

    ratios = {"train": 0.70, "val": 0.15, "test": 0.15}
    split_buckets: Dict[str, List[Dict]] = {"train": [], "val": [], "test": []}

    for stratum_key in sorted(strata.keys()):
        stratum_groups = strata[stratum_key]
        rng.shuffle(stratum_groups)
        total_in_stratum = sum(len(g) for g in stratum_groups)
        targets = {k: total_in_stratum * r for k, r in ratios.items()}
        counts = {"train": 0, "val": 0, "test": 0}

        for grp in stratum_groups:
            best_split = max(
                ("train", "val", "test"),
                key=lambda s: (targets[s] - counts[s], ratios[s]),
            )
            split_buckets[best_split].extend(grp)
            counts[best_split] += len(grp)

    return split_buckets["train"], split_buckets["val"], split_buckets["test"]


def _compute_pair_leakage(
    query_items: List[Dict],
    ref_items: List[Dict],
    records: List[Dict],
    embeddings: np.ndarray,
) -> Dict:
    path_to_idx = {r["rel_path"]: i for i, r in enumerate(records)}
    q_indices = [path_to_idx[item["rel_path"]] for item in query_items]
    r_indices = [path_to_idx[item["rel_path"]] for item in ref_items]

    sim_matrix = _orientation_max_similarity_matrix(embeddings[q_indices], embeddings[r_indices])
    best_ref_pos = sim_matrix.argmax(axis=1)
    max_sims = sim_matrix[np.arange(len(q_indices)), best_ref_pos]

    bin_edges = [0.0, 0.50, 0.60, 0.70, 0.80, 0.85, 0.90, 0.95, 1.0001]
    hist_counts, _ = np.histogram(max_sims, bins=bin_edges)

    return {
        "q_indices": q_indices,
        "r_indices": r_indices,
        "best_ref_pos": best_ref_pos,
        "max_sims": max_sims,
        "max_sim": float(max_sims.max()),
        "mean_sim": float(max_sims.mean()),
        "median_sim": float(np.median(max_sims)),
        "count_ge_095": int(np.sum(max_sims >= COSINE_THRESHOLD)),
        "share_ge_095": float(np.mean(max_sims >= COSINE_THRESHOLD)),
        "count_ge_090": int(np.sum(max_sims >= 0.90)),
        "share_ge_090": float(np.mean(max_sims >= 0.90)),
        "bin_edges": bin_edges,
        "hist_counts": hist_counts.tolist(),
    }


def run_leakage_audit(
    train_items: List[Dict],
    val_items: List[Dict],
    test_items: List[Dict],
    records: List[Dict],
    embeddings: np.ndarray,
    results_dir: Path,
) -> Dict:
    """Audit both test-vs-train and test-vs-val using 8x8 D4 orientation-max cosine similarity."""
    results_dir.mkdir(parents=True, exist_ok=True)
    test_vs_train = _compute_pair_leakage(test_items, train_items, records, embeddings)
    test_vs_val = _compute_pair_leakage(test_items, val_items, records, embeddings)

    # 1. Save dual histogram PNG
    fig, axes = plt.subplots(1, 2, figsize=(12, 4.5), sharey=True)
    for ax, stats, title, color in [
        (axes[0], test_vs_train, "Test vs Train (8x8 D4 Max Cosine)", "#2b6cb0"),
        (axes[1], test_vs_val, "Test vs Val (8x8 D4 Max Cosine)", "#2f855a"),
    ]:
        ax.hist(stats["max_sims"], bins=30, color=color, edgecolor="white", alpha=0.9)
        ax.axvline(COSINE_THRESHOLD, color="#e53e3e", linestyle="--", linewidth=1.8, label=f"Threshold ({COSINE_THRESHOLD})")
        ax.set_title(title)
        ax.set_xlabel("Max 8x8 Orientation Cosine Similarity")
        ax.set_ylabel("Number of Test Images")
        ax.legend()
        ax.grid(axis="y", alpha=0.3)
    fig.tight_layout()
    hist_path = results_dir / "leakage_hist.png"
    fig.savefig(hist_path, dpi=150)
    plt.close(fig)

    # 2. Save top-12 closest test-vs-train pairs grid
    max_sims = test_vs_train["max_sims"]
    q_indices = test_vs_train["q_indices"]
    r_indices = test_vs_train["r_indices"]
    best_ref_pos = test_vs_train["best_ref_pos"]
    top12_order = np.argsort(-max_sims)[:12]

    fig, axes = plt.subplots(6, 4, figsize=(12, 16))
    for k, t_pos in enumerate(top12_order):
        r_test = records[q_indices[t_pos]]
        r_train = records[r_indices[best_ref_pos[t_pos]]]
        sim_val = float(max_sims[t_pos])

        row = k // 2
        col_base = (k % 2) * 2
        for offset, rec, role in [(0, r_test, "TEST"), (1, r_train, "TRAIN")]:
            ax = axes[row, col_base + offset]
            with Image.open(rec["abs_path"]) as img:
                ax.imshow(img.convert("RGB").resize((224, 224)))
            ax.set_title(
                f"{role} ({rec['produce_type']} {rec['label_name']})\nsim={sim_val:.4f}",
                fontsize=8,
            )
            ax.axis("off")

    fig.suptitle("Top 12 Closest Test-Train Pairs (8x8 D4 MobileNetV3 Cosine)", fontsize=12)
    fig.tight_layout()
    pairs_path = results_dir / "leakage_top12_pairs.png"
    fig.savefig(pairs_path, dpi=150)
    plt.close(fig)

    return {
        "test_vs_train": test_vs_train,
        "test_vs_val": test_vs_val,
        "hist_path": hist_path,
        "pairs_path": pairs_path,
    }


def write_split_file(path: Path, items: List[Dict]) -> None:
    """Write split items as TSV: rel_path, label, produce_type, group_id."""
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write("rel_path\tlabel\tproduce_type\tgroup_id\n")
        for item in sorted(items, key=lambda x: x["rel_path"]):
            f.write(
                f"{item['rel_path']}\t{item['label']}\t{item['produce_type']}\t{item['group_id']}\n"
            )


def write_metadata_json(
    path: Path,
    train_items: List[Dict],
    val_items: List[Dict],
    test_items: List[Dict],
) -> None:
    """Write ml/splits/metadata.json with is_original, produce_type, group_id, label, split."""
    meta: Dict[str, Dict] = {}
    for split_name, items in [("train", train_items), ("val", val_items), ("test", test_items)]:
        for item in sorted(items, key=lambda x: x["rel_path"]):
            meta[item["rel_path"]] = {
                "split": split_name,
                "label": item["label"],
                "produce_type": item["produce_type"],
                "group_id": item["group_id"],
                "is_original": True,
            }
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)


def write_audit_markdown(
    audit_path: Path,
    records: List[Dict],
    group_ids: List[int],
    clustering_mode: str,
    cos_thresh: float,
    corrupt_count: int,
    train_items: List[Dict],
    val_items: List[Dict],
    test_items: List[Dict],
    leakage: Dict,
) -> None:
    """Write DATA_AUDIT.md summarizing originals-only dataset counts, cluster distribution, and leakage audits."""
    total = len(records)
    fresh_count = sum(1 for r in records if r["label"] == 0)
    spoiled_count = sum(1 for r in records if r["label"] == 1)
    imbalance_ratio = max(fresh_count, spoiled_count) / max(1, min(fresh_count, spoiled_count))

    widths = np.array([r["width"] for r in records], dtype=np.int64)
    heights = np.array([r["height"] for r in records], dtype=np.int64)
    lumas = np.array([r["mean_luma"] for r in records], dtype=np.float32)
    white_bg_frac = float(np.mean([r["white_bg_ratio"] > 0.6 for r in records]))

    group_sizes = Counter(group_ids)
    sizes_arr = np.array(list(group_sizes.values()), dtype=np.int64)
    num_groups = len(group_sizes)
    multi_item_groups = int(np.sum(sizes_arr > 1))
    duplicate_images = int(np.sum(sizes_arr[sizes_arr > 1] - 1))

    produce_counts: Dict[str, List[int]] = defaultdict(lambda: [0, 0])
    for r in records:
        produce_counts[r["produce_type"]][r["label"]] += 1

    lines = [
        "# FreshLens Dataset Audit (Originals-Only)",
        "",
        f"- **Dataset Name**: {DATASET_NAME}",
        f"- **URL**: {DATASET_URL} (DOI: `{DATASET_DOI}`)",
        f"- **Archive**: `{TARGET_ARCHIVE_NAME}` ONLY (unauthenticated Mendeley Data; `Augmented Image.zip` excluded, online augmentation in `ml/train.py`)",
        f"- **License**: **{DATASET_LICENSE}**",
        f"- **Split seed**: `{SPLIT_SEED}` (70/15/15 grouped stratified split on originals)",
        "",
        "## 1. Class Counts & Imbalance",
        "",
        f"- **Total valid original images**: {total:,} (corrupt/unreadable skipped: {corrupt_count})",
        f"- **FRESH (0)**: {fresh_count:,} ({fresh_count / max(1, total) * 100:.2f}%)",
        f"- **SPOILED (1)**: {spoiled_count:,} ({spoiled_count / max(1, total) * 100:.2f}%)",
        f"- **Class imbalance ratio**: {imbalance_ratio:.2f}:1",
        "- **Mold as a separate class?**: **No** — the dataset contains only `Fresh` (`FRESH`) and `Rotten` (`SPOILED`) folders per fruit. Any moldy produce is grouped under `SPOILED` without a dedicated `MOLD` label.",
        "",
        "### Per-Produce Breakdown",
        "",
        "| Produce | FRESH | SPOILED | Total |",
        "|---|---:|---:|---:|",
    ]
    for produce in sorted(produce_counts.keys()):
        f_cnt, s_cnt = produce_counts[produce]
        lines.append(f"| {produce} | {f_cnt:,} | {s_cnt:,} | {f_cnt + s_cnt:,} |")

    lines.extend([
        "",
        f"## 2. Near-Duplicate Clustering ({clustering_mode}, D4 canonical `phash` <= {HAMMING_THRESHOLD} or 8x8 D4 MobileNetV3 cosine >= {cos_thresh:.2f})",
        "",
        f"- **Unique duplicate groups**: {num_groups:,}",
        f"- **Groups with >= 2 near-duplicates**: {multi_item_groups:,}",
        f"- **Redundant near-duplicate images**: {duplicate_images:,}",
        f"- **Cluster size distribution**: min={int(sizes_arr.min())}, median={int(np.median(sizes_arr))}, p95={int(np.percentile(sizes_arr, 95))}, max={int(sizes_arr.max())} (<= 1% cap: {max(2, int(MAX_CLUSTER_FRAC * total))})",
        "- All near-duplicates within a cluster are assigned to the same split to prevent train/val/test leakage.",
        "",
        "## 3. Split Summary (Originals-Only)",
        "",
        "| Split | Total | FRESH | SPOILED |",
        "|---|---:|---:|---:|",
    ])
    for name, items in [("train", train_items), ("val", val_items), ("test", test_items)]:
        fc = sum(1 for x in items if x["label"] == 0)
        sc = sum(1 for x in items if x["label"] == 1)
        lines.append(f"| {name} | {len(items):,} | {fc:,} | {sc:,} |")

    lines.extend([
        "",
        "## 4. Leakage Audit (8x8 D4 Orientation-Max MobileNetV3 Cosine Similarity)",
        "",
        "- **Visualizations**: `ml/results/leakage_hist.png` and `ml/results/leakage_top12_pairs.png`",
        "",
    ])
    for label, stats in [("Test vs Train", leakage["test_vs_train"]), ("Test vs Val", leakage["test_vs_val"])]:
        lines.extend([
            f"### {label}",
            "",
            f"- **Max orientation-max cosine similarity**: {stats['max_sim']:.4f}",
            f"- **Mean / Median similarity**: {stats['mean_sim']:.4f} / {stats['median_sim']:.4f}",
            f"- **Test images >= {COSINE_THRESHOLD}**: {stats['count_ge_095']} ({stats['share_ge_095'] * 100:.2f}%)",
            "",
            "| Cosine Similarity Bin | Test Image Count |",
            "|---|---:|",
        ])
        edges = stats["bin_edges"]
        for i, cnt in enumerate(stats["hist_counts"]):
            hi = 1.00 if i == len(stats["hist_counts"]) - 1 else edges[i + 1]
            lines.append(f"| [{edges[i]:.2f}, {hi:.2f}{']' if i == len(stats['hist_counts']) - 1 else ')'} | {cnt:,} |")
        lines.append("")

    lines.extend([
        "## 5. Image Dimensions & Background / Lighting Notes",
        "",
        f"- **Width (px)**: min={int(widths.min())}, median={int(np.median(widths))}, mean={widths.mean():.1f}, max={int(widths.max())}",
        f"- **Height (px)**: min={int(heights.min())}, median={int(np.median(heights))}, mean={heights.mean():.1f}, max={int(heights.max())}",
        f"- **Mean luminance (0-255)**: mean={lumas.mean():.1f}, std={lumas.std():.1f}",
        f"- **Bright/white-border heuristic** (>60% border pixels >235): {white_bg_frac * 100:.1f}% of images",
        "- **Background & lighting caveats**: The dataset consists of controlled/lab-photographed fruit specimens. Real-world kitchen/fridge photos have cluttered backgrounds, mixed lighting, occlusion, and partial produce views; training applies online `RandomResizedCrop`, `ColorJitter`, `RandomRotation`, and `GaussianBlur`, and `ml/external_test/` is reserved for out-of-distribution real-world checks.",
        "",
    ])

    audit_path.parent.mkdir(parents=True, exist_ok=True)
    with open(audit_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))


def main() -> None:
    parser = argparse.ArgumentParser(description="Download, audit, and split FreshLens dataset (Original Image.zip only).")
    parser.add_argument("--config", type=Path, default=REPO_ROOT / "ml" / "config.yaml")
    parser.add_argument("--audit-only", action="store_true", help="Skip download and audit existing raw_dir.")
    parser.add_argument("--download-only", action="store_true", help="Download and verify Original Image.zip only without extracting or auditing.")
    parser.add_argument("--force", action="store_true", help="Force re-download and re-extract.")
    parser.add_argument("--strict-cc-threshold", type=float, default=None, help="Run connected-components clustering at this cosine threshold with no cluster-size cap.")
    parser.add_argument("--dry-run", action="store_true", help="Print cluster/split/leakage stats without overwriting splits or DATA_AUDIT.md.")
    args = parser.parse_args()

    cfg = load_config(args.config)
    raw_dir = resolve_repo_path(cfg["data"]["raw_dir"])
    splits_dir = resolve_repo_path(cfg["data"]["splits_dir"])
    audit_path = resolve_repo_path(cfg["data"]["audit_path"])
    results_dir = resolve_repo_path(cfg["paths"]["results_dir"])

    if args.download_only:
        download_mendeley_dataset(raw_dir, force=args.force, download_only=True)
        return

    if not args.audit_only:
        download_mendeley_dataset(raw_dir, force=args.force)
    else:
        print(f"Audit-only mode: skipping download, reading {raw_dir}")

    records, corrupt_count = discover_images(raw_dir)
    embeddings = compute_d4_mobilenet_embeddings(records)
    cos_thresh = args.strict_cc_threshold if args.strict_cc_threshold is not None else COSINE_THRESHOLD
    group_ids, clustering_mode = cluster_near_duplicates(
        records,
        embeddings,
        phash_threshold=HAMMING_THRESHOLD,
        cosine_threshold=cos_thresh,
        strict_cc=args.strict_cc_threshold is not None,
    )
    train_items, val_items, test_items = stratified_grouped_split(records, group_ids, seed=SPLIT_SEED)

    if args.dry_run:
        sizes_arr = np.array(list(Counter(group_ids).values()), dtype=np.int64)
        tvt = _compute_pair_leakage(test_items, train_items, records, embeddings)
        tvv = _compute_pair_leakage(test_items, val_items, records, embeddings)
        print(f"DRY RUN ({clustering_mode}): total={len(records)}")
        print(
            f"Clusters: unique={len(sizes_arr)}, multi={int(np.sum(sizes_arr > 1))}, "
            f"min={int(sizes_arr.min())}, median={int(np.median(sizes_arr))}, "
            f"p95={int(np.percentile(sizes_arr, 95))}, max={int(sizes_arr.max())}"
        )
        print(f"Splits: train={len(train_items)}, val={len(val_items)}, test={len(test_items)}")
        print(
            f"Test vs Train: max={tvt['max_sim']:.4f}, >=0.95={tvt['count_ge_095']} ({tvt['share_ge_095']*100:.2f}%), "
            f">=0.90={tvt['count_ge_090']} ({tvt['share_ge_090']*100:.2f}%)"
        )
        print(
            f"Test vs Val:   max={tvv['max_sim']:.4f}, >=0.95={tvv['count_ge_095']} ({tvv['share_ge_095']*100:.2f}%), "
            f">=0.90={tvv['count_ge_090']} ({tvv['share_ge_090']*100:.2f}%)"
        )
        return

    leakage = run_leakage_audit(train_items, val_items, test_items, records, embeddings, results_dir)

    write_split_file(splits_dir / "train.txt", train_items)
    write_split_file(splits_dir / "val.txt", val_items)
    write_split_file(splits_dir / "test.txt", test_items)
    write_metadata_json(splits_dir / "metadata.json", train_items, val_items, test_items)
    validate_splits(splits_dir)
    write_audit_markdown(
        audit_path,
        records,
        group_ids,
        clustering_mode,
        cos_thresh,
        corrupt_count,
        train_items,
        val_items,
        test_items,
        leakage,
    )

    print(f"Wrote splits to {splits_dir} (train={len(train_items)}, val={len(val_items)}, test={len(test_items)})")
    print(
        f"Leakage test_vs_train max={leakage['test_vs_train']['max_sim']:.4f} (>=0.95: {leakage['test_vs_train']['count_ge_095']}), "
        f"test_vs_val max={leakage['test_vs_val']['max_sim']:.4f} (>=0.95: {leakage['test_vs_val']['count_ge_095']})"
    )
    print(f"Wrote dataset audit to {audit_path}")


if __name__ == "__main__":
    main()
