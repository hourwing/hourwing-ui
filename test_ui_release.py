"""Offline regression checks for release provenance and fixed-host HTTP ownership."""

from pathlib import Path
import runpy
import shutil
import subprocess
import sys
import tarfile
import tempfile
import unittest
import xml.etree.ElementTree as ET
from unittest.mock import Mock

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "deploy"))
from http_scope import ACME, LIVE, check_active, check_site
from ui_release import COMMIT_FILE, prepare


class ReleaseTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.work = Path(directory.name).resolve()
        self.sha = self.git("rev-parse", "HEAD").decode().strip()
        self.stage = self.work / "stage"

    def git(self, *args):
        return subprocess.check_output(["git", "--no-replace-objects", "-C", ROOT, *args])

    def archive(self):
        proof = self.work / COMMIT_FILE
        proof.write_bytes(self.git("cat-file", "commit", self.sha))
        tar = self.work / "ui.tar.gz"
        self.git("archive", "--format=tar.gz", f"--add-file={proof}", f"--output={tar}", self.sha)
        root = self.work / "extracted"
        with tarfile.open(tar) as archive:
            archive.extractall(root)  # Generated above from the local commit.
        return root

    def test_plain_checkout_and_dirty_runtime(self):
        source = self.work / "repo"
        self.git("clone", "--local", "--quiet", "--no-hardlinks", str(ROOT), str(source))
        prepare(source, self.sha, self.stage)
        self.assertEqual((self.stage / "server.py").read_bytes(), self.git("show", self.sha + ":server.py"))
        (source / "server.py").write_text("changed\n")
        other = self.work / "other"
        with self.assertRaisesRegex(ValueError, "Git tree"):
            prepare(source, self.sha, other)
        self.assertFalse(other.exists())
        with self.assertRaisesRegex(ValueError, "HEAD"):
            prepare(source, "0" * 40, other)

    def test_archive_matches_commit_without_git_metadata(self):
        root = self.archive()
        prepare(root, self.sha, self.stage)
        if b'href="/console/"' in (root / "portal.html").read_bytes():
            for name in ("console.css", "console.html", "console.js"):
                self.assertEqual((self.stage / name).read_bytes(), (root / name).read_bytes())
        if b'href="/blog/"' in (root / "portal.html").read_bytes():
            sitemap = ET.parse(self.stage / "sitemap.xml")
            links = [node.text for node in sitemap.findall(".//{http://www.sitemaps.org/schemas/sitemap/0.9}loc")]
            expected = {"https://hourwing.com/", "https://hourwing.com/roadmap/"}
            expected.update("https://hourwing.com/" + page.parent.relative_to(root).as_posix() + "/"
                            for page in (root / "blog").rglob("index.html"))
            self.assertCountEqual(links, expected)
            for name in ("sitemap.xml", "blog/index.html", "blog/zh/index.html",
                         "blog/building-hourwing-with-ai/index.html", "blog/zh/building-hourwing-with-ai/index.html",
                         "blog/churn-memory/index.html", "blog/zh/churn-memory/index.html",
                         "blog/storage-engines-comparison/index.html", "blog/zh/storage-engines-comparison/index.html",
                         "blog/pod-rollout-new-series/index.html", "blog/zh/pod-rollout-new-series/index.html",
                         "blog/when-ai-manages-ai/index.html", "blog/zh/when-ai-manages-ai/index.html",
                         "blog/blog.css", "blog/blog.js"):
                self.assertEqual((self.stage / name).read_bytes(), (root / name).read_bytes())
        if b'href="/roadmap/"' in (root / "portal.html").read_bytes():
            for name in ("roadmap/index.html", "roadmap/roadmap.css", "roadmap/roadmap.js", "roadmap/data.json"):
                self.assertEqual((self.stage / name).read_bytes(), (root / name).read_bytes())
            import json
            roadmap = json.loads((self.stage / "roadmap/data.json").read_text(encoding="utf-8"))
            self.assertEqual(roadmap["schemaVersion"], 2)
            self.assertEqual([m["id"] for m in roadmap["milestones"]], ["m1", "m2", "m3", "m4"])
            self.assertEqual(len(roadmap["workstreams"]), 11)
            self.assertEqual(len(roadmap["taskItems"]), 16)
        for name in ("cluster-comparison.json", "cluster-comparison.js", "cluster-comparison.css"):
            self.assertEqual((self.stage / name).read_bytes(), (root / name).read_bytes())
        import json as _json
        cc = _json.loads((self.stage / "cluster-comparison.json").read_text(encoding="utf-8"))
        self.assertEqual(cc["schemaVersion"], 1)
        self.assertEqual(cc["date"], "2026-12-30")
        self.assertEqual(len(cc["visualComparisons"]), 4)
        self.assertEqual(len(cc["queries"]["rows"]), 6)
        roadmap_items = {item["id"]: item for item in roadmap["taskItems"]}
        self.assertIn(roadmap_items["cluster-comparison"]["status"], {"up_next", "in_progress", "done"})
        self.assertGreaterEqual(len(roadmap["timeline"]), 12)
        for path in self.stage.rglob("*"):
            if path.is_file():
                name = path.relative_to(self.stage).as_posix()
                original = "deploy/" + name if name.startswith("prometheus-ui/") else name
                self.assertEqual(path.read_bytes(), self.git("show", f"{self.sha}:{original}"), name)

    def test_reusing_existing_sha_checks_installed_bytes_and_symlinks(self):
        root = self.archive()
        prepare(root, self.sha, self.stage)
        installed = self.work / "installed"
        shutil.copytree(self.stage, installed)
        compare = ["bash", "-c", 'source "$1"; compare_ui_release "$2" "$3"', "test",
                   ROOT / "deploy/live-layout.sh", self.stage, installed]
        subprocess.run(compare, check=True)
        runtime = installed / "server.py"
        runtime.write_text("wrong UI revision")
        self.assertNotEqual(subprocess.run(compare, capture_output=True).returncode, 0)
        runtime.unlink()
        runtime.symlink_to(self.stage / "server.py")
        self.assertNotEqual(subprocess.run(compare, capture_output=True).returncode, 0)

    def test_mislabeled_incomplete_or_changed_archive(self):
        root = self.archive()
        with self.assertRaisesRegex(ValueError, "Commit proof"):
            prepare(root, "0" * 40, self.stage)
        for name in ["index.html", "cluster-comparison.json", "cluster-comparison.js", "cluster-comparison.css",
                     "deploy/nginx.conf.in", "deploy/prometheus-ui/favicon.svg", "server.py"]:
            path = root / name
            original = path.read_bytes()
            with self.subTest(file=name), self.assertRaisesRegex(ValueError, "Git tree"):
                path.write_bytes(original + b"!")
                prepare(root, self.sha, self.stage)
            path.write_bytes(original)
            self.assertFalse(self.stage.exists())
        for missing_cc in ("cluster-comparison.json", "cluster-comparison.js", "cluster-comparison.css"):
            target = root / missing_cc
            original = target.read_bytes()
            target.unlink()
            with self.subTest(missing=missing_cc), self.assertRaises(ValueError):
                prepare(root, self.sha, self.stage)
            target.write_bytes(original)
            self.assertFalse(self.stage.exists())
        script = root / "deploy/install-demo.sh"
        script.chmod(0o644)
        with self.assertRaisesRegex(ValueError, "Git tree"):
            prepare(root, self.sha, self.stage)
        script.chmod(0o755)
        (root / "server.py").unlink()
        with self.assertRaises(ValueError):
            prepare(root, self.sha, self.stage)
        (root / COMMIT_FILE).unlink()
        with self.assertRaisesRegex(ValueError, COMMIT_FILE):
            prepare(root, self.sha, self.stage)


