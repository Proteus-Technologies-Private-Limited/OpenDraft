mod safe_file;
#[cfg(all(target_os = "macos", feature = "mac-updater"))]
mod mac_update;

// A normal build keeps the existing external update action.
#[cfg(not(all(target_os = "macos", feature = "mac-updater")))]
#[tauri::command]
fn stage_mac_update() -> bool {
    false
}
#[cfg(desktop)]
#[cfg(desktop)]
mod desktop_windows;
#[cfg(desktop)]
mod panel_windows;
#[cfg(desktop)]
mod window_placement;
#[cfg(target_os = "linux")]
mod linux_titlebar;
/// A themed arrow for X11 windows, where WebKit leaves it unset (#492).
#[cfg(target_os = "linux")]
mod linux_cursor;
#[cfg(target_os = "macos")]
mod macos_file;
use std::sync::Mutex;

/// The macOS menu bar's words, per interface language.
mod native_menu;
/// Platform text-to-speech for Table Read (issue #131).
mod tts;
mod dictation;
/// Installed-font lookup for the PDF exporter's fallback (desktop only; a stub on mobile).
mod system_fonts;
/// Native hinge posture for foldable iPhones (issue #231).
mod fold;
use percent_encoding::percent_decode_str;
use tauri::{Emitter, Manager};
#[cfg(desktop)]
use tauri::menu::{Menu, Submenu, PredefinedMenuItem, MenuItem};

// ── Android JNI context ──────────────────────────────────────────────────
// Everything below that talks to Android needs the JavaVM and the Activity.
//
// This used to come from `ndk_context::android_context()`. tao 0.35 (tauri
// 2.11) dropped ndk-context entirely — multi-window means several activities,
// so a single global context no longer makes sense, and tao replaced it with a
// per-activity registry. Nothing initializes ndk-context anymore, so
// `android_context()` panics *unconditionally* with "android context was not
// initialized", and `panic = "abort"` turns that into a SIGABRT that killed
// the app on every cold start.
//
// tao's replacement returns an Option instead of panicking, which is also why
// every helper here is fallible rather than guarded — there is no safe way to
// "try" a panicking call under `panic = "abort"`, since catch_unwind never
// runs.

/// The JavaVM + Activity pointers, mirroring the shape ndk-context provided so
/// the call sites below read the same as before.
#[cfg(target_os = "android")]
struct AndroidCtx {
    vm: *mut std::ffi::c_void,
    context: *mut std::ffi::c_void,
}

#[cfg(target_os = "android")]
impl AndroidCtx {
    fn vm(&self) -> *mut std::ffi::c_void {
        self.vm
    }
    fn context(&self) -> *mut std::ffi::c_void {
        self.context
    }
}

/// The main activity's JNI context, or None before one exists.
///
/// `tauri::tao` is tauri's own re-export, so this is guaranteed to be the same
/// tao instance that owns the registry — a separately declared `tao` dependency
/// could compile against a different copy and always read empty.
#[cfg(target_os = "android")]
fn android_context() -> Option<AndroidCtx> {
    let ctx = tauri::tao::platform::android::prelude::main_android_context()?;
    Some(AndroidCtx {
        vm: ctx.java_vm,
        context: ctx.context_jobject,
    })
}

/// Message for the Result-returning helpers when no activity exists yet.
#[cfg(target_os = "android")]
const NO_ANDROID_CONTEXT: &str = "Android activity is not available yet";

/// Clears a pending Java exception when it goes out of scope.
///
/// A JNI call that throws leaves the exception set on the thread, and the jni
/// crate reports it as `Error::JavaException` — so the `?` on the next line
/// returns while the exception is still pending. Nothing fails at that point.
/// ART aborts the process on the *next* JNI call made on that thread, with
/// "No pending exception expected", which is a SIGABRT with no error anywhere
/// near the code that caused it.
///
/// That is how a `SecurityException` from `ContentResolver` — a file the user
/// picked that we turned out not to be allowed to read — became a crash rather
/// than a message. Any Java-side failure on these paths does the same: a
/// revoked URI grant, a deleted file, a full disk.
///
/// Clearing on drop is what makes this reliable. The check has to cover every
/// `?` in the function, and one written at the end of the body does not: the
/// early return jumps straight over it. Declare the guard immediately after
/// attaching and every exit is covered, including the `?` that returns the
/// error being reported.
#[cfg(target_os = "android")]
struct ExceptionGuard(*mut jni::sys::JNIEnv);

#[cfg(target_os = "android")]
impl ExceptionGuard {
    fn new(env: &jni::JNIEnv) -> Self {
        Self(env.get_raw())
    }
}

#[cfg(target_os = "android")]
impl Drop for ExceptionGuard {
    fn drop(&mut self) {
        // The attachment that produced this pointer is declared before the
        // guard, and locals drop in reverse, so the thread is still attached.
        let Ok(env) = (unsafe { jni::JNIEnv::from_raw(self.0) }) else {
            return;
        };
        if env.exception_check().unwrap_or(false) {
            // describe() writes the Java stack trace to logcat, which is the
            // only place the class and message survive — clear() discards it.
            let _ = env.exception_describe();
            let _ = env.exception_clear();
        }
    }
}

// ── Android content URI reading (JNI) ────────────────────────────────────
// On Android, files opened via intents use content:// URIs. These cannot be
// read with std::fs — we must go through Android's ContentResolver via JNI.

#[derive(serde::Serialize)]
struct ContentUriResult {
    content: String,
    filename: String,
}

#[tauri::command]
fn read_content_uri(uri: String) -> Result<ContentUriResult, String> {
    #[cfg(target_os = "android")]
    {
        android_read_content_uri(&uri)
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = uri;
        Err("Content URI reading is only supported on Android".to_string())
    }
}

/// A content:// document read as raw bytes.
struct ContentUriBytes {
    bytes: Vec<u8>,
    filename: String,
}

/// `read_content_uri_bytes`'s reply: the display name's length as a big-endian
/// u16, the name in UTF-8, then the file's bytes. One raw IPC response carries
/// both, so the bytes are not serialised as a JSON array with one number per
/// byte (tens of millions of numbers for an audio file). The name is cut at a
/// character boundary if it would not fit, which no real display name reaches.
/// Read back by `contentUriReply` in frontend/src/utils/fileOps.ts.
fn frame_content_uri_bytes(filename: &str, bytes: &[u8]) -> Vec<u8> {
    let mut end = filename.len().min(u16::MAX as usize);
    while !filename.is_char_boundary(end) {
        end -= 1;
    }
    let name = &filename.as_bytes()[..end];
    let mut out = Vec::with_capacity(2 + name.len() + bytes.len());
    out.extend_from_slice(&(name.len() as u16).to_be_bytes());
    out.extend_from_slice(name);
    out.extend_from_slice(bytes);
    out
}

/// Read a picked document as bytes rather than text.
///
/// The text path decodes through a Scanner as UTF-8, which destroys anything
/// that is not text — so archive formats could not be imported on Android at
/// all. `.fadein` is a zip, and it was rejected with "compressed archives
/// cannot be opened on this platform" for exactly this reason.
#[tauri::command]
fn read_content_uri_bytes(uri: String) -> Result<tauri::ipc::Response, String> {
    content_uri_bytes(uri)
        .map(|read| tauri::ipc::Response::new(frame_content_uri_bytes(&read.filename, &read.bytes)))
}

fn content_uri_bytes(uri: String) -> Result<ContentUriBytes, String> {
    #[cfg(target_os = "android")]
    {
        android_read_content_uri_bytes(&uri)
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = uri;
        Err("Content URI reading is only supported on Android".to_string())
    }
}

/// The clipboard's HTML flavour, when the platform has one.
///
/// The clipboard plugin reads plain text only, so an Edit ▸ Paste on Android
/// lost every mark the long-press callout keeps — the callout hands the web
/// view the real clipboard, flavours and all, while the plugin hands back a
/// string. This reads `ClipData.Item.getHtmlText()`, which is the same flavour
/// the callout would have delivered (issue #102).
///
/// `Ok(None)` is the ordinary answer on a plain-text clip and everywhere that
/// is not Android; the caller falls back to plain text. Only a genuine JNI
/// failure is an `Err`.
#[tauri::command]
fn read_clipboard_html() -> Result<Option<String>, String> {
    #[cfg(target_os = "android")]
    {
        android_read_clipboard_html()
    }
    #[cfg(not(target_os = "android"))]
    {
        Ok(None)
    }
}

#[cfg(target_os = "android")]
fn android_read_clipboard_html() -> Result<Option<String>, String> {
    use jni::objects::{JObject, JString, JValue};
    use jni::JavaVM;

    let ctx = android_context().ok_or(NO_ANDROID_CONTEXT)?;
    let vm = unsafe { JavaVM::from_raw(ctx.vm().cast()) }
        .map_err(|e| format!("Failed to get JVM: {}", e))?;
    let mut env = vm.attach_current_thread()
        .map_err(|e| format!("Failed to attach JNI thread: {}", e))?;
    let _exc = ExceptionGuard::new(&env);
    let activity = unsafe { JObject::from_raw(ctx.context().cast()) };

    // In Kotlin rather than raw JNI for the same reason as readUriBytes: the
    // getSystemService cast, the null primaryClip and the empty-item case are
    // three guards that read as one line there and a dozen calls here.
    let html_obj = env.call_static_method(
        "com/proteus/opendraft/MainActivity", "readClipboardHtml",
        "(Landroid/content/Context;)Ljava/lang/String;",
        &[JValue::Object(&activity)],
    ).map_err(|e| format!("readClipboardHtml: {}", e))?
     .l().map_err(|e| format!("readClipboardHtml cast: {}", e))?;

    if html_obj.is_null() {
        return Ok(None);
    }

    let html: String = env.get_string(&JString::from(html_obj))
        .map_err(|e| format!("clipboard html to string: {}", e))?
        .into();
    Ok(if html.is_empty() { None } else { Some(html) })
}

/// Refuse a document too large to hold in memory, before reading any of it.
///
/// Both readers pull the whole file into the Java heap on the main thread, and
/// the bytes path then copies it again into Rust. A wrong pick — a video, a disk
/// image — used to be read in full until the heap ran out, and an
/// `OutOfMemoryError` thrown that way surfaces as a crash in Play Console with
/// nothing but `MessageQueue.nativePollOnce` in the trace.
///
/// A provider that does not report a size passes here; Kotlin's bounded read
/// still stops it. The limit lives in `MainActivity.MAX_READ_BYTES`.
#[cfg(target_os = "android")]
fn android_check_uri_size(
    env: &mut jni::JNIEnv,
    activity: &jni::objects::JObject,
    uri_str: &str,
    filename: &str,
) -> Result<(), String> {
    use jni::objects::{JObject, JValue};

    let uri_jobj = JObject::from(
        env.new_string(uri_str)
            .map_err(|e| format!("JNI new_string: {}", e))?,
    );
    let size = env.call_static_method(
        "com/proteus/opendraft/MainActivity", "uriSize",
        "(Landroid/content/Context;Ljava/lang/String;)J",
        &[JValue::Object(activity), JValue::Object(&uri_jobj)],
    ).map_err(|e| format!("uriSize: {}", e))?
     .j().map_err(|e| format!("uriSize cast: {}", e))?;

    const MAX_READ_BYTES: i64 = 64 * 1024 * 1024;
    if size > MAX_READ_BYTES {
        return Err(format!(
            "{} is {} MB, which is too large to open on this device (the limit is {} MB).",
            filename,
            size / (1024 * 1024),
            MAX_READ_BYTES / (1024 * 1024),
        ));
    }
    Ok(())
}

#[cfg(target_os = "android")]
fn android_read_content_uri_bytes(uri_str: &str) -> Result<ContentUriBytes, String> {
    use jni::objects::{JByteArray, JObject, JValue};
    use jni::JavaVM;

    let ctx = android_context().ok_or(NO_ANDROID_CONTEXT)?;
    let vm = unsafe { JavaVM::from_raw(ctx.vm().cast()) }
        .map_err(|e| format!("Failed to get JVM: {}", e))?;
    let mut env = vm.attach_current_thread()
        .map_err(|e| format!("Failed to attach JNI thread: {}", e))?;
    let _exc = ExceptionGuard::new(&env);
    let activity = unsafe { JObject::from_raw(ctx.context().cast()) };

    // Converted to a JObject once: the URI string is needed twice below, and
    // JObject::from consumes the JString.
    let uri_jobj = JObject::from(
        env.new_string(uri_str)
            .map_err(|e| format!("JNI new_string: {}", e))?,
    );
    let uri_obj = env.call_static_method(
        "android/net/Uri", "parse",
        "(Ljava/lang/String;)Landroid/net/Uri;",
        &[JValue::Object(&uri_jobj)],
    ).map_err(|e| format!("Uri.parse: {}", e))?
     .l().map_err(|e| format!("Uri.parse cast: {}", e))?;

    let resolver = env.call_method(
        &activity, "getContentResolver",
        "()Landroid/content/ContentResolver;", &[],
    ).map_err(|e| format!("getContentResolver: {}", e))?
     .l().map_err(|e| format!("resolver cast: {}", e))?;

    // Same filename resolution as the text path: display name, with an
    // extension recovered from the MIME type when the provider omits one —
    // the importer dispatches on extension, so a bare name would break it.
    let mut filename = android_query_display_name(&mut env, &resolver, &uri_obj)
        .unwrap_or_else(|| extract_filename_from_uri(uri_str));
    if !filename.contains('.') {
        if let Some(ext) = android_query_mime_extension(&mut env, &resolver, &uri_obj) {
            filename = format!("{}.{}", filename, ext);
        }
    }

    android_check_uri_size(&mut env, &activity, uri_str, &filename)?;

    // The read itself lives in MainActivity.readUriBytes: minSdk is 26, so
    // InputStream.readAllBytes() is unavailable and a JNI read loop would be
    // far more code than a Kotlin one-liner.
    let bytes_obj = env.call_static_method(
        "com/proteus/opendraft/MainActivity", "readUriBytes",
        "(Landroid/content/Context;Ljava/lang/String;)[B",
        &[JValue::Object(&activity), JValue::Object(&uri_jobj)],
    ).map_err(|e| format!("readUriBytes: {}", e))?
     .l().map_err(|e| format!("readUriBytes cast: {}", e))?;

    if bytes_obj.is_null() {
        return Err(format!(
            "Could not read {}. The file may have been moved or deleted, its provider \
             may be offline, or it may be too large to open on this device.",
            filename
        ));
    }

    let arr = JByteArray::from(bytes_obj);
    let bytes = env.convert_byte_array(&arr)
        .map_err(|e| format!("convert_byte_array: {}", e))?;

    eprintln!("[content-uri] Read {} bytes, filename: {}", bytes.len(), filename);
    Ok(ContentUriBytes { bytes, filename })
}

/// Overwrite a document the user picked, in place.
///
/// The Android half of open-in-place (issue #62).  A `content://` URI with a
/// persisted write grant is Android's answer to an iOS security-scoped
/// bookmark: both survive a relaunch and both name the user's real file rather
/// than a copy in the sandbox.
#[tauri::command]
fn write_content_uri(
    app: tauri::AppHandle,
    uri: String,
    contents: String,
    source_name: Option<String>,
    backup: Option<bool>,
) -> Result<(), String> {
    write_content_uri_bytes(app, uri, contents.into_bytes(), source_name, backup)
}

/// Write raw bytes to a content URI — the archive formats, which cannot go
/// through the text path without being destroyed by the UTF-8 round trip.
///
/// Another application's file is copied to `source-backups` first, unless the
/// caller says (`backup: false`) that it holds OpenDraft's own last save. An
/// `.odraft` is never copied: it is the app's own format and loses nothing.
#[tauri::command]
fn write_content_uri_bytes(
    app: tauri::AppHandle,
    uri: String,
    contents: Vec<u8>,
    source_name: Option<String>,
    backup: Option<bool>,
) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        if backup.unwrap_or(true) {
            let original = content_uri_bytes(uri.clone())?;
            let name = source_name.as_deref().unwrap_or(&original.filename);
            if safe_file::external_name(name) {
                let folder = app
                    .path()
                    .app_data_dir()
                    .map_err(|e| e.to_string())?
                    .join("source-backups");
                safe_file::backup(&folder, name, &original.bytes)?;
            }
        }
        android_write_content_uri(&uri, &contents)
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, uri, contents, source_name, backup);
        Err("Content URI writing is only supported on Android".to_string())
    }
}

#[cfg(target_os = "android")]
fn android_write_content_uri(uri_str: &str, contents: &[u8]) -> Result<(), String> {
    use jni::objects::{JObject, JValue};
    use jni::JavaVM;

    let ctx = android_context().ok_or(NO_ANDROID_CONTEXT)?;
    let vm = unsafe { JavaVM::from_raw(ctx.vm().cast()) }
        .map_err(|e| format!("Failed to get JVM: {}", e))?;
    let mut env = vm.attach_current_thread()
        .map_err(|e| format!("Failed to attach JNI thread: {}", e))?;
    let _exc = ExceptionGuard::new(&env);
    let activity = unsafe { JObject::from_raw(ctx.context().cast()) };

    let uri_jstr = env.new_string(uri_str)
        .map_err(|e| format!("JNI new_string: {}", e))?;
    let uri_obj = env.call_static_method(
        "android/net/Uri", "parse",
        "(Ljava/lang/String;)Landroid/net/Uri;",
        &[JValue::Object(&JObject::from(uri_jstr))],
    ).map_err(|e| format!("Uri.parse: {}", e))?
     .l().map_err(|e| format!("Uri.parse cast: {}", e))?;

    let resolver = env.call_method(
        &activity, "getContentResolver",
        "()Landroid/content/ContentResolver;", &[],
    ).map_err(|e| format!("getContentResolver: {}", e))?
     .l().map_err(|e| format!("resolver cast: {}", e))?;

    // Mode "wt" truncates before writing.  Plain "w" leaves any trailing bytes
    // of a longer previous version in place, which would append garbage to the
    // end of a screenplay that got shorter.
    let mode = env.new_string("wt")
        .map_err(|e| format!("JNI new_string: {}", e))?;
    let output_stream = env.call_method(
        &resolver, "openOutputStream",
        "(Landroid/net/Uri;Ljava/lang/String;)Ljava/io/OutputStream;",
        &[JValue::Object(&uri_obj), JValue::Object(&JObject::from(mode))],
    ).map_err(|e| format!("openOutputStream: {}", e))?
     .l().map_err(|e| format!("openOutputStream cast: {}", e))?;

    if output_stream.is_null() {
        return Err(
            "Could not open the file for writing. The app may have lost permission to it — \
             open it again from Files."
                .to_string(),
        );
    }

    // Write UTF-8 bytes through the stream, then flush and close.  Errors are
    // captured so the stream is always closed before returning.
    let write_result = (|| -> Result<(), String> {
        let bytes = env.byte_array_from_slice(contents)
            .map_err(|e| format!("byte_array_from_slice: {}", e))?;
        env.call_method(
            &output_stream, "write", "([B)V",
            &[JValue::Object(&JObject::from(bytes))],
        ).map_err(|e| format!("OutputStream.write: {}", e))?;
        env.call_method(&output_stream, "flush", "()V", &[])
            .map_err(|e| format!("OutputStream.flush: {}", e))?;
        Ok(())
    })();

    let _ = env.call_method(&output_stream, "close", "()V", &[]);

    // A pending Java exception would poison the next JNI call on this thread.
    if env.exception_check().unwrap_or(false) {
        let _ = env.exception_describe();
        let _ = env.exception_clear();
    }

    write_result?;
    eprintln!("[content-uri] Wrote {} bytes to {}", contents.len(), uri_str);
    Ok(())
}

