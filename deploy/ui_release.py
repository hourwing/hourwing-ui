"""Bind the staged UI bytes to a Git commit, including in an extracted git archive."""

import argparse
import hashlib
import os
from pathlib import Path
import re
import stat
import subprocess
import tempfile

from prometheus_static import verify_bundle


ROOT = Path(__file__).resolve().parents[1]
COMMIT_FILE = ".hourwing-commit"
CONSOLE = {"console.html", "console.css", "console.js"}
BLOG = {
    "sitemap.xml",
    "blog/index.html", "blog/zh/index.html",
    "blog/building-hourwing-with-ai/index.html", "blog/zh/building-hourwing-with-ai/index.html",
    "blog/churn-memory/index.html", "blog/zh/churn-memory/index.html",
    "blog/storage-engines-comparison/index.html", "blog/zh/storage-engines-comparison/index.html",
    "blog/pod-rollout-new-series/index.html", "blog/zh/pod-rollout-new-series/index.html",
    "blog/when-ai-manages-ai/index.html", "blog/zh/when-ai-manages-ai/index.html",
    "blog/blog.css", "blog/blog.js",
}
ROADMAP = {"roadmap/index.html", "roadmap/roadmap.css", "roadmap/roadmap.js", "roadmap/data.json"}
RUNTIME = {
    "server.py", "remote_write.py", "live_benchmark.py", "benchmark_workload.py",
    "benchmark_queries.py", "benchmark_observability.py", "portal.html", "portal.css",
    "portal.js", "cluster-comparison.json", "cluster-comparison.js", "cluster-comparison.css",
    "index.html", "live.css", "evolution.js", "evolution.json",
}


def oid(kind, data):
    return hashlib.sha1(kind + b" " + str(len(data)).encode() + b"\0" + data).digest()


def stage_files(source, commit, stage):
    if not re.fullmatch("[0-9a-f]{40}", commit):
        raise ValueError("Expected a full Git commit SHA")
    if (source / ".git").exists():
        git = ["git", "--no-replace-objects", "-C", str(source)]
        if subprocess.check_output([*git, "rev-parse", "HEAD"]).decode().strip() != commit:
            raise ValueError("UI checkout HEAD differs from requested SHA")
        raw_commit = subprocess.check_output([*git, "cat-file", "commit", commit])
        names = subprocess.check_output([*git, "ls-tree", "-rz", "--name-only", commit])
        files = [source / os.fsdecode(name) for name in names.split(b"\0") if name]
    else:
        proof = source / COMMIT_FILE
        if proof.is_symlink() or not proof.is_file():
            raise ValueError(f"Offline archive requires {COMMIT_FILE} from the packaging checkout")
        raw_commit = proof.read_bytes()
        files = [p for p in source.rglob("*") if p != source / COMMIT_FILE and (p.is_symlink() or not p.is_dir())]
    if oid(b"commit", raw_commit).hex() != commit:
        raise ValueError("Commit proof differs from requested SHA")
    # Git tree records contain mode, basename and the raw object ID. Directories
    # sort as if their names ended in '/', and empty directories are untracked.
    trees = {source: {}}
    for path in files:
        mode = path.lstat().st_mode
        if not stat.S_ISREG(mode) or path.resolve() != path:
            raise ValueError(f"Expected a regular UI source file: {path}")
        data = path.read_bytes()
        file_mode = b"100755" if mode & stat.S_IXUSR else b"100644"
        trees.setdefault(path.parent, {})[os.fsencode(path.name)] = (file_mode, oid(b"blob", data))
        name = path.relative_to(source).as_posix()
        if name in RUNTIME or name in CONSOLE or name in BLOG or name in ROADMAP or name.startswith("brand/") or name.startswith("deploy/prometheus-ui/"):
            target = stage / name.removeprefix("deploy/")
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
    directories = {parent for path in files for parent in path.relative_to(source).parents}
    for relative in sorted(directories, key=lambda p: len(p.parts), reverse=True):
        directory = source / relative
        entries = trees[directory]
        tree = b"".join(mode + b" " + key.rstrip(b"/") + b"\0" + digest
                        for key, (mode, digest) in sorted(entries.items()))
        digest = oid(b"tree", tree)
        if directory == source:
            if raw_commit.split(b"\n", 1)[0] != b"tree " + digest.hex().encode():
                raise ValueError("UI source files differ from the requested Git tree")
        else:
            trees.setdefault(directory.parent, {})[os.fsencode(directory.name) + b"/"] = (b"40000", digest)
    if not all((stage / name).is_file() for name in RUNTIME):
        raise ValueError("UI release is missing runtime files")
    if b'href="/console/"' in (stage / "portal.html").read_bytes() or any((stage / f).exists() for f in CONSOLE):
        if not all((stage / f).is_file() for f in CONSOLE):
            raise ValueError("UI release is missing native console assets")
    if b'href="/blog/"' in (stage / "portal.html").read_bytes() or any((stage / f).exists() for f in BLOG):
        if not all((stage / f).is_file() for f in BLOG):
            raise ValueError("UI release is missing blog assets")
    if b'href="/roadmap/"' in (stage / "portal.html").read_bytes() or any((stage / f).exists() for f in ROADMAP):
        if not all((stage / f).is_file() for f in ROADMAP):
            raise ValueError("UI release is missing roadmap assets")
    if b'/brand/' in (stage / "portal.html").read_bytes():
        for bfile in ("brand/favicon.svg", "brand/favicon.ico", "brand/apple-touch-icon.png",
                      "brand/hourwing-mark.svg", "brand/hourwing-mark-light.svg", "brand/hourwing-og.png"):
            if not (stage / bfile).is_file():
                raise ValueError(f"UI release is missing brand asset: {bfile}")
    verify_bundle(stage / "prometheus-ui")


def prepare(source, commit, stage):
    if stage.exists() or stage.is_symlink():
        raise ValueError("Staging destination already exists")
    if source in stage.resolve().parents and not (source / ".git").exists():
        raise ValueError("Stage outside the extracted archive")
    with tempfile.TemporaryDirectory(dir=stage.parent) as scratch:
        verified = Path(scratch) / "release"
        verified.mkdir()
        stage_files(source, commit, verified)
        verified.rename(stage)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("commit")
    parser.add_argument("stage", type=Path, help="new directory under private scratch storage")
    parser.add_argument("--source", type=Path, default=ROOT, help="checkout or extracted archive to verify")
    args = parser.parse_args()
    try:
        prepare(args.source.resolve(), args.commit, args.stage)
    except (ValueError, OSError, subprocess.CalledProcessError) as exc:
        parser.exit(1, f"Cannot prepare UI release: {exc}\n")