class HttpScopeTest(unittest.TestCase):
    def setUp(self):
        self.config = (ROOT / "deploy/nginx.conf.in").read_text().replace("@LISTEN@", "10.0.0.2").replace(
            "@PORT@", "80").replace("@HOST@", "192.0.2.1").replace("@ORIGIN@", "http://192.0.2.1")
        self.dump = f"# configuration file {LIVE}:\n" + self.config

    def test_verifier_checks_benchmark_routes_disabled(self):
        verify = runpy.run_path(str(ROOT / "deploy/verify-http.py"))["verify_benchmark_methods"]
        for preview, host in ((True, "127.0.0.1:18080"), (False, "192.0.2.1")):
            with self.subTest(preview=preview):
                http = Mock(host=host)
                verify(http, preview)
                gets = [c for c in http.request.call_args_list if "body" not in c.kwargs and "method" not in c.kwargs]
                self.assertIn("/bench/", [c.args[0] for c in gets])
                self.assertIn("/bench/api/evolution", [c.args[0] for c in gets])
                self.assertTrue(all(c.kwargs["expect"] == 404 for c in gets))
                posts = [c for c in http.request.call_args_list if "body" in c.kwargs]
                self.assertEqual([c.kwargs["origin"] for c in posts], [None, "http://unexpected.invalid", "http://" + host])
                self.assertEqual([c.kwargs["expect"] for c in posts], [404, 404, 404])
                self.assertTrue(all(c.args == ("/bench/api/run",) and c.kwargs["body"] == "[]" for c in posts))

        refused = subprocess.run([sys.executable, "-B", ROOT / "deploy/verify-http.py", "127.0.0.1",
                                  "80", "192.0.2.1", "--live-smoke"], capture_output=True, text=True)
        self.assertEqual(refused.returncode, 2)
        self.assertIn("require the dedicated loopback preview", refused.stderr)

    def test_rendered_console_routes(self):
        preview = subprocess.check_output([ROOT / "deploy/publish-http.sh", "render-preview"], text=True)
        self.assertIn("location = /console { return 308 /console/; }", preview)
        self.assertIn(f'root "{ROOT}";\n        try_files /console.html =404;', preview)
        for asset in ("console.css", "console.js"):
            self.assertIn(f"location = /console/{asset} {{", preview)
            self.assertIn(f'alias "{ROOT}/{asset}";', preview)
        for route, rel in (
            ("/blog", "/blog/index.html"),
            ("/blog/zh", "/blog/zh/index.html"),
            ("/blog/building-hourwing-with-ai", "/blog/building-hourwing-with-ai/index.html"),
            ("/blog/zh/building-hourwing-with-ai", "/blog/zh/building-hourwing-with-ai/index.html"),
            ("/blog/churn-memory", "/blog/churn-memory/index.html"),
            ("/blog/zh/churn-memory", "/blog/zh/churn-memory/index.html"),
            ("/blog/storage-engines-comparison", "/blog/storage-engines-comparison/index.html"),
            ("/blog/zh/storage-engines-comparison", "/blog/zh/storage-engines-comparison/index.html"),
            ("/blog/pod-rollout-new-series", "/blog/pod-rollout-new-series/index.html"),
            ("/blog/zh/pod-rollout-new-series", "/blog/zh/pod-rollout-new-series/index.html"),
            ("/blog/when-ai-manages-ai", "/blog/when-ai-manages-ai/index.html"),
            ("/blog/zh/when-ai-manages-ai", "/blog/zh/when-ai-manages-ai/index.html"),
        ):
            self.assertIn(f"location = {route} {{ return 308 {route}/$is_args$args; }}", preview)
            self.assertIn(f'root "{ROOT}";\n        try_files {rel} =404;', preview)
        self.assertIn('location = /sitemap.xml {', preview)
        self.assertIn(f'alias "{ROOT}/sitemap.xml";', preview)
        for asset in ("blog.css", "blog.js"):
            self.assertIn(f"location = /blog/{asset} {{", preview)
            self.assertIn(f'alias "{ROOT}/blog/{asset}";', preview)
        self.assertIn("location = /roadmap { return 308 /roadmap/$is_args$args; }", preview)
        self.assertIn(f'root "{ROOT}";\n        try_files /roadmap/index.html =404;', preview)
        for asset in ("roadmap.css", "roadmap.js", "data.json"):
            self.assertIn(f"location = /roadmap/{asset} {{", preview)
            self.assertIn(f'alias "{ROOT}/roadmap/{asset}";', preview)
        for asset in ("cluster-comparison.css", "cluster-comparison.js", "cluster-comparison.json"):
            self.assertIn(f"location = /{asset} {{", preview)
            self.assertIn(f'alias "{ROOT}/{asset}";', preview)
        self.assertIn('location = /r/hourwing-internal/api/v1/query {\n'
                      '        if ($request_method != GET) { return 405; }', preview)
        self.assertIn('status/(?:cluster|buildinfo|', preview)
        self.assertNotIn("location = /bench", preview)
        self.assertNotIn("/bench/api/evolution", preview)

    def test_fixed_host_http_and_independent_tls_site(self):
        check_active(self.dump + "\n# configuration file /etc/nginx/preview.conf:\n"
                     "server { listen 127.0.0.1:18080; root /opt/hourwing/ui-sources/preview; }"
                     "\n# configuration file /etc/nginx/g7.conf:\n"
                     "server { listen 443 ssl; location /g7/ { proxy_pass http://127.0.0.1:13000; } }")
        check_site(self.config + f"\ninclude {ACME};")

    def test_current_and_archived_https_are_outside_transaction(self):
        for directive in ["listen 443 ssl;", "listen 10.0.0.2:443;", "ssl_certificate cert.pem;",
                          "return 301 https://$host$request_uri;", "include tls-site.conf;",
                          "server_name gateway.example;"]:
            with self.subTest(directive=directive):
                with self.assertRaises(ValueError):
                    check_active(self.dump + directive)
                with self.assertRaises(ValueError):
                    check_site(self.config + directive)

    def test_separate_gateway_using_backend_or_static_files(self):
        for shared in ["proxy_pass http://127.0.0.1:18382;", "root /opt/hourwing/ui-current;",
                       "alias /opt/hourwing/ui-releases/old/index.html;", "proxy_pass http://10.0.0.2;",
                       "proxy_pass http://localhost:18382/api/run;", "upstream ui { server 10.0.0.2:80; }"]:
            with self.subTest(shared=shared), self.assertRaises(ValueError):
                check_active(self.dump + "\n# configuration file /etc/nginx/gateway.conf:\n" + shared)
        with self.assertRaises(ValueError):
            check_active("# configuration file /etc/nginx/gateway.conf:\nlisten 443 ssl;")