#[cfg(target_os = "android")]
fn android_read_content_uri(uri_str: &str) -> Result<ContentUriResult, String> {
    use jni::objects::{JObject, JString, JValue};
    use jni::JavaVM;

    let ctx = android_context().ok_or(NO_ANDROID_CONTEXT)?;
    let vm = unsafe { JavaVM::from_raw(ctx.vm().cast()) }
        .map_err(|e| format!("Failed to get JVM: {}", e))?;
    let mut env = vm.attach_current_thread()
        .map_err(|e| format!("Failed to attach JNI thread: {}", e))?;
    let _exc = ExceptionGuard::new(&env);
    let activity = unsafe { JObject::from_raw(ctx.context().cast()) };

    // Parse URI string → android.net.Uri
    let uri_jstr = env.new_string(uri_str)
        .map_err(|e| format!("JNI new_string: {}", e))?;
    let uri_obj = env.call_static_method(
        "android/net/Uri", "parse",
        "(Ljava/lang/String;)Landroid/net/Uri;",
        &[JValue::Object(&JObject::from(uri_jstr))],
    ).map_err(|e| format!("Uri.parse: {}", e))?
     .l().map_err(|e| format!("Uri.parse cast: {}", e))?;

    // Get ContentResolver
    let resolver = env.call_method(
        &activity, "getContentResolver",
        "()Landroid/content/ContentResolver;", &[],
    ).map_err(|e| format!("getContentResolver: {}", e))?
     .l().map_err(|e| format!("resolver cast: {}", e))?;

    // ── Query display name via Cursor ────────────────────────────────
    let mut filename = android_query_display_name(&mut env, &resolver, &uri_obj)
        .unwrap_or_else(|| extract_filename_from_uri(uri_str));

    // If display name has no file extension, query MIME type and append one.
    // Some Android content providers return display names without extensions.
    if !filename.contains('.') {
        if let Some(ext) = android_query_mime_extension(&mut env, &resolver, &uri_obj) {
            filename = format!("{}.{}", filename, ext);
            eprintln!("[content-uri] Added extension from MIME: {}", filename);
        }
    }

    android_check_uri_size(&mut env, &activity, uri_str, &filename)?;

    // ── Read content via InputStream + Scanner ───────────────────────
    let input_stream = env.call_method(
        &resolver, "openInputStream",
        "(Landroid/net/Uri;)Ljava/io/InputStream;",
        &[JValue::Object(&uri_obj)],
    ).map_err(|e| format!("openInputStream: {}", e))?
     .l().map_err(|e| format!("openInputStream cast: {}", e))?;

    if input_stream.is_null() {
        return Err("ContentResolver.openInputStream returned null".to_string());
    }

    // Scanner(inputStream).useDelimiter("\\A").next() reads the entire stream
    let scanner = env.new_object(
        "java/util/Scanner",
        "(Ljava/io/InputStream;)V",
        &[JValue::Object(&input_stream)],
    ).map_err(|e| format!("new Scanner: {}", e))?;

    let delim = env.new_string("\\A")
        .map_err(|e| format!("delim string: {}", e))?;
    let _ = env.call_method(
        &scanner, "useDelimiter",
        "(Ljava/lang/String;)Ljava/util/Scanner;",
        &[JValue::Object(&JObject::from(delim))],
    ).map_err(|e| format!("useDelimiter: {}", e))?;

    let has_next = env.call_method(&scanner, "hasNext", "()Z", &[])
        .map_err(|e| format!("hasNext: {}", e))?
        .z().map_err(|e| format!("hasNext cast: {}", e))?;

    let content = if has_next {
        let result_obj = env.call_method(&scanner, "next", "()Ljava/lang/String;", &[])
            .map_err(|e| format!("next: {}", e))?
            .l().map_err(|e| format!("next cast: {}", e))?;
        let jstr: JString = result_obj.into();
        let java_str = env.get_string(&jstr)
            .map_err(|e| format!("get_string: {}", e))?;
        java_str.to_string_lossy().into_owned()
    } else {
        String::new()
    };

    let _ = env.call_method(&scanner, "close", "()V", &[]);

    eprintln!("[content-uri] Read {} chars, filename: {}", content.len(), filename);
    Ok(ContentUriResult { content, filename })
}

#[cfg(target_os = "android")]
fn android_query_display_name(
    env: &mut jni::JNIEnv,
    resolver: &jni::objects::JObject,
    uri: &jni::objects::JObject,
) -> Option<String> {
    use jni::objects::{JObject, JValue};

    // This one matters more than most. `query()` below is what threw the
    // SecurityException behind the SIGABRT reported from a vivo on 0.23.0 —
    // a picked `content://` URI that turned out to belong to the contacts
    // provider. Every failure here is an `.ok()?`, which discards the error
    // and returns None with the exception still pending, so the caller
    // carried on to `openInputStream` and aborted there instead.
    let _exc = ExceptionGuard::new(&*env);

    // Create projection array: ["_display_name"]
    let col_name = env.new_string("_display_name").ok()?;
    let string_class = env.find_class("java/lang/String").ok()?;
    let projection = env.new_object_array(1, &string_class, &JObject::from(col_name)).ok()?;

    // query(uri, projection, null, null, null)
    let cursor = env.call_method(
        resolver, "query",
        "(Landroid/net/Uri;[Ljava/lang/String;Ljava/lang/String;[Ljava/lang/String;Ljava/lang/String;)Landroid/database/Cursor;",
        &[
            JValue::Object(uri),
            JValue::Object(&JObject::from(projection)),
            JValue::Object(&JObject::null()),
            JValue::Object(&JObject::null()),
            JValue::Object(&JObject::null()),
        ],
    ).ok()?.l().ok()?;

    if cursor.is_null() { return None; }

    let has_first = env.call_method(&cursor, "moveToFirst", "()Z", &[])
        .ok()?.z().ok()?;
    if !has_first {
        let _ = env.call_method(&cursor, "close", "()V", &[]);
        return None;
    }

    let name_obj = env.call_method(
        &cursor, "getString", "(I)Ljava/lang/String;",
        &[JValue::Int(0)],
    ).ok()?.l().ok()?;
    let _ = env.call_method(&cursor, "close", "()V", &[]);

    if name_obj.is_null() { return None; }

    let name_jstr: jni::objects::JString = name_obj.into();
    let java_str = env.get_string(&name_jstr).ok()?;
    let result = java_str.to_string_lossy().into_owned();
    if result.is_empty() { None } else { Some(result) }
}

/// Query the MIME type from ContentResolver and map it to a file extension.
/// Returns None if the MIME type can't be determined or doesn't map to a known extension.
#[cfg(target_os = "android")]
fn android_query_mime_extension(
    env: &mut jni::JNIEnv,
    resolver: &jni::objects::JObject,
    uri: &jni::objects::JObject,
) -> Option<String> {
    use jni::objects::{JObject, JValue};

    // Same shape as the display-name query: every exit is an `.ok()?` that
    // leaves a throw pending for whoever calls JNI next.
    let _exc = ExceptionGuard::new(&*env);

    // resolver.getType(uri) → String (MIME type)
    let mime_obj = env.call_method(
        resolver, "getType",
        "(Landroid/net/Uri;)Ljava/lang/String;",
        &[JValue::Object(uri)],
    ).ok()?.l().ok()?;

    if mime_obj.is_null() { return None; }

    let jstr: jni::objects::JString = mime_obj.into();
    let mime = env.get_string(&jstr).ok()?.to_string_lossy().into_owned();
    eprintln!("[content-uri] MIME type: {}", mime);

    // Map common MIME types to file extensions
    match mime.as_str() {
        "application/xml" | "text/xml" => Some("fdx".to_string()),
        "application/json" => Some("odraft".to_string()),
        "text/plain" => Some("txt".to_string()),
        "text/fountain" => Some("fountain".to_string()),
        "application/pdf" => Some("pdf".to_string()),
        _ => {
            // Try the sub-type as extension (e.g. "application/fdx" → "fdx")
            mime.rsplit('/').next().map(|s| s.to_string())
        }
    }
}

/// Read the data URI from the Android Activity's launching intent.
/// Called during setup to detect file-association cold starts on Android.
#[cfg(target_os = "android")]
fn android_get_intent_data() -> Option<String> {
    use jni::objects::JObject;
    use jni::JavaVM;

    // ndk_context::android_context() panics with "android context was not
    // initialized" if tao's Android glue has not registered the JNI VM yet.
    //
    // There is deliberately NO catch_unwind here. `[profile.release]` sets
    // `panic = "abort"`, so a panic aborts the process before any unwinding
    // happens and catch_unwind never gets to run — a guard here reads as
    // protection while providing none, which is worse than no guard at all.
    // The only real fix is not to call this before the context exists, so
    // every caller must run after the webview is up. See
    // `resolve_android_pending_file`.
    let ctx = android_context()?;
    let vm = unsafe { JavaVM::from_raw(ctx.vm().cast()) }.ok()?;
    let mut env = vm.attach_current_thread().ok()?;
    let _exc = ExceptionGuard::new(&env);
    let activity = unsafe { JObject::from_raw(ctx.context().cast()) };

    // activity.getIntent()
    let intent = env.call_method(&activity, "getIntent", "()Landroid/content/Intent;", &[])
        .ok()?.l().ok()?;
    if intent.is_null() { return None; }

    // intent.getData()
    let data = env.call_method(&intent, "getData", "()Landroid/net/Uri;", &[])
        .ok()?.l().ok()?;
    if data.is_null() { return None; }

    // uri.toString()
    let uri_obj = env.call_method(&data, "toString", "()Ljava/lang/String;", &[])
        .ok()?.l().ok()?;
    if uri_obj.is_null() { return None; }

    let jstr: jni::objects::JString = uri_obj.into();
    let java_str = env.get_string(&jstr).ok()?;
    let uri_string = java_str.to_string_lossy().into_owned();

    if uri_string.is_empty() { return None; }
    eprintln!("[file-assoc] Android intent data URI: {}", uri_string);
    Some(uri_string)
}

/// Extract a filename from a content:// URI string as fallback.
#[cfg(target_os = "android")]
fn extract_filename_from_uri(uri: &str) -> String {
    // Try to get the last path segment that looks like a filename
    if let Some(path) = uri.split('?').next() {
        if let Some(segment) = path.rsplit('/').next() {
            let decoded = percent_decode_str(segment).decode_utf8_lossy().to_string();
            if decoded.contains('.') {
                return decoded;
            }
        }
    }
    "Untitled.fdx".to_string()
}

// ── Android share sheet ──────────────────────────────────────────────────
// On Android, the Tauri save dialog doesn't work reliably (similar to iOS).
// Instead, we write to the cache directory and present an Android share
// intent so the user can save to Files, share via any app, etc.

/// Where an export or a print job stages its file before Android takes over.
///
/// Not `std::env::temp_dir()`, which is what this used to be: Android sets no
/// TMPDIR, so that resolves to the `/data/local/tmp` fallback Rust compiles in
/// — a directory owned by the shell user and closed to every app. Exporting or
/// printing anything failed on the staging write with "Permission denied (os
/// error 13)", with no permission available to ask for (issue #125).
/// MainActivity hands back the app's own cache directory instead, which needs
/// none.
#[cfg(target_os = "android")]
fn android_staging_path(filename: &str) -> Result<std::path::PathBuf, String> {
    let dir = android_static_call("exportStagingDir", &[])?
        .ok_or("Could not open a place to write the file")?;
    // Only the last segment is ours to name: a filename carrying separators
    // would otherwise land outside the directory we just asked for.
    let name = filename.rsplit('/').next().unwrap_or(filename);
    Ok(std::path::Path::new(&dir).join(name))
}

/// Android export: write file to cache, then present a "Save As" document picker
/// via ACTION_CREATE_DOCUMENT.  The user picks a location and Android copies the
/// content from our temp file to the chosen URI via ContentResolver.
///
/// Falls back to ACTION_SEND share sheet if CREATE_DOCUMENT fails (e.g. no
/// document provider is available on the device).
#[cfg(target_os = "android")]
fn android_share_file(file_path: &str, mime_type: &str) -> Result<(), String> {
    use jni::objects::{JObject, JValue};
    use jni::JavaVM;

    let ctx = android_context().ok_or(NO_ANDROID_CONTEXT)?;
    let vm = unsafe { JavaVM::from_raw(ctx.vm().cast()) }
        .map_err(|e| format!("Failed to get JVM: {}", e))?;
    let mut env = vm.attach_current_thread()
        .map_err(|e| format!("Failed to attach JNI thread: {}", e))?;
    let _exc = ExceptionGuard::new(&env);
    let activity = unsafe { JObject::from_raw(ctx.context().cast()) };

    // Store the temp file path so onActivityResult can copy it to the user's chosen location
    let path_jstr = env.new_string(file_path)
        .map_err(|e| format!("JNI new_string: {}", e))?;
    env.call_static_method(
        "com/proteus/opendraft/MainActivity",
        "setExportSourcePath",
        "(Ljava/lang/String;)V",
        &[JValue::Object(&JObject::from(path_jstr))],
    ).map_err(|e| format!("setExportSourcePath: {}", e))?;

    // Extract filename from path
    let filename = file_path.rsplit('/').next().unwrap_or("export");

    // Create Intent(ACTION_CREATE_DOCUMENT) — Android's native "Save As" dialog
    let action_str = env.new_string("android.intent.action.CREATE_DOCUMENT")
        .map_err(|e| format!("JNI new_string: {}", e))?;
    let intent = env.new_object("android/content/Intent", "(Ljava/lang/String;)V",
        &[JValue::Object(&JObject::from(action_str))])
        .map_err(|e| format!("new Intent: {}", e))?;

    // intent.addCategory(CATEGORY_OPENABLE)
    let cat_str = env.new_string("android.intent.category.OPENABLE")
        .map_err(|e| format!("JNI new_string: {}", e))?;
    let _ = env.call_method(&intent, "addCategory",
        "(Ljava/lang/String;)Landroid/content/Intent;",
        &[JValue::Object(&JObject::from(cat_str))])
        .map_err(|e| format!("addCategory: {}", e))?;

    // intent.setType(mimeType)
    let mime = env.new_string(mime_type)
        .map_err(|e| format!("JNI new_string: {}", e))?;
    let _ = env.call_method(&intent, "setType",
        "(Ljava/lang/String;)Landroid/content/Intent;",
        &[JValue::Object(&JObject::from(mime))])
        .map_err(|e| format!("setType: {}", e))?;

    // intent.putExtra(EXTRA_TITLE, filename) — suggested filename
    let extra_title = env.new_string("android.intent.extra.TITLE")
        .map_err(|e| format!("JNI new_string: {}", e))?;
    let filename_jstr = env.new_string(filename)
        .map_err(|e| format!("JNI new_string: {}", e))?;
    let _ = env.call_method(&intent, "putExtra",
        "(Ljava/lang/String;Ljava/lang/String;)Landroid/content/Intent;",
        &[
            JValue::Object(&JObject::from(extra_title)),
            JValue::Object(&JObject::from(filename_jstr)),
        ])
        .map_err(|e| format!("putExtra TITLE: {}", e))?;

    // activity.startActivityForResult(intent, EXPORT_FILE_REQUEST=43)
    env.call_method(&activity, "startActivityForResult",
        "(Landroid/content/Intent;I)V",
        &[JValue::Object(&intent), JValue::Int(43)])
        .map_err(|e| format!("startActivityForResult: {}", e))?;

    eprintln!("[export] Launched save-as picker for {}", filename);
    Ok(())
}

#[tauri::command]
fn android_save_and_share(filename: String, contents: String) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        let path = android_staging_path(&filename)?;
        std::fs::write(&path, &contents)
            .map_err(|e| format!("Failed to write temp file: {}", e))?;
        // Use application/octet-stream so Android's save-as dialog
        // preserves the exact filename without appending an extension
        android_share_file(&path.to_string_lossy(), "application/octet-stream")
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (filename, contents);
        Err("This command is only available on Android".to_string())
    }
}

#[tauri::command]
fn android_save_and_share_binary(filename: String, contents: Vec<u8>) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        let path = android_staging_path(&filename)?;
        std::fs::write(&path, &contents)
            .map_err(|e| format!("Failed to write temp file: {}", e))?;
        let mime = if filename.ends_with(".pdf") { "application/pdf" } else { "application/octet-stream" };
        android_share_file(&path.to_string_lossy(), mime)
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (filename, contents);
        Err("This command is only available on Android".to_string())
    }
}

// ── Android native file picker ──────────────────────────────────────────
// Launches ACTION_OPEN_DOCUMENT intent so the user can pick a file.
// The result is captured by MainActivity.onActivityResult() and stored in
// a static companion field, then retrieved by android_get_picked_file().

/// Android: print the script through the system print dialog.
///
/// Android's WebView never implemented `window.print()`, so Print was a menu
/// item that silently did nothing. PrintManager is the platform's print path
/// and it takes a document, so the frontend renders the same PDF it would have
/// exported and sends the bytes here.
///
/// The temp file outlives this call deliberately: the spooler reads it while
/// the writer is still choosing a printer, and it is written into the cache
/// directory that Android reclaims on its own — the same arrangement export
/// already relies on.
#[tauri::command]
fn android_print_pdf(filename: String, contents: Vec<u8>) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        let path = android_staging_path(&filename)?;
        std::fs::write(&path, &contents)
            .map_err(|e| format!("Failed to write the file to print: {}", e))?;

        // What the writer sees named in the Android print queue.
        let job_name = filename.rsplit('/').next().unwrap_or(&filename);
        let job_name = job_name.strip_suffix(".pdf").unwrap_or(job_name);
        let job_name = if job_name.is_empty() { "OpenDraft" } else { job_name };

        match android_static_call("startPrintJob", &[&path.to_string_lossy(), job_name])? {
            // startPrintJob reports trouble by returning a message; null is the
            // print dialog on its way up.
            Some(message) => Err(message),
            None => Ok(()),
        }
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (filename, contents);
        Err("This command is only available on Android".to_string())
    }
}

