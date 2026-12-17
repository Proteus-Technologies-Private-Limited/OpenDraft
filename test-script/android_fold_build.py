#!/usr/bin/env python3
"""Install the native dependencies CI adds in Tauri's generated project."""

import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WINDOW_DEPENDENCY = 'implementation("androidx.window:window-java:1.3.0")'
# What earlier versions of this script appended: Play's review library for
# every build. It is now added for the Play bundle only (below).
OLD_REVIEW_BLOCK = (
    '\n// Play in-app review.\ndependencies {\n'
    '    implementation("com.google.android.play:review:2.0.2")\n}\n'
)
# The Play bundle / GitHub APK split (issue #459). Keep identical to the
# "Configure Android dependencies" step in release.yml. A local build is the
# GitHub APK unless OPENDRAFT_PLAY_BUILD=1 is set when building.
DISTRIBUTION_BLOCK = '''
// Play bundle or GitHub APK (issue #459); see release.yml.
val playBuild = System.getenv("OPENDRAFT_PLAY_BUILD") == "1"
if (playBuild) {
    android.sourceSets.getByName("main").java.srcDir("src/play/java")
    dependencies {
        implementation("com.google.android.play:review:2.0.2")
    }
} else {
    android.packaging.jniLibs.keepDebugSymbols.clear()
}
android.dependenciesInfo.includeInApk = false
'''


def patch_window_dependency(gen: Path) -> None:
    """Add the native dependencies CI adds (the name predates the others)."""
    build = gen / "app/build.gradle.kts"
    content = build.read_text()
    # Separate blocks avoid depending on Tauri's dependency block shape.
    if WINDOW_DEPENDENCY not in content:
        content += "\n// Native fold posture (#231).\ndependencies {\n    " + WINDOW_DEPENDENCY + "\n}\n"
    content = content.replace(OLD_REVIEW_BLOCK, "")
    if "OPENDRAFT_PLAY_BUILD" not in content:
        content += DISTRIBUTION_BLOCK
    build.write_text(content)

    play_dir = gen / "app/src/play/java/com/proteus/opendraft"
    play_dir.mkdir(parents=True, exist_ok=True)
    shutil.copy2(ROOT / "src-tauri/android-src/play/PlayReview.kt", play_dir / "PlayReview.kt")


if __name__ == "__main__":
    patch_window_dependency(ROOT / "src-tauri/gen/android")
