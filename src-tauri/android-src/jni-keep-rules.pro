# Keep classes and methods called from Rust via JNI reflection.
# R8 cannot trace JNI calls, so these would be stripped without explicit rules.

# Read-only WebView posture interface; JavaScript calls snapshot by name.
-keep class com.proteus.opendraft.FoldPostureBridge {
    @android.webkit.JavascriptInterface <methods>;
}

# Soft keyboard visibility for the page (OpenDraftKeyboard.isVisible), read by name.
-keep class com.proteus.opendraft.KeyboardVisibility {
    @android.webkit.JavascriptInterface <methods>;
}
# The same report below Android 11, without isVisible.
-keep class com.proteus.opendraft.KeyboardGeometry {
    @android.webkit.JavascriptInterface <methods>;
}

# FileProvider — used by android_share_file() for export share intent
-keep class androidx.core.content.FileProvider {
    public static android.net.Uri getUriForFile(android.content.Context, java.lang.String, java.io.File);
}

# Extra window activities — started by name from Rust (issue #63), so nothing
# in the Kotlin sources references them and R8 would be free to rename them.
# The manifest entries keep them too; this states the JNI dependency outright.
-keep class com.proteus.opendraft.WindowActivity* { *; }

# Play's review sheet, looked up by name from MainActivity.requestReview. Only
# the Play bundle compiles it (android-src/play/PlayReview.kt); in the APK the
# class is absent and this rule matches nothing.
-keep class com.proteus.opendraft.PlayReview {
    public static void launch(android.app.Activity);
}

# MainActivity companion object — used for file picker, export, and new-intent communication
-keep class com.proteus.opendraft.MainActivity {
    public static *** getPickedFileUri();
    public static *** setPickedFileUri(java.lang.String);
    public static *** getNewIntentUri();
    public static *** setNewIntentUri(java.lang.String);
    public static *** getExportSourcePath();
    public static *** setExportSourcePath(java.lang.String);
    public static byte[] readUriBytes(android.content.Context, java.lang.String);
    public static long uriSize(android.content.Context, java.lang.String);
    public static *** getPickedBackupFolderUri();
    public static *** setPickedBackupFolderUri(java.lang.String);
    public static java.lang.String backupWriteFile(android.content.Context, java.lang.String, java.lang.String, java.lang.String, java.lang.String);
    public static java.lang.String backupList(android.content.Context, java.lang.String);
    public static java.lang.String backupDeleteFile(android.content.Context, java.lang.String);
    public static java.lang.String backupProbeFolder(android.content.Context, java.lang.String);
    public static java.lang.String startPrintJob(android.content.Context, java.lang.String, java.lang.String);
    public static java.lang.String readClipboardHtml(android.content.Context);
    public static java.lang.String exportStagingDir(android.content.Context);
    public static java.lang.String dictationStart(android.content.Context, java.lang.String, java.lang.String);
    public static java.lang.String dictationStop(android.content.Context, java.lang.String);
    public static java.lang.String dictationPoll(android.content.Context, java.lang.String);
    public static java.lang.String ttsVoices(android.content.Context);
    public static java.lang.String ttsSpeak(android.content.Context, java.lang.String, java.lang.String, java.lang.String, java.lang.String, java.lang.String);
    public static java.lang.String ttsPoll(android.content.Context);
    public static java.lang.String ttsStop(android.content.Context);
    public static java.lang.String ttsTableReadRequest(android.content.Context, java.lang.String);
}