#[tauri::command]
fn android_pick_file() -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        use jni::objects::{JObject, JValue};
        use jni::JavaVM;

        let ctx = android_context().ok_or(NO_ANDROID_CONTEXT)?;
        let vm = unsafe { JavaVM::from_raw(ctx.vm().cast()) }
            .map_err(|e| format!("Failed to get JVM: {}", e))?;
        let mut env = vm.attach_current_thread()
            .map_err(|e| format!("Failed to attach JNI thread: {}", e))?;
        let _exc = ExceptionGuard::new(&env);
        let activity = unsafe { JObject::from_raw(ctx.context().cast()) };

        // Clear any previous picked file URI
        let null_obj = JObject::null();
        let _ = env.call_static_method(
            "com/proteus/opendraft/MainActivity",
            "setPickedFileUri",
            "(Ljava/lang/String;)V",
            &[JValue::Object(&null_obj)],
        );

        // Create Intent(ACTION_OPEN_DOCUMENT)
        let action_str = env.new_string("android.intent.action.OPEN_DOCUMENT")
            .map_err(|e| format!("JNI new_string: {}", e))?;
        let intent = env.new_object(
            "android/content/Intent",
            "(Ljava/lang/String;)V",
            &[JValue::Object(&JObject::from(action_str))],
        ).map_err(|e| format!("new Intent: {}", e))?;

        // intent.addCategory(CATEGORY_OPENABLE)
        let cat_str = env.new_string("android.intent.category.OPENABLE")
            .map_err(|e| format!("JNI new_string: {}", e))?;
        let _ = env.call_method(
            &intent, "addCategory",
            "(Ljava/lang/String;)Landroid/content/Intent;",
            &[JValue::Object(&JObject::from(cat_str))],
        ).map_err(|e| format!("addCategory: {}", e))?;

        // intent.setType("*/*") — accept all file types
        let mime_str = env.new_string("*/*")
            .map_err(|e| format!("JNI new_string: {}", e))?;
        let _ = env.call_method(
            &intent, "setType",
            "(Ljava/lang/String;)Landroid/content/Intent;",
            &[JValue::Object(&JObject::from(mime_str))],
        ).map_err(|e| format!("setType: {}", e))?;

        // Ask for durable read+write on whatever the user picks, so the same
        // document can be edited in place and saved back to — including after
        // a relaunch (issue #62's Android half).  MainActivity turns this into
        // a persisted grant via takePersistableUriPermission(); without the
        // flags here that call has nothing to persist.
        //   FLAG_GRANT_READ_URI_PERMISSION        = 0x00000001
        //   FLAG_GRANT_WRITE_URI_PERMISSION       = 0x00000002
        //   FLAG_GRANT_PERSISTABLE_URI_PERMISSION = 0x00000040
        let _ = env.call_method(
            &intent, "addFlags",
            "(I)Landroid/content/Intent;",
            &[JValue::Int(0x01 | 0x02 | 0x40)],
        ).map_err(|e| format!("addFlags: {}", e))?;

        // activity.startActivityForResult(intent, PICK_FILE_REQUEST=42)
        env.call_method(
            &activity, "startActivityForResult",
            "(Landroid/content/Intent;I)V",
            &[JValue::Object(&intent), JValue::Int(42)],
        ).map_err(|e| format!("startActivityForResult: {}", e))?;

        eprintln!("[file-picker] Launched document picker");
        Ok(())
    }
    #[cfg(not(target_os = "android"))]
    {
        Err("This command is only available on Android".to_string())
    }
}

/// Read and clear the picked file URI from the Activity's companion object.
/// Returns the content URI string, empty string if cancelled, or None if
/// the picker hasn't returned yet.
#[tauri::command]
fn android_get_picked_file() -> Option<String> {
    #[cfg(target_os = "android")]
    {
        android_read_and_clear_companion_field("getPickedFileUri", "setPickedFileUri")
    }
    #[cfg(not(target_os = "android"))]
    {
        None
    }
}

/// Check for a new intent URI from a warm-start "Open with" action.
/// Reads and clears newIntentUri from the Activity companion object,
/// and updates the PendingFile state so get_opened_file stays in sync.
#[tauri::command]
fn android_check_new_intent(state: tauri::State<PendingFile>) -> Option<String> {
    #[cfg(target_os = "android")]
    {
        let uri = android_read_and_clear_companion_field("getNewIntentUri", "setNewIntentUri");
        if let Some(ref u) = uri {
            eprintln!("[file-assoc] New intent detected: {}", u);
            // Update PendingFile so get_opened_file returns this URI
            *state.0.lock().unwrap() = Some(u.clone());
        }
        uri
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = state;
        None
    }
}

/// Helper: read a String? from a static getter on MainActivity and clear it via the setter.
#[cfg(target_os = "android")]
fn android_read_and_clear_companion_field(getter: &str, setter: &str) -> Option<String> {
    use jni::objects::{JObject, JString, JValue};
    use jni::JavaVM;

    let ctx = android_context()?;
    let vm = unsafe { JavaVM::from_raw(ctx.vm().cast()) }.ok()?;
    let mut env = vm.attach_current_thread().ok()?;
    let _exc = ExceptionGuard::new(&env);

    let result = env.call_static_method(
        "com/proteus/opendraft/MainActivity",
        getter,
        "()Ljava/lang/String;",
        &[],
    ).ok()?.l().ok()?;

    if result.is_null() {
        return None;
    }

    let jstr: JString = result.into();
    let value = env.get_string(&jstr).ok()?.to_string_lossy().into_owned();

    // Clear the field
    let null_obj = JObject::null();
    let _ = env.call_static_method(
        "com/proteus/opendraft/MainActivity",
        setter,
        "(Ljava/lang/String;)V",
        &[JValue::Object(&null_obj)],
    );

    // Return Some even for empty string (signals cancellation for file picker)
    Some(value)
}

// ── iOS file helpers (Objective-C FFI) ────────────────────────────────────
// On iOS, files from the Files app or document picker require security-scoped
// URL access. These functions are defined in FileHelpers.m and linked into
// the iOS binary automatically via XcodeGen.

#[cfg(target_os = "ios")]
extern "C" {
    fn ios_present_share_sheet(file_path: *const std::ffi::c_char);
    fn ios_read_text_file(path: *const std::ffi::c_char) -> *mut std::ffi::c_char;
    fn ios_read_binary_file(path: *const std::ffi::c_char, out_len: *mut usize) -> *mut u8;
    fn ios_free_string(ptr: *mut std::ffi::c_char);
    fn ios_free_bytes(ptr: *mut u8);
    fn ios_copy_file_scoped(src: *const std::ffi::c_char, dst: *const std::ffi::c_char) -> i32;
    fn ios_pick_document();
    fn ios_get_picked_document() -> *mut std::ffi::c_char;
    fn ios_read_bookmarked_file(bookmark: *const std::ffi::c_char) -> *mut std::ffi::c_char;
    fn ios_read_bookmarked_bytes(
        bookmark: *const std::ffi::c_char,
        out_len: *mut usize,
    ) -> *mut u8;
    fn ios_write_bookmarked_bytes(
        bookmark: *const std::ffi::c_char,
        bytes: *const u8,
        len: usize,
    ) -> i32;
    fn ios_write_bookmarked_file(
        bookmark: *const std::ffi::c_char,
        contents: *const std::ffi::c_char,
    ) -> i32;
    fn ios_pick_folder();
    fn ios_folder_write(
        bookmark: *const std::ffi::c_char,
        relative: *const std::ffi::c_char,
        contents: *const std::ffi::c_char,
    ) -> i32;
    fn ios_folder_list(bookmark: *const std::ffi::c_char) -> *mut std::ffi::c_char;
    fn ios_folder_read(
        bookmark: *const std::ffi::c_char,
        relative: *const std::ffi::c_char,
    ) -> *mut std::ffi::c_char;
    fn ios_folder_delete(
        bookmark: *const std::ffi::c_char,
        relative: *const std::ffi::c_char,
    ) -> i32;
    fn ios_folder_probe(bookmark: *const std::ffi::c_char) -> *mut std::ffi::c_char;
    fn ios_take_launch_file() -> *mut std::ffi::c_char;
    fn ios_discard_empty_scene();
    fn ios_activate_other_scene() -> i32;
    fn ios_connected_scene_ids() -> *mut std::ffi::c_char;
    fn ios_activate_scene_id(identifier: *const std::ffi::c_char) -> i32;
    fn ios_request_review() -> i32;
}

/// Ask the platform for its own rating sheet (StoreKit on iOS, Play's in-app
/// review on Android). Returns whether a request was made — the platform still
/// decides whether anything is shown, so `true` is not "the sheet appeared".
/// Every other platform answers `false`: those builds have no store to rate in.
#[tauri::command]
fn request_store_review() -> Result<bool, String> {
    #[cfg(target_os = "ios")]
    {
        // 0 when nothing was asked: the app is behind another one, or a share
        // sheet still covers it.
        Ok(unsafe { ios_request_review() } != 0)
    }
    #[cfg(target_os = "android")]
    {
        android_static_call("requestReview", &[]).map(|reply| reply.is_some())
    }
    #[cfg(not(any(target_os = "ios", target_os = "android")))]
    {
        Ok(false)
    }
}

/// Take ownership of a string returned by the Objective-C helpers.
///
/// Every one of them hands back a `strdup`'d buffer that the caller owns, so
/// the free has to happen on this side; forgetting it leaks once per call.
#[cfg(target_os = "ios")]
unsafe fn take_ios_string(ptr: *mut std::ffi::c_char) -> Option<String> {
    if ptr.is_null() {
        return None;
    }
    let owned = std::ffi::CStr::from_ptr(ptr).to_string_lossy().into_owned();
    ios_free_string(ptr);
    Some(owned)
}

// ── iOS open-in-place commands ────────────────────────────────────────────
// Editing a screenplay where it lives — in Files, iCloud Drive or Dropbox —
// rather than importing a copy and exporting a new one (issue #62).
//
// The document is identified by a security-scoped bookmark rather than a path:
// a path from the picker is only readable while its scope grant is held, and
// the grant does not survive a relaunch.  A bookmark does, which is what makes
// "open on iPad, save, open again tomorrow" work.

/// Outcome of a document pick.
///
/// A tagged enum rather than `Option<Option<_>>`: serde renders both `None`
/// and `Some(None)` as JSON `null`, which would make "the picker is still
/// open" indistinguishable from "the user cancelled" and leave the frontend
/// polling forever.
#[derive(serde::Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
// Off iOS nothing constructs these — the command still has to name the type in
// its signature, so the enum stays compiled in and the variants read as dead.
#[cfg_attr(not(target_os = "ios"), allow(dead_code))]
enum DocumentPickResult {
    /// The picker is still on screen.
    Pending,
    Cancelled,
    Picked {
        /// Base64 security-scoped bookmark — the document's durable identity.
        bookmark: String,
        /// File name, for the title bar and to decide which parser to use.
        name: String,
    },
}

/// Present the iOS document picker.  Returns immediately; the frontend polls
/// `ios_get_picked_document` for the result, as it does for Android's picker.
#[tauri::command]
fn ios_start_document_pick() -> Result<(), String> {
    #[cfg(target_os = "ios")]
    {
        unsafe { ios_pick_document() };
        Ok(())
    }
    #[cfg(not(target_os = "ios"))]
    {
        Err("This command is only available on iOS".to_string())
    }
}

/// Poll for the picker's outcome. See {@link DocumentPickResult}.
#[tauri::command]
fn ios_poll_document_pick() -> Result<DocumentPickResult, String> {
    #[cfg(target_os = "ios")]
    {
        let raw = match unsafe { take_ios_string(ios_get_picked_document()) } {
            None => return Ok(DocumentPickResult::Pending),
            Some(s) => s,
        };
        if raw.is_empty() {
            return Ok(DocumentPickResult::Cancelled);
        }
        // "<base64 bookmark>\n<filename>" — base64 never contains a newline, so
        // splitting once keeps a name containing one intact.
        match raw.split_once('\n') {
            Some((bookmark, name)) => Ok(DocumentPickResult::Picked {
                bookmark: bookmark.to_string(),
                name: name.to_string(),
            }),
            None => Err("Malformed picker result".to_string()),
        }
    }
    #[cfg(not(target_os = "ios"))]
    {
        Err("This command is only available on iOS".to_string())
    }
}

/// Read the text of a bookmarked document.
#[tauri::command]
fn ios_read_in_place(bookmark: String) -> Result<String, String> {
    #[cfg(target_os = "ios")]
    {
        let c_bookmark = std::ffi::CString::new(bookmark.as_bytes())
            .map_err(|_| "Invalid bookmark".to_string())?;
        unsafe { take_ios_string(ios_read_bookmarked_file(c_bookmark.as_ptr())) }.ok_or_else(|| {
            "Could not open the file. It may have been moved, renamed, or deleted, \
             or its provider (such as Dropbox) may be offline."
                .to_string()
        })
    }
    #[cfg(not(target_os = "ios"))]
    {
        let _ = bookmark;
        Err("This command is only available on iOS".to_string())
    }
}

/// Read a bookmarked document as raw bytes.
///
/// The archive formats — .fadein above all — are zip containers, and reading
/// one through the text path returns nothing at all, which is what made picking
/// a .fadein report that the file had been moved or deleted.
#[tauri::command]
fn ios_read_in_place_bytes(bookmark: String) -> Result<Vec<u8>, String> {
    #[cfg(target_os = "ios")]
    {
        let c_bookmark = std::ffi::CString::new(bookmark.as_bytes())
            .map_err(|_| "Invalid bookmark".to_string())?;
        let mut len: usize = 0;
        let ptr = unsafe { ios_read_bookmarked_bytes(c_bookmark.as_ptr(), &mut len) };
        if ptr.is_null() {
            return Err("Could not open the file. It may have been moved, renamed, or deleted,                         or its provider (such as Dropbox) may be offline."
                .to_string());
        }
        let bytes = unsafe { std::slice::from_raw_parts(ptr, len) }.to_vec();
        unsafe { ios_free_bytes(ptr) };
        Ok(bytes)
    }
    #[cfg(not(target_os = "ios"))]
    {
        let _ = bookmark;
        Err("This command is only available on iOS".to_string())
    }
}

/// Write raw bytes back to a bookmarked document, replacing its contents.
#[tauri::command]
fn ios_write_in_place_bytes(
    app: tauri::AppHandle,
    bookmark: String,
    contents: Vec<u8>,
    source_name: Option<String>,
    backup: Option<bool>,
) -> Result<(), String> {
    #[cfg(target_os = "ios")]
    {
        // Same rule as Android: back up another application's file unless the
        // caller knows it holds OpenDraft's own last save. A file whose name is
        // unknown is backed up, to be safe.
        let external = source_name.as_deref().map_or(true, safe_file::external_name);
        if backup.unwrap_or(true) && external {
            let original = ios_read_in_place_bytes(bookmark.clone())?;
            let folder = app
                .path()
                .app_data_dir()
                .map_err(|e| e.to_string())?
                .join("source-backups");
            safe_file::backup(
                &folder,
                source_name.as_deref().unwrap_or("ios-source.original"),
                &original,
            )?;
        }
        let c_bookmark = std::ffi::CString::new(bookmark.as_bytes())
            .map_err(|_| "Invalid bookmark".to_string())?;
        let ok = unsafe {
            ios_write_bookmarked_bytes(c_bookmark.as_ptr(), contents.as_ptr(), contents.len())
        };
        if ok == 1 {
            Ok(())
        } else {
            Err("Could not save to the original file. It may have been moved, renamed, \
                 or deleted, or its provider (such as Dropbox) may be offline."
                .to_string())
        }
    }
    #[cfg(not(target_os = "ios"))]
    {
        let _ = (app, bookmark, contents, source_name, backup);
        Err("This command is only available on iOS".to_string())
    }
}

/// Write text back to a bookmarked document, replacing its contents.
#[tauri::command]
fn ios_write_in_place(
    app: tauri::AppHandle,
    bookmark: String,
    contents: String,
    source_name: Option<String>,
    backup: Option<bool>,
) -> Result<(), String> {
    ios_write_in_place_bytes(app, bookmark, contents.into_bytes(), source_name, backup)
}

// ── iOS export commands ──────────────────────────────────────────────────
// On iOS, the native save dialog doesn't work reliably (files end up 0 bytes).
// Instead, we write to a temp file and present the iOS share sheet so the user
// can save to Files, AirDrop, etc.

#[tauri::command]
fn ios_save_and_share(filename: String, contents: String) -> Result<(), String> {
    #[cfg(target_os = "ios")]
    {
        let temp_dir = std::env::temp_dir();
        let path = temp_dir.join(&filename);
        std::fs::write(&path, &contents)
            .map_err(|e| format!("Failed to write temp file: {}", e))?;
        let c_path = std::ffi::CString::new(path.to_string_lossy().as_bytes())
            .map_err(|e| format!("Invalid path: {}", e))?;
        unsafe { ios_present_share_sheet(c_path.as_ptr()); }
        Ok(())
    }
    #[cfg(not(target_os = "ios"))]
    {
        let _ = (filename, contents);
        Err("This command is only available on iOS".to_string())
    }
}

#[tauri::command]
fn ios_save_and_share_binary(filename: String, contents: Vec<u8>) -> Result<(), String> {
    #[cfg(target_os = "ios")]
    {
        let temp_dir = std::env::temp_dir();
        let path = temp_dir.join(&filename);
        std::fs::write(&path, &contents)
            .map_err(|e| format!("Failed to write temp file: {}", e))?;
        let c_path = std::ffi::CString::new(path.to_string_lossy().as_bytes())
            .map_err(|e| format!("Invalid path: {}", e))?;
        unsafe { ios_present_share_sheet(c_path.as_ptr()); }
        Ok(())
    }
    #[cfg(not(target_os = "ios"))]
    {
        let _ = (filename, contents);
        Err("This command is only available on iOS".to_string())
    }
}

// ── Automatic backups on mobile ───────────────────────────────────────────
// Timed snapshots need a folder the app can keep writing to for months, which
// neither mobile sandbox grants by way of a path: iOS needs a security-scoped
// bookmark and Android a persisted SAF tree.  Both are handles the writer
// creates once, in a picker, and both survive a relaunch — which is what makes
// the desktop feature portable rather than a separate, lesser one.
//
// The two platforms therefore identify a snapshot differently: on iOS by its
// path relative to the backup folder, on Android by its document URI.  Neither
// is a filesystem path, so every operation goes through the folder handle
// rather than through std::fs.

/// One snapshot in the backup folder, as the frontend's listing needs it.
///
/// `path` is whatever that platform can later read, delete and prune with — a
/// relative path on iOS, a `content://` document URI on Android.
#[derive(serde::Serialize, serde::Deserialize)]
struct MobileBackupEntry {
    name: String,
    path: String,
    /// Project subfolder the snapshot sits in; empty for the folder root.
    project: String,
    size: u64,
    modified_ms: u64,
}

