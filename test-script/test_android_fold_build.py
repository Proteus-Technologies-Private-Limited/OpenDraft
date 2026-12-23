"""Generated local/release builds must include the same native bridge."""

import importlib.util
import tempfile
import textwrap
import unittest
from pathlib import Path
from unittest.mock import patch

from android_fold_build import (
    DISTRIBUTION_BLOCK,
    OLD_REVIEW_BLOCK,
    ROOT,
    WINDOW_DEPENDENCY,
    patch_window_dependency,
)


class AndroidFoldBuild(unittest.TestCase):
    def test_generated_project_patch_is_idempotent(self):
        with tempfile.TemporaryDirectory() as temp:
            gen = Path(temp)
            build = gen / "app/build.gradle.kts"
            build.parent.mkdir()
            original = 'plugins { id("com.android.application") }\n'
            build.write_text(original)
            patch_window_dependency(gen)
            once = build.read_text()
            patch_window_dependency(gen)
            self.assertEqual(build.read_text(), once)
            self.assertTrue(once.startswith(original))
            self.assertEqual(once.count(WINDOW_DEPENDENCY), 1)
            self.assertEqual(once.count(DISTRIBUTION_BLOCK), 1)
            play_review = gen / "app/src/play/java/com/proteus/opendraft/PlayReview.kt"
            self.assertEqual(
                play_review.read_bytes(),
                (ROOT / "src-tauri/android-src/play/PlayReview.kt").read_bytes(),
            )

    def test_patch_drops_the_old_every_build_review_dependency(self):
        # Projects patched before issue #459 linked Play's library into the APK too.
        with tempfile.TemporaryDirectory() as temp:
            gen = Path(temp)
            build = gen / "app/build.gradle.kts"
            build.parent.mkdir()
            build.write_text('plugins { id("com.android.application") }\n' + OLD_REVIEW_BLOCK)
            patch_window_dependency(gen)
            patched = build.read_text()
            self.assertNotIn(OLD_REVIEW_BLOCK, patched)
            self.assertEqual(patched.count("com.google.android.play:review"), 1)
            self.assertIn("if (playBuild)", patched)

    def test_release_workflow_adds_the_same_distribution_block(self):
        # CI patches the generated project itself rather than calling the helper,
        # so the two copies have to be kept in step by hand. In the workflow the
        # block sits inside a run: script, ten spaces in.
        workflow = (ROOT / ".github/workflows/release.yml").read_text()
        self.assertIn(textwrap.indent(DISTRIBUTION_BLOCK.strip("\n"), " " * 10), workflow)
        self.assertIn("OPENDRAFT_PLAY_BUILD: \"1\"", workflow)

    def test_local_and_release_copy_bridge_with_the_other_sources(self):
        spec = importlib.util.spec_from_file_location(
            "local_android", ROOT / "test-script/patch-android-local.py"
        )
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        with tempfile.TemporaryDirectory() as temp:
            gen = Path(temp)
            java = gen / "app/src/main/java/com/proteus/opendraft"
            with patch.object(module, "GEN", gen), patch.object(module, "JAVA", java):
                module.copy_sources()
            copied = java / "FoldPostureBridge.kt"
            self.assertEqual(
                copied.read_bytes(), (module.SRC / copied.name).read_bytes()
            )
        release = (ROOT / ".github/workflows/release.yml").read_text()
        self.assertNotIn("python3 test-script/android_fold_build.py", release)
        self.assertIn(
            'cp src-tauri/android-src/FoldPostureBridge.kt "$JAVA_DIR/FoldPostureBridge.kt"',
            release,
        )
        self.assertIn(WINDOW_DEPENDENCY, release)

    def test_compile_harness_uses_the_same_dependency(self):
        build = ROOT / "test-script/android-fold/build.gradle.kts"
        self.assertIn(WINDOW_DEPENDENCY, build.read_text())


if __name__ == "__main__":
    unittest.main()