/// The mobile counterpart of {@link PathProbe}, with the folder's display name
/// — a bookmark or tree URI is not something to show a writer.
#[derive(serde::Serialize, serde::Deserialize)]
struct FolderProbe {
    exists: bool,
    is_dir: bool,
    writable: bool,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    error: Option<String>,
}

/// Message for the commands below when they are called on the wrong platform.
/// They are registered everywhere — the frontend dispatches on the platform it
/// detects, and a missing command would surface as an opaque IPC error.
#[cfg_attr(all(not(target_os = "ios"), not(target_os = "android")), allow(dead_code))]
const WRONG_BACKUP_PLATFORM: &str = "Backups to a chosen folder are not available here";

// ── iOS ───────────────────────────────────────────────────────────────────

/// Present the folder picker.  The outcome is polled for with
/// `ios_poll_document_pick`, which the two pickers share.
#[tauri::command]
fn ios_start_folder_pick() -> Result<(), String> {
    #[cfg(target_os = "ios")]
    {
        unsafe { ios_pick_folder() };
        Ok(())
    }
    #[cfg(not(target_os = "ios"))]
    {
        Err(WRONG_BACKUP_PLATFORM.to_string())
    }
}

/// Write one snapshot into `<backup folder>/<folder>/<filename>`.
/// Returns the path it can be read back by, relative to the backup folder.
#[tauri::command]
fn ios_backup_write(
    bookmark: String,
    folder: String,
    filename: String,
    contents: String,
) -> Result<String, String> {
    let relative = format!("{}/{}", folder, filename);
    #[cfg(target_os = "ios")]
    {
        let c_bookmark = std::ffi::CString::new(bookmark.as_bytes())
            .map_err(|_| "Invalid backup folder".to_string())?;
        let c_relative = std::ffi::CString::new(relative.as_bytes())
            .map_err(|_| "Invalid backup filename".to_string())?;
        let c_contents = std::ffi::CString::new(contents.as_bytes())
            .map_err(|_| "Document contains a null byte and cannot be written".to_string())?;
        let ok = unsafe {
            ios_folder_write(c_bookmark.as_ptr(), c_relative.as_ptr(), c_contents.as_ptr())
        };
        if ok == 1 {
            Ok(relative)
        } else {
            Err("Could not write to the backup folder. It may have been moved or deleted, \
                 or its provider (such as iCloud Drive) may be offline."
                .to_string())
        }
    }
    #[cfg(not(target_os = "ios"))]
    {
        let _ = (bookmark, relative, contents);
        Err(WRONG_BACKUP_PLATFORM.to_string())
    }
}

#[tauri::command]
fn ios_backup_list(bookmark: String) -> Result<Vec<MobileBackupEntry>, String> {
    #[cfg(target_os = "ios")]
    {
        let c_bookmark = std::ffi::CString::new(bookmark.as_bytes())
            .map_err(|_| "Invalid backup folder".to_string())?;
        let json = unsafe { take_ios_string(ios_folder_list(c_bookmark.as_ptr())) }
            .ok_or_else(|| {
                "Could not read the backup folder. It may have been moved or deleted, \
                 or its provider (such as iCloud Drive) may be offline."
                    .to_string()
            })?;
        serde_json::from_str(&json).map_err(|e| format!("Malformed backup listing: {}", e))
    }
    #[cfg(not(target_os = "ios"))]
    {
        let _ = bookmark;
        Err(WRONG_BACKUP_PLATFORM.to_string())
    }
}

#[tauri::command]
fn ios_backup_read(bookmark: String, path: String) -> Result<String, String> {
    #[cfg(target_os = "ios")]
    {
        let c_bookmark = std::ffi::CString::new(bookmark.as_bytes())
            .map_err(|_| "Invalid backup folder".to_string())?;
        let c_path = std::ffi::CString::new(path.as_bytes())
            .map_err(|_| "Invalid backup filename".to_string())?;
        unsafe { take_ios_string(ios_folder_read(c_bookmark.as_ptr(), c_path.as_ptr())) }
            .ok_or_else(|| {
                "Could not read that backup. It may have been moved or deleted.".to_string()
            })
    }
    #[cfg(not(target_os = "ios"))]
    {
        let _ = (bookmark, path);
        Err(WRONG_BACKUP_PLATFORM.to_string())
    }
}

#[tauri::command]
fn ios_backup_delete(bookmark: String, path: String) -> Result<(), String> {
    #[cfg(target_os = "ios")]
    {
        let c_bookmark = std::ffi::CString::new(bookmark.as_bytes())
            .map_err(|_| "Invalid backup folder".to_string())?;
        let c_path = std::ffi::CString::new(path.as_bytes())
            .map_err(|_| "Invalid backup filename".to_string())?;
        let ok = unsafe { ios_folder_delete(c_bookmark.as_ptr(), c_path.as_ptr()) };
        if ok == 1 {
            Ok(())
        } else {
            Err("Could not delete that backup.".to_string())
        }
    }
    #[cfg(not(target_os = "ios"))]
    {
        let _ = (bookmark, path);
        Err(WRONG_BACKUP_PLATFORM.to_string())
    }
}

#[tauri::command]
fn ios_backup_probe(bookmark: String) -> Result<FolderProbe, String> {
    #[cfg(target_os = "ios")]
    {
        let c_bookmark = std::ffi::CString::new(bookmark.as_bytes())
            .map_err(|_| "Invalid backup folder".to_string())?;
        let json = unsafe { take_ios_string(ios_folder_probe(c_bookmark.as_ptr())) }
            .ok_or_else(|| "Could not check the backup folder".to_string())?;
        serde_json::from_str(&json).map_err(|e| format!("Malformed folder probe: {}", e))
    }
    #[cfg(not(target_os = "ios"))]
    {
        let _ = bookmark;
        Err(WRONG_BACKUP_PLATFORM.to_string())
    }
}

// ── Android ───────────────────────────────────────────────────────────────

/// Call one of MainActivity's static Kotlin helpers.
///
/// They all take the Context followed by strings and return a nullable String,
/// so one helper covers the lot. What `None` means is the callee's business —
/// the backup helpers use it for their own failure, `startPrintJob` for
/// success — so each caller reads it in its own terms.
#[cfg(target_os = "android")]
fn android_static_call(method: &str, args: &[&str]) -> Result<Option<String>, String> {
    use jni::objects::{JClass, JObject, JString, JValue};
    use jni::JavaVM;

    let ctx = android_context().ok_or(NO_ANDROID_CONTEXT)?;
    let vm = unsafe { JavaVM::from_raw(ctx.vm().cast()) }
        .map_err(|e| format!("Failed to get JVM: {}", e))?;
    let mut env = vm
        .attach_current_thread()
        .map_err(|e| format!("Failed to attach JNI thread: {}", e))?;
    let _exc = ExceptionGuard::new(&env);
    let activity = unsafe { JObject::from_raw(ctx.context().cast()) };

    // An attached Rust worker has no Java caller frame, so FindClass uses the
    // boot class loader and cannot see application classes. Resolve the shared
    // helper through the Activity's loader instead; do not move queue work back
    // onto the UI thread just to make class lookup succeed.
    let loader = env
        .call_method(&activity, "getClassLoader", "()Ljava/lang/ClassLoader;", &[])
        .and_then(|value| value.l())
        .map_err(|e| format!("JNI activity class loader: {}", e))?;
    let name = env
        .new_string("com.proteus.opendraft.MainActivity")
        .map_err(|e| format!("JNI helper class name: {}", e))?;
    let helper = env
        .call_method(
            &loader,
            "loadClass",
            "(Ljava/lang/String;)Ljava/lang/Class;",
            &[JValue::Object(&name)],
        )
        .and_then(|value| value.l())
        .map_err(|e| format!("JNI helper class: {}", e))?;
    let helper = JClass::from(helper);

    // Built up front: JValue borrows each string, so they have to outlive the
    // argument list.
    let mut strings = Vec::with_capacity(args.len());
    for arg in args {
        strings.push(
            env.new_string(arg)
                .map_err(|e| format!("JNI new_string: {}", e))?,
        );
    }
    let mut values = Vec::with_capacity(args.len() + 1);
    values.push(JValue::Object(&activity));
    for s in &strings {
        values.push(JValue::Object(s));
    }

    let signature = format!(
        "(Landroid/content/Context;{})Ljava/lang/String;",
        "Ljava/lang/String;".repeat(args.len())
    );
    let call = env.call_static_method(
        &helper,
        method,
        &signature,
        &values,
    );

    // A pending Java exception would poison the next JNI call on this thread.
    if env.exception_check().unwrap_or(false) {
        let _ = env.exception_describe();
        let _ = env.exception_clear();
    }

    let result = call
        .map_err(|e| format!("{}: {}", method, e))?
        .l()
        .map_err(|e| format!("{} cast: {}", method, e))?;
    if result.is_null() {
        return Ok(None);
    }

    // Copied into an owned String before returning: the JNI string borrows both
    // `env` and the local it came from, neither of which outlives this block.
    let text: JString = result.into();
    let owned = env
        .get_string(&text)
        .map_err(|e| format!("{} string: {}", method, e))?
        .to_string_lossy()
        .into_owned();
    Ok(Some(owned))
}

/// Launch the folder picker (ACTION_OPEN_DOCUMENT_TREE).  The result lands in
/// MainActivity.pickedBackupFolderUri, which `android_get_picked_backup_folder`
/// polls for.
#[tauri::command]
fn android_pick_backup_folder() -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        use jni::objects::{JObject, JValue};
        use jni::JavaVM;

        let ctx = android_context().ok_or(NO_ANDROID_CONTEXT)?;
        let vm = unsafe { JavaVM::from_raw(ctx.vm().cast()) }
            .map_err(|e| format!("Failed to get JVM: {}", e))?;
        let mut env = vm
            .attach_current_thread()
            .map_err(|e| format!("Failed to attach JNI thread: {}", e))?;
        let _exc = ExceptionGuard::new(&env);
        let activity = unsafe { JObject::from_raw(ctx.context().cast()) };

        // Clear any previous result, so a stale one is never mistaken for this
        // pick's outcome.
        let null_obj = JObject::null();
        let _ = env.call_static_method(
            "com/proteus/opendraft/MainActivity",
            "setPickedBackupFolderUri",
            "(Ljava/lang/String;)V",
            &[JValue::Object(&null_obj)],
        );

        let action_str = env
            .new_string("android.intent.action.OPEN_DOCUMENT_TREE")
            .map_err(|e| format!("JNI new_string: {}", e))?;
        let intent = env
            .new_object(
                "android/content/Intent",
                "(Ljava/lang/String;)V",
                &[JValue::Object(&JObject::from(action_str))],
            )
            .map_err(|e| format!("new Intent: {}", e))?;

        //   FLAG_GRANT_READ_URI_PERMISSION        = 0x00000001
        //   FLAG_GRANT_WRITE_URI_PERMISSION       = 0x00000002
        //   FLAG_GRANT_PERSISTABLE_URI_PERMISSION = 0x00000040
        // Without the persistable flag the grant dies with the activity, and
        // backups would stop the first time the app was reopened.
        let _ = env
            .call_method(
                &intent,
                "addFlags",
                "(I)Landroid/content/Intent;",
                &[JValue::Int(0x01 | 0x02 | 0x40)],
            )
            .map_err(|e| format!("addFlags: {}", e))?;

        env.call_method(
            &activity,
            "startActivityForResult",
            "(Landroid/content/Intent;I)V",
            &[JValue::Object(&intent), JValue::Int(44)],
        )
        .map_err(|e| format!("startActivityForResult: {}", e))?;

        eprintln!("[backup] Launched folder picker");
        Ok(())
    }
    #[cfg(not(target_os = "android"))]
    {
        Err(WRONG_BACKUP_PLATFORM.to_string())
    }
}

/// The picked tree URI, "" when the user cancelled, or None while the picker is
/// still open — the same three-state shape the file picker uses.
#[tauri::command]
fn android_get_picked_backup_folder() -> Option<String> {
    #[cfg(target_os = "android")]
    {
        android_read_and_clear_companion_field(
            "getPickedBackupFolderUri",
            "setPickedBackupFolderUri",
        )
    }
    #[cfg(not(target_os = "android"))]
    {
        None
    }
}

/// Write one snapshot into `<tree>/<folder>/<filename>`.  Returns the document
/// URI it can be read back by.
#[tauri::command]
fn android_backup_write(
    tree_uri: String,
    folder: String,
    filename: String,
    contents: String,
) -> Result<String, String> {
    #[cfg(target_os = "android")]
    {
        android_static_call(
            "backupWriteFile",
            &[&tree_uri, &folder, &filename, &contents],
        )?
        .ok_or_else(|| {
            "Could not write to the backup folder. OpenDraft may have lost permission to it — \
             choose the folder again in Settings."
                .to_string()
        })
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (tree_uri, folder, filename, contents);
        Err(WRONG_BACKUP_PLATFORM.to_string())
    }
}

#[tauri::command]
fn android_backup_list(tree_uri: String) -> Result<Vec<MobileBackupEntry>, String> {
    #[cfg(target_os = "android")]
    {
        let json = android_static_call("backupList", &[&tree_uri])?.ok_or_else(|| {
            "Could not read the backup folder. OpenDraft may have lost permission to it — \
             choose the folder again in Settings."
                .to_string()
        })?;
        serde_json::from_str(&json).map_err(|e| format!("Malformed backup listing: {}", e))
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = tree_uri;
        Err(WRONG_BACKUP_PLATFORM.to_string())
    }
}

#[tauri::command]
fn android_backup_delete(doc_uri: String) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        android_static_call("backupDeleteFile", &[&doc_uri])?
            .map(|_| ())
            .ok_or_else(|| "Could not delete that backup.".to_string())
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = doc_uri;
        Err(WRONG_BACKUP_PLATFORM.to_string())
    }
}

#[tauri::command]
fn android_backup_probe(tree_uri: String) -> Result<FolderProbe, String> {
    #[cfg(target_os = "android")]
    {
        let json = android_static_call("backupProbeFolder", &[&tree_uri])?
            .ok_or_else(|| "Could not check the backup folder".to_string())?;
        serde_json::from_str(&json).map_err(|e| format!("Malformed folder probe: {}", e))
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = tree_uri;
        Err(WRONG_BACKUP_PLATFORM.to_string())
    }
}

// ── Pending file state ────────────────────────────────────────────────────
// Stores the file path when the OS opens a screenplay file with OpenDraft.
// The frontend retrieves it on startup via the get_opened_file command.
struct PendingFile(Mutex<Option<String>>);

/// Extensions that OpenDraft can open via file association.
/// Highland, WriterDuet and Celtx files are import-only: they open as a new
/// document, never in place, because OpenDraft cannot write them back.
const OPENABLE_EXTENSIONS: &[&str] = &[
    "fdx", "fountain", "fadein", "osf", "odraft", "txt", "highland", "wdz", "celtx",
];

fn is_openable_file(path: &str) -> bool {
    let ext = path.rsplit('.').next().unwrap_or("");
    OPENABLE_EXTENSIONS.contains(&ext.to_lowercase().as_str())
}

/// Whether the Android launching intent has been consulted yet.
///
/// The intent is read once, lazily, rather than in setup() — see the comment
/// there. Reading it twice would re-open a file the user already dismissed.
#[cfg(target_os = "android")]
static ANDROID_INTENT_CHECKED: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);

/// Read the launching intent the first time the frontend asks for a pending
/// file, by which point the webview exists and so does the Android context.
#[cfg(target_os = "android")]
fn resolve_android_pending_file(state: &tauri::State<PendingFile>) {
    use std::sync::atomic::Ordering;
    // swap, not load-then-store: two commands can race here on startup.
    if ANDROID_INTENT_CHECKED.swap(true, Ordering::AcqRel) {
        return;
    }
    let Some(uri) = android_get_intent_data() else { return };
    eprintln!("[file-assoc] Android launching intent: {}", uri);
    if let Ok(mut slot) = state.0.lock() {
        if slot.is_none() {
            *slot = Some(uri);
        }
    }
}

/// Collect a file the app was launched with by way of a scene connection.
///
/// Only reachable on iOS, and only since the scene manifest was added for
/// multi-window: UIKit stops calling application:openURL:options: once an app
/// declares scenes, so the launch URL is captured in FileHelpers.m instead.
/// Unlike Android's intent this needs no "already checked" flag — the
/// Objective-C side hands each captured file over exactly once.
#[cfg(target_os = "ios")]
fn resolve_ios_pending_file(state: &tauri::State<PendingFile>) {
    let Some(path) = (unsafe { take_ios_string(ios_take_launch_file()) }) else {
        return;
    };
    if !is_openable_file(&path) {
        eprintln!("[file-assoc] iOS launch file is not a screenplay: {}", path);
        return;
    }
    eprintln!("[file-assoc] iOS scene launch file: {}", path);
    if let Ok(mut slot) = state.0.lock() {
        if slot.is_none() {
            *slot = Some(path);
        }
    }
}

/// The file the OS asked OpenDraft to open, if one is waiting.
///
/// Taken rather than copied. Every window polls this as it mounts, so leaving
/// the path in place would make a second window open a duplicate of whatever
/// document the first one was launched with — which is exactly what "New
/// Window" is not for. The frontend already de-duplicates against the
/// `open-file` event, which carries the same path.
#[tauri::command]
fn get_opened_file(state: tauri::State<PendingFile>) -> Option<String> {
    #[cfg(target_os = "android")]
    resolve_android_pending_file(&state);
    #[cfg(target_os = "ios")]
    resolve_ios_pending_file(&state);

    state.0.lock().unwrap().take()
}

// Recovery bytes and path metadata remain local, outside the working database.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct SourceBackupEntry {
    name: String,
    original_name: String,
    source_path: Option<String>,
    modified_at: u64,
    size: u64,
}

#[tauri::command(async)]
fn list_source_backups(app: tauri::AppHandle) -> Result<Vec<SourceBackupEntry>, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("source-backups");
    safe_file::source_backups::list(&dir).map(|entries| {
        entries
            .into_iter()
            .map(|entry| SourceBackupEntry {
                name: entry.name,
                original_name: entry.original_name,
                source_path: entry.source_path,
                modified_at: entry.modified_at,
                size: entry.size,
            })
            .collect()
    })
}

#[tauri::command(async)]
fn read_source_backup(app: tauri::AppHandle, name: String) -> Result<Vec<u8>, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("source-backups");
    safe_file::source_backups::read(&dir, &name)
}

// ── File I/O commands ──────────────────────────────────────────────────────
// These bypass the fs plugin scope so the user can save/open files anywhere
// via the native dialog.

#[tauri::command]
fn same_file_path(first: String, second: String) -> Result<bool, String> {
    let original = match std::fs::canonicalize(first) {
        Ok(path) => path,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        Err(e) => return Err(e.to_string()),
    };
    match std::fs::canonicalize(second) {
        Ok(destination) => Ok(original == destination),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(e) => Err(e.to_string()),
    }
}

/// `backup` (default true): copy another application's file aside before
/// replacing it. The app passes false when the file holds its own last save.
#[tauri::command(async)]
fn save_text_to_path(
    app: tauri::AppHandle,
    path: String,
    contents: String,
    backup: Option<bool>,
) -> Result<(), String> {
    save_desktop_file(&app, &path, contents.as_bytes(), backup.unwrap_or(true))
}

#[tauri::command(async)]
fn save_binary_to_path(
    app: tauri::AppHandle,
    path: String,
    contents: Vec<u8>,
    backup: Option<bool>,
) -> Result<(), String> {
    save_desktop_file(&app, &path, &contents, backup.unwrap_or(true))
}

/// macOS Powerbox access is to the selected file, not its containing folder.
/// Other platforms keep their existing sibling-temp/backup implementation.
fn save_desktop_file(
    app: &tauri::AppHandle,
    path: &str,
    contents: &[u8],
    backup: bool,
) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let recovery = app
            .path()
            .app_data_dir()
            .map_err(|error| error.to_string())?
            .join("source-backups");
        safe_file::replace_selected(
            std::path::Path::new(path),
            contents,
            backup,
            &recovery,
            |path, bytes| macos_file::replace(path, bytes, &recovery),
        )
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        safe_file::replace(std::path::Path::new(path), contents, backup)
    }
}

#[tauri::command]
fn read_text_file(path: String) -> Result<String, String> {
    #[cfg(not(target_os = "ios"))]
    {
        std::fs::read_to_string(&path).map_err(|e| format!("Failed to read {}: {}", path, e))
    }
    #[cfg(target_os = "ios")]
    {
        // Try standard read first (works for files already in the sandbox)
        if let Ok(content) = std::fs::read_to_string(&path) {
            return Ok(content);
        }
        // Fallback: try reading via Foundation APIs with security-scoped access
        eprintln!("[read_text_file] std::fs failed, trying iOS security-scoped read: {}", path);
        let c_path = std::ffi::CString::new(path.as_bytes())
            .map_err(|_| format!("Invalid path: {}", path))?;
        let result = unsafe { ios_read_text_file(c_path.as_ptr()) };
        if result.is_null() {
            return Err(format!("Failed to read {}: Operation not permitted", path));
        }
        let content = unsafe { std::ffi::CStr::from_ptr(result) }
            .to_string_lossy()
            .into_owned();
        unsafe { ios_free_string(result); }
        Ok(content)
    }
}

/// Read a file's bytes.
///
/// Returned as a raw IPC response, which reaches JavaScript as an ArrayBuffer.
/// A `Vec<u8>` would be serialised as a JSON array with one number per byte:
/// a 50 MB audio file or scanned PDF becomes a 50-million-element array that
/// the webview has to parse and copy again, which stalls or exhausts memory.
#[tauri::command]
fn read_binary_file(path: String) -> Result<tauri::ipc::Response, String> {
    read_binary_file_bytes(path).map(tauri::ipc::Response::new)
}

fn read_binary_file_bytes(path: String) -> Result<Vec<u8>, String> {
    #[cfg(not(target_os = "ios"))]
    {
        std::fs::read(&path).map_err(|e| format!("Failed to read {}: {}", path, e))
    }
    #[cfg(target_os = "ios")]
    {
        // Works for anything already inside the sandbox, including the temp
        // copy the file-association path makes.
        if let Ok(bytes) = std::fs::read(&path) {
            return Ok(bytes);
        }
        // Same fallback read_text_file has always had, and for the same reason:
        // a document handed over by the Files app is only readable while its
        // security scope is held, which std::fs knows nothing about. Without
        // this a .fadein opened with "Open in OpenDraft" failed where a
        // .fountain from the same folder succeeded (issue #64).
        eprintln!(
            "[read_binary_file] std::fs failed, trying iOS security-scoped read: {}",
            path
        );
        let c_path = std::ffi::CString::new(path.as_bytes())
            .map_err(|_| format!("Invalid path: {}", path))?;
        let mut len: usize = 0;
        let ptr = unsafe { ios_read_binary_file(c_path.as_ptr(), &mut len) };
        if ptr.is_null() {
            return Err(format!("Failed to read {}: Operation not permitted", path));
        }
        let bytes = unsafe { std::slice::from_raw_parts(ptr, len) }.to_vec();
        unsafe { ios_free_bytes(ptr) };
        Ok(bytes)
    }
}

// ── Backup folder commands ────────────────────────────────────────────────
// The automatic-backup feature writes timestamped .odraft snapshots to a folder
// the user picks, which is outside the fs plugin scope in
// capabilities/default.json. Like the commands above, these go through Rust
// deliberately rather than widening that scope.

#[derive(serde::Serialize)]
struct DirEntryInfo {
    name: String,
    path: String,
    is_dir: bool,
    size: u64,
    /// Milliseconds since the Unix epoch; 0 when the platform won't say.
    modified_ms: u64,
}

/// Read a file inside `folder`, given its path relative to it.
///
/// For importers that follow paths written inside a file the writer picked,
/// such as a Scrivener binder naming its documents. Those paths are not
/// trusted: `..`, an absolute path, or a symlink that leads out of the folder
/// is refused, so a crafted project can't read files elsewhere on disk.
#[tauri::command]
fn read_file_in_folder(folder: String, relative: String) -> Result<tauri::ipc::Response, String> {
    let root = std::fs::canonicalize(&folder).map_err(|e| format!("Failed to read {}: {}", folder, e))?;
    let target = resolve_inside(&root, &relative)?;
    std::fs::read(&target)
        .map(tauri::ipc::Response::new)
        .map_err(|e| format!("Failed to read {}: {}", relative, e))
}

fn resolve_inside(root: &std::path::Path, relative: &str) -> Result<std::path::PathBuf, String> {
    use std::path::Component;
    let rel = std::path::Path::new(relative);
    if relative.is_empty() || rel.components().any(|c| !matches!(c, Component::Normal(_))) {
        return Err(format!("Refused path outside the folder: {}", relative));
    }
    let target = std::fs::canonicalize(root.join(rel)).map_err(|e| format!("Failed to read {}: {}", relative, e))?;
    if !target.starts_with(root) {
        return Err(format!("Refused path outside the folder: {}", relative));
    }
    Ok(target)
}

#[cfg(test)]
mod read_file_in_folder_tests {
    use super::resolve_inside;

    #[test]
    fn refuses_paths_that_leave_the_folder() {
        let dir = std::env::temp_dir().join(format!("od-rfif-{}", std::process::id()));
        let inner = dir.join("project");
        std::fs::create_dir_all(inner.join("Files")).unwrap();
        std::fs::write(inner.join("Files/a.rtf"), b"ok").unwrap();
        std::fs::write(dir.join("secret.rtf"), b"no").unwrap();
        let root = std::fs::canonicalize(&inner).unwrap();
        assert!(resolve_inside(&root, "Files/a.rtf").is_ok());
        assert!(resolve_inside(&root, "../secret.rtf").is_err());
        assert!(resolve_inside(&root, "Files/../../secret.rtf").is_err());
        assert!(resolve_inside(&root, dir.join("secret.rtf").to_str().unwrap()).is_err());
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(dir.join("secret.rtf"), inner.join("Files/link.rtf")).unwrap();
            assert!(resolve_inside(&root, "Files/link.rtf").is_err());
        }
        let _ = std::fs::remove_dir_all(&dir);
    }
}

/// List a directory, without recursing.
///
/// Entries whose metadata can't be read (a broken symlink, a file that vanished
/// mid-listing, a stale handle on a network share) are skipped rather than
/// failing the whole call — a single bad entry must not make the backup folder
/// look empty.
// The folder commands below run on the async thread pool, not the main thread
// (`async` in the attribute). They are pointed at network shares — the backup
// folder, project folders (issue #135) — and a share that has gone away can
// block a filesystem call for a long time. On the main thread that froze the
// whole window; off it, the caller's own timeout gets to report the problem.
#[tauri::command(async)]
fn list_dir_entries(path: String, extension: Option<String>) -> Result<Vec<DirEntryInfo>, String> {
    let want_ext = extension.map(|e| e.trim_start_matches('.').to_lowercase());
    let read = std::fs::read_dir(&path).map_err(|e| format!("Failed to read {}: {}", path, e))?;

    let mut out = Vec::new();
    for entry in read.flatten() {
        let Ok(meta) = entry.metadata() else { continue };
        let name = entry.file_name().to_string_lossy().into_owned();

        if let Some(ref ext) = want_ext {
            let matches = std::path::Path::new(&name)
                .extension()
                .map(|e| e.to_string_lossy().to_lowercase() == *ext)
                .unwrap_or(false);
            if !matches {
                continue;
            }
        }

        let modified_ms = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);

        out.push(DirEntryInfo {
            name,
            path: entry.path().to_string_lossy().into_owned(),
            is_dir: meta.is_dir(),
            size: meta.len(),
            modified_ms,
        });
    }
    Ok(out)
}

#[tauri::command(async)]
fn ensure_dir(path: String) -> Result<(), String> {
    std::fs::create_dir_all(&path).map_err(|e| format!("Failed to create {}: {}", path, e))
}

/// Delete a single file. Refuses directories outright — the pruner runs
/// unattended against a user-chosen folder, so it must never be able to remove
/// a directory tree.
#[tauri::command(async)]
fn delete_file(path: String) -> Result<(), String> {
    let meta = std::fs::metadata(&path).map_err(|e| format!("Failed to stat {}: {}", path, e))?;
    if meta.is_dir() {
        return Err(format!("Refusing to delete directory {}", path));
    }
    std::fs::remove_file(&path).map_err(|e| format!("Failed to delete {}: {}", path, e))
}

/// Write a text file atomically: write a sibling temp file, flush it to disk,
/// then rename over the target.
///
/// Used for snapshots instead of `save_text_to_path`. A backup truncated by a
/// crash, a full disk, or a yanked USB drive is worse than no backup at all —
/// the rename means a reader sees either the old snapshot or the new one, never
/// a half-written file. Windows/Linux use a sibling temp file; macOS uses
/// Foundation's coordinated replacement directory on the same volume.
#[tauri::command(async)]
fn save_text_atomic(
    app: tauri::AppHandle,
    path: String,
    contents: String,
    backup: Option<bool>,
) -> Result<(), String> {
    save_desktop_file(&app, &path, contents.as_bytes(), backup.unwrap_or(true))
}

/// Read a text file off the main thread, for files in a linked project folder.
/// `read_text_file` stays as it is because of its iOS security-scope fallback.
#[tauri::command(async)]
fn read_text_path(path: String) -> Result<String, String> {
    std::fs::read_to_string(&path).map_err(|e| format!("Failed to read {}: {}", path, e))
}

#[derive(serde::Serialize)]
struct PathStat {
    exists: bool,
    is_dir: bool,
    size: u64,
    /// Milliseconds since the Unix epoch; 0 when the platform won't say.
    modified_ms: u64,
}

/// Size and modification time of one path, for noticing that a file linked to
/// a script was changed by something other than OpenDraft (issue #135).
///
/// A path that does not exist is data, not an error: a project folder on a
/// network drive that is offline right now is an everyday state the caller has
/// to describe, not a failure.
#[tauri::command(async)]
fn stat_path(path: String) -> Result<PathStat, String> {
    match std::fs::metadata(&path) {
        Ok(meta) => {
            let modified_ms = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);
            Ok(PathStat { exists: true, is_dir: meta.is_dir(), size: meta.len(), modified_ms })
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            Ok(PathStat { exists: false, is_dir: false, size: 0, modified_ms: 0 })
        }
        Err(e) => Err(format!("Failed to stat {}: {}", path, e)),
    }
}

/// Rename a file, used when a script in a folder-linked project is renamed.
///
/// Refuses to replace an existing file: the target is in the writer's own
/// folder, and silently overwriting something of theirs that happens to share
/// the new name would destroy it. A change of letter case only is allowed,
/// since on macOS and Windows that "existing file" is the source itself.
/// Refuses directories for the same reason `delete_file` does.
#[tauri::command(async)]
fn rename_path(from: String, to: String) -> Result<(), String> {
    let src = std::path::Path::new(&from);
    let dst = std::path::Path::new(&to);
    let meta = std::fs::metadata(src).map_err(|e| format!("Failed to stat {}: {}", from, e))?;
    if meta.is_dir() {
        return Err(format!("Refusing to rename directory {}", from));
    }
    let case_only = from != to && from.to_lowercase() == to.to_lowercase();
    if dst.exists() && !case_only {
        return Err(format!("A file named {} already exists", to));
    }
    if let Some(dir) = dst.parent() {
        std::fs::create_dir_all(dir).map_err(|e| format!("Failed to create {}: {}", dir.display(), e))?;
    }
    std::fs::rename(src, dst).map_err(|e| format!("Failed to rename {} to {}: {}", from, to, e))
}

#[derive(serde::Serialize)]
struct PathProbe {
    exists: bool,
    is_dir: bool,
    writable: bool,
    error: Option<String>,
}

/// Report whether a directory exists and can actually be written to.
///
/// Writability is determined by writing and deleting a probe file rather than
/// by inspecting permission bits, which lie on network mounts and under macOS
/// TCC. A missing or unwritable folder is *data*, not an error — the settings
/// UI needs to describe the problem, so `Err` is reserved for genuinely
/// unexpected failures.
#[tauri::command(async)]
fn probe_directory(path: String) -> Result<PathProbe, String> {
    let p = std::path::Path::new(&path);
    let meta = match std::fs::metadata(p) {
        Ok(m) => m,
        Err(e) => {
            return Ok(PathProbe {
                exists: false,
                is_dir: false,
                writable: false,
                error: Some(e.to_string()),
            })
        }
    };

    if !meta.is_dir() {
        return Ok(PathProbe {
            exists: true,
            is_dir: false,
            writable: false,
            error: Some("Not a folder".into()),
        });
    }

    let probe = p.join(format!(".opendraft-write-test-{}", std::process::id()));
    match std::fs::write(&probe, b"ok") {
        Ok(_) => {
            let _ = std::fs::remove_file(&probe);
            Ok(PathProbe { exists: true, is_dir: true, writable: true, error: None })
        }
        Err(e) => Ok(PathProbe {
            exists: true,
            is_dir: true,
            writable: false,
            error: Some(e.to_string()),
        }),
    }
}

/// Reveal a file or folder in the OS file manager.
#[tauri::command]
fn reveal_path(path: String) -> Result<(), String> {
    // Same sanitation as open_url: reject control characters, and always pass
    // the path as a separate argument so nothing reaches a shell.
    if path.is_empty() || path.chars().any(|c| c.is_control()) {
        return Err("Invalid path".into());
    }

    #[cfg(target_os = "macos")]
    let result = std::process::Command::new("open").arg("-R").arg(&path).spawn();

    #[cfg(target_os = "windows")]
    let result = std::process::Command::new("explorer")
        .arg(format!("/select,{}", path))
        .spawn();

    #[cfg(all(unix, not(target_os = "macos")))]
    let result = {
        let dir = std::path::Path::new(&path)
            .parent()
            .map(|p| p.to_path_buf())
            .unwrap_or_else(|| std::path::PathBuf::from(&path));
        std::process::Command::new("xdg-open").arg(dir).spawn()
    };

    result
        .map(|_| ())
        .map_err(|e| format!("Failed to reveal {}: {}", path, e))
}

// ── Generic HTTP fetch command ────────────────────────────────────────────
// Makes HTTP requests from Rust, bypassing WebView mixed-content restrictions.
// The Tauri WebView loads from https://tauri.localhost, so browser fetch() to
// plain http:// addresses (collab server, local backends) is blocked.

/// Wall-clock budget for a single `http_fetch` call.
const HTTP_FETCH_TIMEOUT_SECS: u64 = 10;

/// Longest budget a caller may ask for: a picture of up to 50 MB (the
/// server's own asset limit) has to fit over a slow connection.
const HTTP_FETCH_MAX_TIMEOUT_SECS: u64 = 600;

#[derive(serde::Serialize)]
struct HttpFetchResponse {
    status: u16,
    /// The response body: as text when it is valid UTF-8 (`encoding` "text"),
    /// otherwise its bytes in base64 (`encoding` "base64"). Reading every
    /// response as text used to replace the bytes of a picture with U+FFFD, so
    /// nothing binary survived the trip into the web view.
    body: String,
    encoding: &'static str,
    content_type: Option<String>,
    /// The file name a download carries, which a shared link's URL does not.
    content_disposition: Option<String>,
    /// The body passed the caller's `max_bytes`: it was not read to the end,
    /// and `body` is empty.
    too_large: bool,
}

/// A response's body, read chunk by chunk, or `None` once it is longer than
/// `max_bytes` — said up front in Content-Length, or found while reading — so
/// a large download is never held whole only to be refused.
async fn read_capped(mut resp: reqwest::Response, max_bytes: Option<u64>) -> Result<Option<Vec<u8>>, reqwest::Error> {
    let Some(max) = max_bytes else { return Ok(Some(resp.bytes().await?.to_vec())) };
    if resp.content_length().is_some_and(|len| len > max) {
        return Ok(None);
    }
    let mut body = Vec::new();
    while let Some(chunk) = resp.chunk().await? {
        if (body.len() + chunk.len()) as u64 > max {
            return Ok(None);
        }
        body.extend_from_slice(&chunk);
    }
    Ok(Some(body))
}

/// Render a reqwest error with its full `source()` chain.
///
/// reqwest's own `Display` stops at the top frame — a DNS failure, a refused
/// connection, a rejected certificate and a hit timeout all render as the
/// identical, useless `error sending request for url (...)`. The cause that
/// actually names the problem lives further down the chain, so walk it.
///
/// `timeout_secs` is the budget the request actually ran under — a picture
/// transfer gets far longer than the default, and saying "10s" about a request
/// that waited five minutes sends whoever reads the log the wrong way.
fn describe_reqwest_error(err: &reqwest::Error, timeout_secs: u64) -> String {
    let mut parts = vec![err.to_string()];
    if err.is_timeout() {
        parts.push(format!("timed out after {}s", timeout_secs));
    }
    if err.is_connect() {
        parts.push("could not establish a connection".to_string());
    }
    let mut source = std::error::Error::source(err);
    while let Some(cause) = source {
        let text = cause.to_string();
        // hyper re-wraps the same string at several levels; skip repeats so the
        // message stays readable.
        if !parts.iter().any(|p| p == &text) {
            parts.push(text);
        }
        source = cause.source();
    }
    parts.join(": ")
}

#[tauri::command]
async fn http_fetch(
    url: String,
    method: Option<String>,
    body: Option<String>,
    content_type: Option<String>,
    authorization: Option<String>,
    // Everything other than Content-Type and Authorization. Those two keep
    // their own parameters so older callers keep working, but anything else the
    // caller set used to be dropped on the floor here — `X-Device-Id`, which
    // backend/app/api/auth.py forwards to the collab server so it can name the
    // device, never arrived from desktop or mobile.
    headers: Option<std::collections::HashMap<String, String>>,
    // A binary request body (a multipart upload, a picture) in base64. Takes
    // the place of `body`, which can only carry text.
    body_base64: Option<String>,
    // Seconds before the request is given up, capped; HTTP_FETCH_TIMEOUT_SECS
    // when not given. Picture uploads and downloads ask for longer.
    timeout_secs: Option<u64>,
    // The longest body the caller will take; past it the reading stops and
    // the response comes back with `too_large`. No limit when not given.
    max_bytes: Option<u64>,
) -> Result<HttpFetchResponse, String> {
    let method_str = method.as_deref().unwrap_or("GET");
    eprintln!("[http_fetch] {} {}", method_str, url);

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(HTTP_FETCH_TIMEOUT_SECS))
        .build()
        .map_err(|e| {
            eprintln!("[http_fetch] Client build error: {}", e);
            format!("HTTP client error: {}", e)
        })?;

    let req_method = method_str.parse::<reqwest::Method>()
        .map_err(|e| format!("Invalid method '{}': {}", method_str, e))?;

    let mut req = client.request(req_method, &url);

    if let Some(ct) = &content_type {
        req = req.header("Content-Type", ct.as_str());
    }

    if let Some(auth) = &authorization {
        req = req.header("Authorization", auth.as_str());
    }

    if let Some(extra) = &headers {
        for (name, value) in extra {
            // Skip the two that have dedicated parameters so a caller passing
            // both cannot set a duplicate header.
            let lower = name.to_ascii_lowercase();
            if lower == "content-type" || lower == "authorization" {
                continue;
            }
            req = req.header(name.as_str(), value.as_str());
        }
    }

    if let Some(encoded) = &body_base64 {
        use base64::Engine as _;
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(encoded.as_bytes())
            .map_err(|e| format!("Invalid request body: {}", e))?;
        req = req.body(bytes);
    } else if let Some(b) = &body {
        req = req.body(b.clone());
    }

    // The budget this request really runs under, so a failure reports it.
    let effective_timeout_secs = timeout_secs
        .map(|secs| secs.clamp(1, HTTP_FETCH_MAX_TIMEOUT_SECS))
        .unwrap_or(HTTP_FETCH_TIMEOUT_SECS);
    if timeout_secs.is_some() {
        req = req.timeout(std::time::Duration::from_secs(effective_timeout_secs));
    }

    let resp = req.send().await
        .map_err(|e| {
            let detail = describe_reqwest_error(&e, effective_timeout_secs);
            eprintln!("[http_fetch] {} {} → FAILED: {}", method_str, url, detail);
            format!("Request to {} failed: {}", url, detail)
        })?;

    let status = resp.status().as_u16();
    let header = |name: reqwest::header::HeaderName| resp.headers()
        .get(name)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    let content_type = header(reqwest::header::CONTENT_TYPE);
    let content_disposition = header(reqwest::header::CONTENT_DISPOSITION);
    let Some(bytes) = read_capped(resp, max_bytes).await
        .map_err(|e| format!("Failed to read response body: {}", describe_reqwest_error(&e, effective_timeout_secs)))?
    else {
        eprintln!("[http_fetch] {} {} → {} (over {} bytes, not read)", method_str, url, status, max_bytes.unwrap_or_default());
        return Ok(HttpFetchResponse { status, body: String::new(), encoding: "text", content_type, content_disposition, too_large: true });
    };
    let size = bytes.len();
    let (body, encoding) = match String::from_utf8(bytes) {
        Ok(text) => (text, "text"),
        Err(not_text) => {
            use base64::Engine as _;
            (base64::engine::general_purpose::STANDARD.encode(not_text.into_bytes()), "base64")
        }
    };

    eprintln!("[http_fetch] {} {} → {} ({} bytes, {})", method_str, url, status, size, encoding);

    Ok(HttpFetchResponse { status, body, encoding, content_type, content_disposition, too_large: false })
}

// ── Link preview command ───────────────────────────────────────────────────
// Fetches a URL and extracts Open Graph metadata. Used by the editor's link
// preview feature. Runs in Rust to avoid CORS issues that browser fetch has.

#[derive(serde::Serialize)]
struct LinkPreview {
    url: String,
    title: String,
    description: String,
    image: String,
    site_name: String,
}

#[tauri::command]
async fn fetch_link_preview(url: String) -> Result<LinkPreview, String> {
    let html = fetch_url_body(&url).await.map_err(|e| format!("Failed to fetch {}: {}", url, e))?;

    let title = extract_og_tag(&html, "og:title")
        .or_else(|| extract_html_title(&html))
        .unwrap_or_default();
    let description = extract_og_tag(&html, "og:description")
        .or_else(|| extract_meta_description(&html))
        .unwrap_or_default();
    let image = extract_og_tag(&html, "og:image").unwrap_or_default();
    let site_name = extract_og_tag(&html, "og:site_name").unwrap_or_default();

    Ok(LinkPreview { url, title, description, image, site_name })
}

/// Fetch URL body using reqwest (works on all platforms including iOS/Android).
/// Times out after 5 seconds.
async fn fetch_url_body(url: &str) -> Result<String, Box<dyn std::error::Error>> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(5))
        .user_agent("Mozilla/5.0 (compatible; OpenDraft/1.0)")
        .build()?;

    let resp = client.get(url).send().await?;
    let body = resp.text().await?;
    Ok(body)
}

/// Extract an Open Graph meta tag value from HTML.
fn extract_og_tag(html: &str, property: &str) -> Option<String> {
    // Match: <meta property="og:title" content="...">
    // Also match: <meta content="..." property="og:title">
    let lower = html.to_lowercase();
    let prop_pattern = format!("property=\"{}\"", property);

    // Find the meta tag containing this property
    let mut search_from = 0;
    while let Some(meta_start) = lower[search_from..].find("<meta ") {
        let abs_start = search_from + meta_start;
        let tag_end = match lower[abs_start..].find('>') {
            Some(pos) => abs_start + pos,
            None => break,
        };
        let tag = &html[abs_start..=tag_end];
        let tag_lower = &lower[abs_start..=tag_end];

        if tag_lower.contains(&prop_pattern) {
            if let Some(content) = extract_attr(tag, "content") {
                return Some(decode_html_entities(&content));
            }
        }
        search_from = tag_end + 1;
    }
    None
}

/// Extract the <title> tag content.
fn extract_html_title(html: &str) -> Option<String> {
    let lower = html.to_lowercase();
    let start = lower.find("<title")?.checked_add(lower[lower.find("<title")?..].find('>')?)?;
    let content_start = start + 1;
    let end = lower[content_start..].find("</title>")?;
    let title = html[content_start..content_start + end].trim();
    if title.is_empty() { None } else { Some(decode_html_entities(title)) }
}

/// Extract <meta name="description" content="...">.
fn extract_meta_description(html: &str) -> Option<String> {
    let lower = html.to_lowercase();
    let mut search_from = 0;
    while let Some(meta_start) = lower[search_from..].find("<meta ") {
        let abs_start = search_from + meta_start;
        let tag_end = match lower[abs_start..].find('>') {
            Some(pos) => abs_start + pos,
            None => break,
        };
        let tag = &html[abs_start..=tag_end];
        let tag_lower = &lower[abs_start..=tag_end];

        if tag_lower.contains("name=\"description\"") {
            if let Some(content) = extract_attr(tag, "content") {
                return Some(decode_html_entities(&content));
            }
        }
        search_from = tag_end + 1;
    }
    None
}

/// Extract an HTML attribute value (case-insensitive attribute name).
fn extract_attr(tag: &str, attr_name: &str) -> Option<String> {
    let lower = tag.to_lowercase();
    let pattern = format!("{}=\"", attr_name);
    let start = lower.find(&pattern)? + pattern.len();
    let end = lower[start..].find('"')? + start;
    Some(tag[start..end].to_string())
}

/// Decode common HTML entities.
fn decode_html_entities(s: &str) -> String {
    s.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
}

/// Guess MIME type from file extension.
fn guess_mime(path: &std::path::Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()).map(|e| e.to_lowercase()).as_deref() {
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("png") => "image/png",
        Some("gif") => "image/gif",
        Some("webp") => "image/webp",
        Some("svg") => "image/svg+xml",
        Some("bmp") => "image/bmp",
        Some("ico") => "image/x-icon",
        Some("pdf") => "application/pdf",
        Some("mp4") => "video/mp4",
        Some("webm") => "video/webm",
        Some("mp3") => "audio/mpeg",
        Some("wav") => "audio/wav",
        Some("ogg") => "audio/ogg",
        Some("json") => "application/json",
        Some("txt") => "text/plain",
        // Saved web pages, shown in the Research pane's sandboxed frame.
        Some("html") | Some("htm") => "text/html; charset=utf-8",
        _ => "application/octet-stream",
    }
}

// ── New window command (for multi-instance support) ──────────────────────
// Each WebviewWindow gets its own JS context, so editor state is independent.
use std::sync::atomic::{AtomicU32, AtomicBool, Ordering};
/// Android numbers its windows by Activity slot instead — see open_new_window.
#[cfg_attr(target_os = "android", allow(dead_code))]
static WINDOW_COUNTER: AtomicU32 = AtomicU32::new(1);
/// Set to true once the main window has finished loading.
/// Used to distinguish cold-start file opens (load into main window)
/// from warm-start file opens (open in a new window).
static APP_READY: AtomicBool = AtomicBool::new(false);

/// When this launch began, for telling startup's own scene request apart from
/// the writer's (see startup_scene_artifact).
#[cfg(target_os = "ios")]
static STARTED_AT: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();

/// Whether a scene request is the one startup leaves behind rather than a
/// window somebody actually wants.
///
/// Creating the main window is enough on its own to make tao ask the system for
/// a scene it then does not use — see ios_discard_empty_scene for why. That
/// request is always the first, and always arrives within moments of launch. A
/// later one is iPadOS passing on something the writer did (dragging the app
/// into Split View, "Open in New Window"), and has to be honoured.
///
/// The time bound is what keeps this honest if a future tao stops asking: the
/// expectation expires instead of eating the first real request of the session.
#[cfg(target_os = "ios")]
fn startup_scene_artifact() -> bool {
    static EXPECTED: AtomicBool = AtomicBool::new(true);
    const STARTUP_WINDOW: std::time::Duration = std::time::Duration::from_secs(15);

    let Some(started) = STARTED_AT.get() else {
        return false;
    };
    if started.elapsed() > STARTUP_WINDOW {
        return false;
    }
    EXPECTED.swap(false, Ordering::AcqRel)
}

/// Update the native window title and refresh the Window menu list.
/// Called from the frontend whenever the document title changes.
#[tauri::command]
async fn set_window_title(window: tauri::WebviewWindow, title: String) -> Result<(), String> {
    #[cfg(desktop)]
    {
        let display_title = if title.is_empty() { "OpenDraft".to_string() } else { format!("{} — OpenDraft", title) };
        window.set_title(&display_title).map_err(|e| format!("{}", e))?;
        // Rebuild the Window menu to reflect current window titles
        let app = window.app_handle();
        if let Some(menu) = app.menu() {
            rebuild_window_menu(app, &menu);
        }
    }
    #[cfg(not(desktop))]
    { let _ = (window, title); }
    Ok(())
}

/// Put the macOS menu bar (App / Edit / Window) into the interface language.
/// Called by the frontend at start-up and whenever the language changes. A
/// no-op on every other platform, which has no native menu bar.
#[tauri::command]
fn set_native_menu_language(app: tauri::AppHandle, lang: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        native_menu::set_language(&lang);
        let menu = native_menu::build(&app).map_err(|e| format!("{}", e))?;
        app.set_menu(menu.clone()).map_err(|e| format!("{}", e))?;
        // The rebuilt menu has no list of open windows yet.
        rebuild_window_menu(&app, &menu);
    }
    #[cfg(not(target_os = "macos"))]
    { let _ = (app, lang); }
    Ok(())
}

/// Open a URL in the user's default browser.
#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    // Only allow http/https URLs
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return Err("Only http and https URLs are allowed".to_string());
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&url)
            .spawn()
            .map_err(|e| format!("Failed to open URL: {}", e))?;
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("cmd")
            .args(["/C", "start", "", &url])
            .spawn()
            .map_err(|e| format!("Failed to open URL: {}", e))?;
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(&url)
            .spawn()
            .map_err(|e| format!("Failed to open URL: {}", e))?;
    }
    Ok(())
}

/// Rebuild the Window menu: standard items + list of all open windows.
#[cfg(desktop)]
fn rebuild_window_menu(app: &tauri::AppHandle, _menu: &Menu<tauri::Wry>) {
    #[cfg(not(target_os = "macos"))]
    return;

    #[cfg(target_os = "macos")]
    {
        // Build a fresh Window submenu with standard items + window list
        let mut items: Vec<Box<dyn tauri::menu::IsMenuItem<tauri::Wry>>> = match native_menu::window_items(app) {
            Ok(items) => items,
            Err(e) => {
                eprintln!("[menu] could not build the Window menu: {e}");
                return;
            }
        };

        // Add all open windows
        let windows = app.webview_windows();
        let mut win_entries: Vec<_> = windows.iter()
            .filter(|(label, _)| *label != "splashscreen")
            .collect();
        win_entries.sort_by_key(|(label, _)| label.clone());

        if !win_entries.is_empty() {
            items.push(Box::new(PredefinedMenuItem::separator(app).unwrap()));
            for (label, win) in &win_entries {
                let title = win.title().unwrap_or_else(|_| (*label).clone());
                let item_id = format!("window-list-{}", label);
                if let Ok(mi) = MenuItem::with_id(app, &item_id, &title, true, None::<&str>) {
                    items.push(Box::new(mi));
                }
            }
        }

        // Convert to references for Submenu::with_items
        let item_refs: Vec<&dyn tauri::menu::IsMenuItem<tauri::Wry>> = items.iter()
            .map(|b| b.as_ref())
            .collect();

        if let Ok(new_window_sub) = Submenu::with_id_and_items(app, native_menu::WINDOW_MENU_ID, native_menu::current().window, true, &item_refs) {
            // Replace the Window submenu in the app menu
            if let Some(menu) = app.menu() {
                // Remove old Window submenu and append new one
                if let Ok(menu_items) = menu.items() {
                    for item in &menu_items {
                        if let tauri::menu::MenuItemKind::Submenu(sub) = item {
                            if sub.id().as_ref() == native_menu::WINDOW_MENU_ID {
                                let _ = menu.remove(item);
                                break;
                            }
                        }
                    }
                }
                let _ = menu.append(&new_window_sub);
            }
        }
    }
}

/// Whether a second window is something this device can actually show.
///
/// Always true on desktop. On iPadOS it reports `UIApplication.supportsMultiple
/// Scenes`, which is false on iPhone — there a new window would be attached to
/// the one scene and simply cover the document the writer was editing, with no
/// way back. Android needs API 32+, where the system can put two of the app's
/// activities on screen at once.
///
/// The menu hides "New Window" when this is false, and open_new_window refuses,
/// so neither path can strand the user in a window they cannot leave.
#[tauri::command]
async fn supports_multiple_windows(app: tauri::AppHandle) -> bool {
    app.supports_multiple_windows()
}

/// Number of extra activities declared in AndroidManifest.xml (WindowActivity1
/// upwards). Android identifies a window by its activity *class*, so the ceiling
/// is however many classes the manifest declares — see android-src/.
#[cfg(target_os = "android")]
const ANDROID_EXTRA_WINDOWS: u32 = 3;

/// One of the app's open windows, for the "already open over there" prompt.
#[derive(serde::Serialize)]
struct WindowInfo {
    label: String,
    title: String,
}

// ── Which iPadOS scene each window lives in ───────────────────────────────
//
// tao's scene delegate ignores sceneDidDisconnect, so closing a window with the
// iPadOS window control leaves it in Tauri's list — alive as far as the app is
// concerned, and gone as far as the writer is concerned. That is not a cosmetic
// difference: the frontend uses that list to decide whether a screenplay is
// still open somewhere, so a closed window went on claiming its document
// forever. Reopening the file said "already open in another window", and
// switching to it then reported that the window was gone.
//
// So the app keeps its own map. A window's scene is bound shortly after it is
// created (the scene is requested from the system and arrives asynchronously,
// so this cannot be read straight after build()), and a window whose scene has
// since disconnected is treated as closed.

#[cfg(target_os = "ios")]
static WINDOW_SCENES: Mutex<Option<std::collections::BTreeMap<String, String>>> =
    Mutex::new(None);

/// Identifiers of every window scene the system currently has connected.
#[cfg(target_os = "ios")]
fn connected_scene_ids() -> Vec<String> {
    let Some(joined) = (unsafe { take_ios_string(ios_connected_scene_ids()) }) else {
        return Vec::new();
    };
    joined
        .split(',')
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .collect()
}

/// Remember which scene a newly created window landed in.
///
/// Retried rather than read once: the scene is requested from the system and
/// connects a moment later, and the window is attached to it only then. The
/// free scene is the one no window has claimed yet — windows are created one at
/// a time, in response to a person, so there is never a second candidate.
#[cfg(target_os = "ios")]
fn bind_window_scene(label: String) {
    std::thread::spawn(move || {
        for delay_ms in [300, 700, 1500, 3000] {
            std::thread::sleep(std::time::Duration::from_millis(delay_ms));

            let ids = connected_scene_ids();
            if ids.is_empty() {
                continue;
            }
            let mut guard = match WINDOW_SCENES.lock() {
                Ok(guard) => guard,
                Err(_) => return,
            };
            let map = guard.get_or_insert_with(Default::default);
            if map.contains_key(&label) {
                return;
            }
            let taken: std::collections::BTreeSet<&String> = map.values().collect();
            if let Some(free) = ids.iter().find(|id| !taken.contains(id)) {
                eprintln!("[multi-window] {} is in scene {}", label, free);
                map.insert(label, free.clone());
                return;
            }
        }
        eprintln!("[multi-window] could not tell which scene {} landed in", label);
    });
}

/// Labels whose scene has gone away, and which are therefore closed windows.
#[cfg(target_os = "ios")]
fn ghost_window_labels() -> Vec<String> {
    let ids = connected_scene_ids();
    // No answer from UIKit is not evidence that every window has closed.
    if ids.is_empty() {
        return Vec::new();
    }
    let Ok(mut guard) = WINDOW_SCENES.lock() else {
        return Vec::new();
    };
    let Some(map) = guard.as_mut() else {
        return Vec::new();
    };

    let ghosts: Vec<String> = map
        .iter()
        .filter(|(_, scene)| !ids.contains(scene))
        .map(|(label, _)| label.clone())
        .collect();
    for label in &ghosts {
        map.remove(label);
    }
    ghosts
}

/// The windows that exist right now.
///
/// The frontend keeps its own note of which document each window is showing,
/// but it cannot tell a window that closed from one that is still open — that
/// answer only exists here. Anything not in this list is a stale note.
#[tauri::command]
async fn list_windows(app: tauri::AppHandle) -> Vec<WindowInfo> {
    app.webview_windows()
        .iter()
        .filter(|(label, _)| *label != "splashscreen" && !label.starts_with("panel-"))
        .map(|(label, window)| WindowInfo {
            label: label.clone(),
            title: window.title().unwrap_or_else(|_| label.clone()),
        })
        .collect()
}

/// Run `work` on the main thread, where the panel windows live, and wait for
/// its answer.
#[cfg(desktop)]
fn on_main_thread<T: Send + 'static>(
    window: &tauri::WebviewWindow,
    work: impl FnOnce() -> T + Send + 'static,
) -> Result<T, String> {
    let (tx, rx) = std::sync::mpsc::channel();
    window
        .run_on_main_thread(move || {
            let _ = tx.send(work());
        })
        .map_err(|e| format!("Could not reach the window: {}", e))?;
    rx.recv().map_err(|_| "The window did not answer.".to_string())
}

/// The page has just opened a panel window (panelPopoutStore.ts): name it
/// `id` and put it at `frame` — exactly, on any display, which the page's own
/// window.open() features cannot do in the macOS web view. False when the app
/// does not manage that window (Windows: the browser engine does it all); the
/// page then works with window.screenX and friends instead.
#[tauri::command]
async fn panel_window_opened(
    window: tauri::WebviewWindow,
    id: String,
    frame: Option<FrameArg>,
    content: Option<bool>,
    area: Option<FrameArg>,
    viewport: Option<(f64, f64)>,
) -> Result<bool, String> {
    #[cfg(desktop)]
    {
        let editor = window.label().to_string();
        // Only macOS measures the area below, and so changes these.
        #[cfg_attr(not(target_os = "macos"), allow(unused_mut))]
        let mut frame = frame.map(|f| panel_windows::Frame { left: f.left, top: f.top, width: f.width, height: f.height });
        #[cfg_attr(not(target_os = "macos"), allow(unused_mut))]
        let mut content = content.unwrap_or(false);
        // The panel's place in the editor page, measured on screen by the
        // page's own web view: the page's own guess at where it sits on
        // screen is off by the menu bar on macOS.
        #[cfg(target_os = "macos")]
        if let (Some(a), Some(viewport)) = (area, viewport) {
            let a = panel_windows::Frame { left: a.left, top: a.top, width: a.width, height: a.height };
            let (tx, rx) = std::sync::mpsc::channel();
            let asked = window.with_webview(move |webview| {
                let _ = tx.send(panel_windows::page_area_on_screen(webview.inner(), a, viewport));
            });
            match asked.map(|()| rx.recv_timeout(std::time::Duration::from_secs(1))) {
                Ok(Ok(Some(exact))) => {
                    frame = Some(exact);
                    content = true;
                }
                other => eprintln!("[panels] Could not measure the panel's place in the page: {other:?}"),
            }
        }
        #[cfg(not(target_os = "macos"))]
        let _ = (area, viewport);
        // The window is adopted on the main thread just after it is built; a
        // page that asks first is answered once that has happened.
        for attempt in 0..3 {
            if attempt > 0 {
                std::thread::sleep(std::time::Duration::from_millis(100));
            }
            let (e, i) = (editor.clone(), id.clone());
            if on_main_thread(&window, move || panel_windows::tag(&e, &i, frame, content))? {
                return Ok(true);
            }
        }
        Ok(false)
    }
    #[cfg(not(desktop))]
    {
        let _ = (window, id, frame, content, area, viewport);
        Ok(false)
    }
}

#[derive(serde::Deserialize, serde::Serialize, Clone, Copy)]
struct FrameArg {
    left: f64,
    top: f64,
    width: f64,
    height: f64,
}

#[derive(serde::Serialize)]
struct PanelFrame {
    id: String,
    #[serde(flatten)]
    frame: FrameArg,
}

/// A panel window message from the page, into the app's log: the web view's
/// console cannot be read in a release build.
#[tauri::command]
fn panel_window_log(window: tauri::WebviewWindow, level: String, message: String) {
    let message: String = message.chars().take(600).collect();
    eprintln!("[{}] {} {}", window.label(), level, message);
}

/// Bring one of the calling editor window's panel windows forward. The page's
/// own window.focus() does nothing for these windows in the macOS web view.
#[tauri::command]
async fn focus_panel_window(window: tauri::WebviewWindow, id: String) -> Result<bool, String> {
    #[cfg(desktop)]
    {
        let editor = window.label().to_string();
        on_main_thread(&window, move || panel_windows::focus(&editor, &id))
    }
    #[cfg(not(desktop))]
    {
        let _ = (window, id);
        Ok(false)
    }
}

/// Where the calling editor window's panel windows are, for the page to
/// remember (it cannot read that from the macOS web view itself).
#[tauri::command]
async fn panel_window_frames(window: tauri::WebviewWindow) -> Result<Vec<PanelFrame>, String> {
    #[cfg(desktop)]
    {
        let editor = window.label().to_string();
        let frames = on_main_thread(&window, move || panel_windows::frames(&editor))?;
        Ok(frames
            .into_iter()
            .map(|(id, f)| PanelFrame { id, frame: FrameArg { left: f.left, top: f.top, width: f.width, height: f.height } })
            .collect())
    }
    #[cfg(not(desktop))]
    {
        let _ = window;
        Ok(Vec::new())
    }
}

/// Bring a window to the front.
///
/// The answer to "this screenplay is already open in another window" — the one
/// that avoids a second editor autosaving over the first.
#[tauri::command]
async fn focus_window(app: tauri::AppHandle, label: String) -> Result<(), String> {
    let window = app
        .get_webview_window(&label)
        .ok_or_else(|| "That window has since been closed.".to_string())?;

    #[cfg(desktop)]
    {
        let _ = window.unminimize();
        let _ = window.show();
        window
            .set_focus()
            .map_err(|e| format!("Could not switch windows: {}", e))?;
    }
    // On iPadOS a window is a scene, and only the system can move one to the
    // front — asking is the whole of the API.
    #[cfg(target_os = "ios")]
    {
        let _ = &window;
        let scene = WINDOW_SCENES
            .lock()
            .ok()
            .and_then(|guard| guard.as_ref().and_then(|map| map.get(&label).cloned()));

        let activated = match scene {
            Some(id) => {
                let c_id = std::ffi::CString::new(id).map_err(|_| "Invalid scene id".to_string())?;
                unsafe { ios_activate_scene_id(c_id.as_ptr()) }
            }
            // No mapping — the window predates the map, or its scene never
            // reported in. "The window that is not this one" is right whenever
            // there are two, which is the case this prompt is about.
            None => unsafe { ios_activate_other_scene() },
        };
        if activated != 1 {
            return Err(
                "The other window is no longer open. Use the app switcher to find it.".to_string(),
            );
        }
    }
    // Android has no equivalent: an Activity cannot pull itself to the front
    // without an intent from the one that started it, and tao does not expose
    // that. The prompt still says where the document is; the writer switches
    // with the platform's own app switcher.
    #[cfg(target_os = "android")]
    {
        let _ = &window;
        return Err("Switch windows using the Android app switcher.".to_string());
    }
    #[cfg(not(target_os = "android"))]
    Ok(())
}

#[tauri::command]
async fn open_new_window(app: tauri::AppHandle, window: tauri::WebviewWindow) -> Result<(), String> {
    #[cfg(mobile)]
    let _ = &window;
    if !app.supports_multiple_windows() {
        return Err("This device can only show one OpenDraft window at a time.".to_string());
    }

    // Android identifies a window by its Activity class, so the label is tied to
    // a numbered slot rather than to a counter that only ever climbs: closing
    // the second window has to give WindowActivity1 back, or a writer who opens
    // and closes windows a few times runs out of them.
    #[cfg(target_os = "android")]
    let label = {
        let open = app.webview_windows();
        let slot = (1..=ANDROID_EXTRA_WINDOWS)
            .find(|n| !open.contains_key(&format!("main-{}", n)))
            .ok_or_else(|| {
                format!(
                    "OpenDraft can have {} windows open at once on Android.",
                    ANDROID_EXTRA_WINDOWS + 1
                )
            })?;
        format!("main-{}", slot)
    };
    #[cfg(not(target_os = "android"))]
    let label = format!("main-{}", WINDOW_COUNTER.fetch_add(1, Ordering::Relaxed));

    // Use "/" so BrowserRouter matches the root route (not "/index.html")
    let url = tauri::WebviewUrl::App("/".into());
    // iOS adds nothing to the builder; the platform blocks below are what use
    // the binding, so on iOS it reads as an unnecessary `mut`.
    #[allow(unused_mut)]
    let mut builder = tauri::WebviewWindowBuilder::new(&app, &label, url);
    // .title(), .inner_size(), .min_inner_size(), .resizable() are desktop-only
    #[cfg(desktop)]
    {
        builder = builder
            .title("OpenDraft")
            .visible(false)
            .inner_size(1280.0, 800.0)
            .min_inner_size(800.0, 600.0)
            .resizable(true);
    }
    // iOS needs nothing here: a window built without a scene of its own asks the
    // system for one, which is exactly what a new iPad window is. On Android the
    // window *is* an Activity, so it has to name a class the manifest declares.
    #[cfg(target_os = "android")]
    {
        builder = builder.activity_name(label.replace("main-", "WindowActivity"));
    }
    #[cfg(desktop)]
    {
        builder = desktop_windows::with_panel_windows(builder, &label);
    }
    let _window = builder
        .build()
        .map_err(|e| format!("Failed to create window: {}", e))?;
    // Placement and GTK access both belong on the UI thread. Keep the new
    // window hidden until it is fitted to the invoking window's display.
    #[cfg(desktop)]
    {
        let target = _window.clone();
        if let Err(error) = _window.run_on_main_thread(move || {
            #[cfg(target_os = "linux")]
            prepare_linux_window(&target);
            desktop_windows::show_new(&target, Some(&window));
        }) {
            let _ = _window.close();
            return Err(format!("Failed to place window: {error}"));
        }
    }
    #[cfg(target_os = "ios")]
    bind_window_scene(label.clone());
    // Refresh window list in the Window menu
    #[cfg(desktop)]
    if let Some(menu) = app.menu() {
        rebuild_window_menu(&app, &menu);
    }
    Ok(())
}

/// Called on the UI thread immediately after a native window is built: the
/// title bar's buttons on Wayland, and the themed arrow on X11.
#[cfg(target_os = "linux")]
fn prepare_linux_window(window: &tauri::WebviewWindow) {
    match window.gtk_window() {
        Ok(native) => {
            linux_titlebar::enable_header_buttons(&native);
            linux_cursor::use_themed_arrow(&native);
        }
        Err(error) => eprintln!("[window] Could not access the Linux window: {error}"),
    }
}

/// Kernel drivers whose Mesa stack hands WebKitGTK working DMA-BUFs.
#[cfg(target_os = "linux")]
const DMABUF_SAFE_DRIVERS: &[&str] = &["i915", "xe", "amdgpu"];

/// WebKitGTK renders the window on the GPU, and some Linux drivers can't take it.
/// Its DMA-BUF renderer leaves a blank window on a range of drivers, and nouveau
/// (old NVIDIA cards the proprietary driver no longer supports) can lock the GPU
/// outright, freezing the whole desktop (issue #132).
///
/// Switching DMA-BUF off is not free, though: on a current WebKitGTK it is the
/// accelerated path on Wayland, and without it every frame is painted the slow
/// way. Typing in a long script then lags badly while the rest of the window
/// still feels fine (issue #229, Fedora + Wayland on i915). So it is only kept
/// on when every card is on a driver known to handle it; anything else — NVIDIA
/// in a hybrid laptop, a VM's virtual GPU, or nothing detected — stays off.
///
/// Both are WebKit's own switches, so a variable the user has already set, `=0`
/// included, is left alone.
#[cfg(target_os = "linux")]
fn webkit_env_for_drivers(drivers: &[String]) -> Vec<(&'static str, &'static str)> {
    let mut vars = Vec::new();
    let dmabuf_safe = !drivers.is_empty()
        && drivers.iter().all(|d| DMABUF_SAFE_DRIVERS.contains(&d.as_str()));
    if !dmabuf_safe {
        vars.push(("WEBKIT_DISABLE_DMABUF_RENDERER", "1"));
    }
    if drivers.iter().any(|d| d == "nouveau") {
        vars.push(("WEBKIT_DISABLE_COMPOSITING_MODE", "1"));
    }
    vars
}

/// Kernel drivers bound to the machine's DRM cards, e.g. ["nouveau"] or ["i915", "nvidia"].
#[cfg(target_os = "linux")]
fn drm_drivers() -> Vec<String> {
    let entries = match std::fs::read_dir("/sys/class/drm") {
        Ok(entries) => entries,
        Err(e) => {
            eprintln!("[gpu] Could not read /sys/class/drm: {}", e);
            return Vec::new();
        }
    };
    let mut drivers: Vec<String> = entries
        .flatten()
        .filter_map(|entry| {
            // card0, card1… — not the connectors (card0-HDMI-A-1) or render nodes
            let name = entry.file_name().to_string_lossy().into_owned();
            if !name.starts_with("card") || name.contains('-') {
                return None;
            }
            let target = std::fs::read_link(entry.path().join("device/driver")).ok()?;
            Some(target.file_name()?.to_string_lossy().into_owned())
        })
        .collect();
    drivers.sort();
    drivers.dedup();
    drivers
}

#[cfg(target_os = "linux")]
fn configure_webkit_rendering() {
    let drivers = drm_drivers();
    eprintln!("[gpu] DRM drivers: {:?}", drivers);
    for (key, value) in webkit_env_for_drivers(&drivers) {
        match std::env::var_os(key) {
            Some(existing) => eprintln!("[gpu] {} already set to {:?}, leaving it", key, existing),
            None => {
                // Runs first thing in run(), before Tauri or WebKit start any threads.
                std::env::set_var(key, value);
                eprintln!("[gpu] Set {}={}", key, value);
            }
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "linux")]
    configure_webkit_rendering();

    #[cfg(target_os = "ios")]
    let _ = STARTED_AT.set(std::time::Instant::now());

    let builder = tauri::Builder::default()
        // ── Plugins (available on all platforms) ────────────────────────
        .plugin(
            tauri_plugin_sql::Builder::default()
                .build(),
        )
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        // ── Asset protocol: serve local files for convertFileSrc() URLs ──
        .register_uri_scheme_protocol("asset", |_app, request| {
            let uri = request.uri();
            let raw_path = uri.path();
            let file_path = asset_file_path(raw_path);
            let file_path = file_path.as_path();

            // Build a Response without unwrapping — a panic here aborts the
            // whole process because [profile.release] panic = "abort".
            let build_response = |status: u16, mime: &str, body: Vec<u8>| {
                tauri::http::Response::builder()
                    .status(status)
                    .header("Content-Type", mime)
                    .header("Access-Control-Allow-Origin", "*")
                    .body(body)
                    .unwrap_or_else(|_| {
                        tauri::http::Response::new(Vec::new())
                    })
            };
            match std::fs::read(file_path) {
                Ok(data) => build_response(200, guess_mime(file_path), data),
                Err(e) => {
                    eprintln!("[asset] Failed to read {}: {}", file_path.display(), e);
                    build_response(404, "text/plain", Vec::new())
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            #[cfg(all(target_os = "macos", feature = "mac-updater"))]
            mac_update::stage_mac_update,
            #[cfg(all(target_os = "macos", feature = "mac-updater"))]
            mac_update::install_mac_update,
            #[cfg(not(all(target_os = "macos", feature = "mac-updater")))]
            stage_mac_update,
            request_store_review,
            same_file_path,
            save_text_to_path,
            save_binary_to_path,
            read_text_file,
            read_binary_file,
            read_file_in_folder,
            list_dir_entries,
            ensure_dir,
            delete_file,
            save_text_atomic,
            probe_directory,
            stat_path,
            rename_path,
            read_text_path,
            reveal_path,
            http_fetch,
            fetch_link_preview,
            get_opened_file,
            read_content_uri,
            read_content_uri_bytes,
            read_clipboard_html,
            list_source_backups,
            read_source_backup,
            write_content_uri,
            write_content_uri_bytes,
            ios_save_and_share,
            ios_save_and_share_binary,
            ios_start_document_pick,
            ios_poll_document_pick,
            ios_read_in_place,
            ios_write_in_place,
            ios_read_in_place_bytes,
            ios_write_in_place_bytes,
            ios_start_folder_pick,
            ios_backup_write,
            ios_backup_list,
            ios_backup_read,
            ios_backup_delete,
            ios_backup_probe,
            android_save_and_share,
            android_save_and_share_binary,
            android_print_pdf,
            android_pick_file,
            android_get_picked_file,
            android_check_new_intent,
            android_pick_backup_folder,
            android_get_picked_backup_folder,
            android_backup_write,
            android_backup_list,
            android_backup_delete,
            android_backup_probe,
            open_new_window,
            supports_multiple_windows,
            list_windows,
            focus_window,
            focus_panel_window,
            panel_window_opened,
            panel_window_frames,
            panel_window_log,
            set_window_title,
            set_native_menu_language,
            open_url,
            fold::fold_watch_start,
            dictation::dictation_native_start,
            dictation::dictation_native_stop,
            dictation::dictation_native_cancel,
            dictation::dictation_native_poll,
            tts::tts_native_voices,
            tts::tts_native_speak,
            tts::tts_native_poll,
            tts::tts_native_stop,
            tts::tts_table_read,
            tts::tts_speech_server_request,
            system_fonts::system_font_for_text,
        ]);

        // ── Native menu (desktop only) ────────────────────────────────
        // macOS: App menu + Edit menu (Cmd+C/V/X/A/Z) + Window menu.
        //        The Edit menu is required for clipboard & undo shortcuts
        //        to reach the webview on macOS.
        // Windows/Linux: empty menu — no native menu bar shown.
        // Mobile (iOS/Android): no menu support — .menu() is not available.
        #[cfg(desktop)]
        let builder = builder.menu(|app_handle| {
            #[cfg(target_os = "macos")]
            {
                // App, Edit and Window — in the writer's language once the
                // frontend has said which (set_native_menu_language), English
                // until then. See native_menu.rs.
                native_menu::build(app_handle)
            }
            #[cfg(not(target_os = "macos"))]
            {
                Menu::new(app_handle)
            }
        });

    #[cfg(desktop)]
    let builder = builder.plugin(
        tauri_plugin_window_state::Builder::default()
            .with_state_flags(desktop_windows::state_flags())
            // Restore the startup mode explicitly after applying normal bounds.
            .skip_initial_state("main")
            .with_filter(|label| label == "main")
            .build(),
    );

    #[cfg(all(target_os = "macos", feature = "mac-updater"))]
    let builder = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(mac_update::Pending::default());

    let builder = builder.setup(|app| {
            #[cfg(desktop)]
            {
                // Before anything looks the startup window up.
                desktop_windows::create_main(app.handle())?;
                desktop_windows::setup(app.handle());
            }
            // Native decorations exist now, before the splash transition and
            // independently of whether any web content commits successfully.
            // This also covers Linux file-association launches via CLI args.
            #[cfg(target_os = "linux")]
            for window in app.webview_windows().values() {
                prepare_linux_window(window);
            }

            // Ensure user data directory exists
            let app_data_dir = app
                .path()
                .app_data_dir()
                .expect("failed to resolve app data directory");
            std::fs::create_dir_all(&app_data_dir).ok();

            eprintln!("OpenDraft starting — local SQLite storage");
            eprintln!("Data dir: {}", app_data_dir.display());

            // ── Check for file association launch ──────────────────────────
            // `mut` is used on desktop, which fills this from the CLI args
            // below. Android resolves its intent lazily instead, so nothing
            // writes to it there.
            #[allow(unused_mut)]
            let mut pending: Option<String> = None;

            // Windows/Linux: check CLI args
            #[cfg(not(any(target_os = "ios", target_os = "android")))]
            {
                let args: Vec<String> = std::env::args().collect();
                if args.len() > 1 {
                    let path = &args[1];
                    if is_openable_file(path) && std::path::Path::new(path).is_file() {
                        eprintln!("File association launch: {}", path);
                        pending = Some(path.clone());
                    }
                }
            }

            // Android's launching intent is deliberately NOT read here.
            //
            // setup() runs before tao's Android glue has registered the JNI VM,
            // so ndk_context::android_context() panics with "android context
            // was not initialized" — and `panic = "abort"` turns that into a
            // SIGABRT that kills the app on every cold start. (tao 0.34 happened
            // to initialize early enough for this to work; 0.35 does not.)
            //
            // The intent is read lazily instead, on the first get_opened_file
            // call, which can only arrive once the webview is running and the
            // context therefore exists.

            // Clone before moving into managed state (needed for Android re-emit)
            #[cfg(target_os = "android")]
            let android_pending = pending.clone();

            app.manage(PendingFile(Mutex::new(pending)));

            // The main window is in the first scene; binding it now means the
            // map covers every window, so a closed one can always be told from
            // an open one (see WINDOW_SCENES).
            #[cfg(target_os = "ios")]
            bind_window_scene("main".to_string());

            // Android: emit open-file events with delays for the JS listener
            // (RunEvent::Opened is not available on Android)
            #[cfg(target_os = "android")]
            {
                if let Some(uri) = android_pending {
                    let handle = app.handle().clone();
                    std::thread::spawn(move || {
                        for delay_ms in [500, 1500, 3000] {
                            std::thread::sleep(std::time::Duration::from_millis(delay_ms));
                            eprintln!("[file-assoc] Android re-emit open-file after {}ms", delay_ms);
                            let _ = handle.emit_to("main", "open-file", &uri);
                        }
                    });
                }
            }

            // ── Desktop: show splash then transition to main window ───
            #[cfg(not(target_os = "ios"))]
            #[cfg(not(target_os = "android"))]
            {
                let splash = app.get_webview_window("splashscreen");
                let main_window = app.get_webview_window("main");

                std::thread::spawn(move || {
                    // Brief splash display — no backend to wait for
                    std::thread::sleep(std::time::Duration::from_millis(500));

                    if let Some(main) = main_window {
                        desktop_windows::show_startup(&main);
                    }
                    if let Some(sp) = splash {
                        let _ = sp.close();
                    }
                    // Mark app as ready — subsequent file opens go to new windows
                    APP_READY.store(true, Ordering::Release);
                });
            }

            Ok(())
        });

    // Handle Window menu clicks to focus the selected window
    #[cfg(desktop)]
    let builder = builder.on_menu_event(|app, event| {
        let id = event.id().0.as_str();
        if let Some(label) = id.strip_prefix("window-list-") {
            if let Some(win) = app.get_webview_window(label) {
                let _ = win.unminimize();
                let _ = win.show();
                let _ = win.set_focus();
            }
        }
    })
    .on_window_event(|window, event| {
        desktop_windows::on_window_event(window, event);
        if let tauri::WindowEvent::Destroyed = event {
            let app = window.app_handle();
            if let Some(menu) = app.menu() {
                rebuild_window_menu(app, &menu);
            }
        }
    });

    #[cfg(target_os = "android")]
    let builder = builder.on_window_event(|window, event| {
        if let tauri::WindowEvent::Destroyed = event {
            let request = serde_json::json!({ "action": "release", "owner": window.label() });
            let _ = android_static_call("ttsTableReadRequest", &[&request.to_string()]);
        }
    });

    let app = builder
        .build(tauri::generate_context!())
        .unwrap_or_else(|e| {
            let msg = format!("FATAL: Failed to build Tauri app: {}", e);
            eprintln!("{}", msg);
            let _ = std::fs::write("/tmp/opendraft_crash.log", &msg);
            panic!("{}", msg);
        });

    app.run(|_app_handle, _event| {
        #[cfg(desktop)]
        if matches!(_event, tauri::RunEvent::Exit) {
            desktop_windows::on_exit(_app_handle);
        }
        // ── A window for a scene the system asked for (iPad, issue #63) ──
        //
        // Fires when iPadOS creates a scene OpenDraft did not ask for itself:
        // dragging the app icon into Split View, "Open in New Window" from the
        // app switcher, or a second document opened from Files. The scene
        // arrives empty and stays blank unless a window is built for it — tao
        // attaches the next window created to the waiting scene.
        //
        // Windows opened from inside the app go through open_new_window and are
        // not reported here.
        #[cfg(target_os = "ios")]
        if let tauri::RunEvent::SceneRequested { .. } = &_event {
            // Startup asks the system for one scene it turns out not to need —
            // see ios_discard_empty_scene. Filling it would greet the writer
            // with two windows of the same blank screenplay on every launch,
            // and with two connections to the local database, which is what
            // "database is locked" on first run was.
            if startup_scene_artifact() {
                eprintln!("[multi-window] ignoring the scene left over from startup");
                unsafe { ios_discard_empty_scene() };
                return;
            }

            let count = WINDOW_COUNTER.fetch_add(1, Ordering::Relaxed);
            let label = format!("main-{}", count);
            eprintln!("[multi-window] scene requested, building window {}", label);
            let url = tauri::WebviewUrl::App("/".into());
            match tauri::WebviewWindowBuilder::new(_app_handle, &label, url).build() {
                Ok(_) => bind_window_scene(label.clone()),
                // The scene is left blank rather than the app taken down: the
                // window the user already had keeps working.
                Err(e) => eprintln!("[multi-window] failed to build window for scene: {}", e),
            }
        }

        // ── Handle file association open events (macOS + iOS) ──────
        // Note: Android does NOT support RunEvent::Opened — intent data is
        // handled in setup() via android_get_intent_data() instead.
        #[cfg(any(target_os = "macos", target_os = "ios"))]
        if let tauri::RunEvent::Opened { urls } = &_event {
            for url in urls {
                if let Ok(path) = url.to_file_path() {
                    let mut path_str = path.to_string_lossy().to_string();
                    if !is_openable_file(&path_str) {
                        continue;
                    }

                    // On iOS, copy the file to the app's temp directory using
                    // security-scoped access. Files from the Files app require
                    // startAccessingSecurityScopedResource before reading/copying.
                    // Files from WhatsApp etc. land in Documents/Inbox (already
                    // in sandbox) so the copy succeeds either way.
                    #[cfg(target_os = "ios")]
                    {
                        let temp_dir = std::env::temp_dir();
                        let fname = path.file_name().unwrap_or_default();
                        let temp_path = temp_dir.join(fname);
                        let c_src = std::ffi::CString::new(path_str.as_bytes()).ok();
                        let c_dst = std::ffi::CString::new(temp_path.to_string_lossy().as_bytes()).ok();
                        let copied = match (c_src, c_dst) {
                            (Some(src), Some(dst)) => unsafe {
                                ios_copy_file_scoped(src.as_ptr(), dst.as_ptr()) == 1
                            },
                            _ => false,
                        };
                        if copied {
                            eprintln!("[file-assoc] iOS: copied to sandbox temp: {}", temp_path.display());
                            path_str = temp_path.to_string_lossy().to_string();
                        } else {
                            eprintln!("[file-assoc] iOS: scoped copy failed, trying std::fs::copy");
                            match std::fs::copy(&path, &temp_path) {
                                Ok(_) => {
                                    eprintln!("[file-assoc] iOS: std::fs::copy succeeded: {}", temp_path.display());
                                    path_str = temp_path.to_string_lossy().to_string();
                                }
                                Err(e) => {
                                    eprintln!("[file-assoc] iOS: all copy attempts failed ({}), using original", e);
                                }
                            }
                        }
                    }

                    eprintln!("[file-assoc] RunEvent::Opened: {}", path_str);

                    // Desktop warm start: open file in a new window
                    #[cfg(desktop)]
                    if APP_READY.load(Ordering::Acquire) {
                        eprintln!("[file-assoc] App already running — opening in new window");
                        let count = WINDOW_COUNTER.fetch_add(1, Ordering::Relaxed);
                        let label = format!("main-{}", count);
                        let url = tauri::WebviewUrl::App("/".into());
                        let origin = desktop_windows::file_open_origin(_app_handle);
                        match tauri::WebviewWindowBuilder::new(_app_handle, &label, url)
                            .title("OpenDraft")
                            .visible(false)
                            .inner_size(1280.0, 800.0)
                            .min_inner_size(800.0, 600.0)
                            .resizable(true)
                            // HTML5 drag and drop, as every other window (desktop_windows::with_panel_windows).
                            .disable_drag_drop_handler()
                            .build()
                        {
                            Ok(_new_win) => {
                                desktop_windows::show_new(&_new_win, origin.as_ref());
                                // Use emit_to with the label to target ONLY the new window.
                                // WebviewWindow::emit() broadcasts to all windows.
                                let handle = _app_handle.clone();
                                let target_label = label.clone();
                                let path_for_emit = path_str.clone();
                                std::thread::spawn(move || {
                                    for delay_ms in [500, 1500, 3000] {
                                        std::thread::sleep(std::time::Duration::from_millis(delay_ms));
                                        let _ = handle.emit_to(&target_label, "open-file", &path_for_emit);
                                    }
                                });
                                continue; // skip the old broadcast path
                            }
                            Err(e) => {
                                eprintln!("[file-assoc] Failed to create new window: {}", e);
                                // Fall through to old behavior
                            }
                        }
                    }

                    // Cold start / iOS / fallback: load into the main window
                    // Store in pending state so frontend can retrieve it
                    if let Some(state) = _app_handle.try_state::<PendingFile>() {
                        *state.0.lock().unwrap() = Some(path_str.clone());
                    }

                    // Emit to the main window only (not all windows)
                    let _ = _app_handle.emit_to("main", "open-file", &path_str);

                    // Re-emit after delays to handle cold-start timing
                    // The WebView may not have loaded JS listeners yet
                    let handle = _app_handle.clone();
                    let path_for_retry = path_str.clone();
                    std::thread::spawn(move || {
                        for delay_ms in [500, 1500, 3000] {
                            std::thread::sleep(std::time::Duration::from_millis(delay_ms));
                            eprintln!("[file-assoc] re-emit open-file after {}ms", delay_ms);
                            let _ = handle.emit_to("main", "open-file", &path_for_retry);
                        }
                    });
                }
            }
        }
    });
}

#[cfg(all(test, target_os = "linux"))]
mod webkit_env_tests {
    use super::webkit_env_for_drivers;

    fn drivers(names: &[&str]) -> Vec<String> {
        names.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn intel_and_amd_keep_the_dmabuf_renderer() {
        // Issue #229: forcing it off on i915 made typing lag under Wayland.
        assert!(webkit_env_for_drivers(&drivers(&["i915"])).is_empty());
        assert!(webkit_env_for_drivers(&drivers(&["xe"])).is_empty());
        assert!(webkit_env_for_drivers(&drivers(&["amdgpu"])).is_empty());
        assert!(webkit_env_for_drivers(&drivers(&["amdgpu", "i915"])).is_empty());
    }

    #[test]
    fn other_or_unknown_drivers_disable_the_dmabuf_renderer() {
        let off = vec![("WEBKIT_DISABLE_DMABUF_RENDERER", "1")];
        // Hybrid laptop with the proprietary NVIDIA driver alongside Intel.
        assert_eq!(webkit_env_for_drivers(&drivers(&["i915", "nvidia"])), off);
        assert_eq!(webkit_env_for_drivers(&drivers(&["nvidia"])), off);
        // Virtual GPUs, and a machine where /sys/class/drm said nothing.
        assert_eq!(webkit_env_for_drivers(&drivers(&["virtio_gpu"])), off);
        assert_eq!(webkit_env_for_drivers(&drivers(&["vmwgfx"])), off);
        assert_eq!(webkit_env_for_drivers(&[]), off);
    }

    #[test]
    fn nouveau_also_disables_compositing() {
        let vars = webkit_env_for_drivers(&drivers(&["i915", "nouveau"]));
        assert!(vars.contains(&("WEBKIT_DISABLE_COMPOSITING_MODE", "1")));
        assert!(vars.contains(&("WEBKIT_DISABLE_DMABUF_RENDERER", "1")));
    }
}

/// The file an `asset://` URL names. convertFileSrc() puts the whole encoded
/// path after the host's slash, so `/home/a.png` arrives as `/%2Fhome%2Fa.png`
/// and `C:\a.png` as `/C%3A%5Ca.png`. Outside Windows the root slash has to go
/// back on: without it the path is relative, and only opens while the working
/// directory happens to be `/`.
fn asset_file_path(url_path: &str) -> std::path::PathBuf {
    let decoded = percent_decode_str(url_path).decode_utf8_lossy();
    let path = decoded.trim_start_matches('/');
    if cfg!(windows) {
        path.into()
    } else {
        format!("/{path}").into()
    }
}

#[cfg(test)]
mod asset_file_path_tests {
    use super::asset_file_path;
    use std::path::Path;

    #[cfg(not(windows))]
    #[test]
    fn stays_absolute() {
        let path = asset_file_path("/%2Fhome%2Fana%2FMy%20Scripts%2Fa.png");
        assert_eq!(path, Path::new("/home/ana/My Scripts/a.png"));
        assert_eq!(asset_file_path("/home/ana/a.png"), Path::new("/home/ana/a.png"));
    }

    #[cfg(windows)]
    #[test]
    fn keeps_the_drive_or_share() {
        assert_eq!(asset_file_path("/C%3A%5CUsers%5Cana%5Ca.png"), Path::new(r"C:\Users\ana\a.png"));
        assert_eq!(asset_file_path("/%5C%5Cserver%5Cshare%5Ca.png"), Path::new(r"\\server\share\a.png"));
    }
}

#[cfg(test)]
mod guess_mime_tests {
    use super::guess_mime;
    use std::path::Path;

    #[test]
    fn a_saved_web_page_is_served_as_html() {
        assert_eq!(guess_mime(Path::new("page.html")), "text/html; charset=utf-8");
        assert_eq!(guess_mime(Path::new("PAGE.HTM")), "text/html; charset=utf-8");
        assert_eq!(guess_mime(Path::new("file.bin")), "application/octet-stream");
    }
}

#[cfg(test)]
mod content_uri_frame_tests {
    use super::frame_content_uri_bytes;

    #[test]
    fn name_length_then_name_then_bytes() {
        let framed = frame_content_uri_bytes("scan.pdf", &[7, 8, 9]);
        assert_eq!(&framed[..2], &[0, 8]);
        assert_eq!(&framed[2..10], b"scan.pdf");
        assert_eq!(&framed[10..], &[7, 8, 9]);
    }

    #[test]
    fn an_overlong_name_is_cut_at_a_character_boundary() {
        // 'é' is two bytes, so 40_000 of them straddle the u16 limit mid-character.
        let name = "é".repeat(40_000);
        let framed = frame_content_uri_bytes(&name, &[1]);
        let len = u16::from_be_bytes([framed[0], framed[1]]) as usize;
        assert_eq!(len, 65_534);
        assert!(std::str::from_utf8(&framed[2..2 + len]).is_ok());
        assert_eq!(&framed[2 + len..], &[1]);
    }
}

#[cfg(test)]
mod http_fetch_tests {
    use super::*;
    use std::io::{Read, Write};

    /// A one-request HTTP server answering with `response`; its address.
    fn serve_once(response: Vec<u8>) -> String {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut request = [0u8; 4096];
            let _ = stream.read(&mut request);
            let _ = stream.write_all(&response);
        });
        format!("http://{}/file", addr)
    }

    fn fetch(url: String, max_bytes: Option<u64>) -> HttpFetchResponse {
        tauri::async_runtime::block_on(http_fetch(url, None, None, None, None, None, None, None, max_bytes)).unwrap()
    }

    fn with_length(body: &[u8]) -> Vec<u8> {
        let mut r = format!("HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len()).into_bytes();
        r.extend_from_slice(body);
        r
    }

    fn chunked(chunks: &[&[u8]]) -> Vec<u8> {
        let mut r = b"HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n".to_vec();
        for c in chunks {
            r.extend_from_slice(format!("{:x}\r\n", c.len()).as_bytes());
            r.extend_from_slice(c);
            r.extend_from_slice(b"\r\n");
        }
        r.extend_from_slice(b"0\r\n\r\n");
        r
    }

    #[test]
    fn reads_a_body_within_the_limit() {
        let res = fetch(serve_once(with_length(b"INT. HARBOUR")), Some(100));
        assert!(!res.too_large);
        assert_eq!(res.body, "INT. HARBOUR");
    }

    #[test]
    fn refuses_a_body_that_says_it_is_over_the_limit() {
        let res = fetch(serve_once(with_length(&[b'x'; 200])), Some(100));
        assert!(res.too_large);
        assert_eq!(res.status, 200);
        assert!(res.body.is_empty());
    }

    #[test]
    fn stops_reading_a_body_that_runs_over_the_limit_unannounced() {
        let res = fetch(serve_once(chunked(&[&[b'x'; 60], &[b'x'; 60]])), Some(100));
        assert!(res.too_large);
        assert!(res.body.is_empty());
    }

    #[test]
    fn reads_everything_without_a_limit() {
        let res = fetch(serve_once(chunked(&[&[b'x'; 60], &[b'x'; 60]])), None);
        assert!(!res.too_large);
        assert_eq!(res.body.len(), 120);
    }
}
