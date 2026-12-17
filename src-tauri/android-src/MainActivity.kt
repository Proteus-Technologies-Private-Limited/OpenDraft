package com.proteus.opendraft

import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.CancellationSignal
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.print.PageRange
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter
import android.print.PrintDocumentInfo
import android.print.PrintManager
import android.provider.DocumentsContract
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import java.io.File
import org.json.JSONArray
import org.json.JSONObject

class MainActivity : TauriActivity() {
    override fun onWebViewCreate(webView: android.webkit.WebView) {
        super.onWebViewCreate(webView)
        FoldPostureBridge.attach(this, webView)
        KeyboardVisibility.attach(webView, this)
    }

    /**
     * Route the system Back button through the WebView's history.
     *
     * TauriActivity turns this off, so Back fell straight through to the
     * default Activity handler and *closed the app* — from Settings, the Beat
     * Board, or any secondary screen, the only "back" gesture on the platform
     * quit and discarded unsaved work. This is the Android form of issue #65.
     *
     * With it on, WryActivity registers a callback that calls goBack() while
     * the WebView has history (OpenDraft is a single-page app, so router
     * navigations are history entries) and only exits at the first screen,
     * which is what Android users expect.
     */
    override val handleBackNavigation: Boolean = true

    /**
     * Back at the first screen puts the app in the background instead of
     * destroying it.
     *
     * Once the WebView has no history left, WryActivity's back callback falls
     * through to `onBackPressed()`, whose default finishes the Activity. On
     * Android that tears down the WebView while the *process* survives — and
     * Wry only builds its WebView from `WryLifecycleObserver.onCreate`, which
     * is registered on `ProcessLifecycleOwner` and so runs once per process and
     * never again. Reopening from the launcher therefore recreated MainActivity
     * around a WebView nothing had rebuilt: a blank white page, with no script
     * and no JS running, until the process was killed by hand. Verified on the
     * emulator — the process id is unchanged across Back and the relaunch.
     *
     * Backgrounding the task keeps process and WebView alive, so reopening
     * resumes the script exactly as leaving by Home already did. If the task
     * cannot be moved (it is not the root of its own task) the default
     * behaviour still runs, rather than leaving Back doing nothing at all.
     */
    @Suppress("DEPRECATION", "MissingSuperCall")
    override fun onBackPressed() {
        if (!moveTaskToBack(true)) {
            super.onBackPressed()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        // Explicit edge-to-edge opt-in with transparent bars using the
        // non-deprecated androidx.activity API. The no-arg enableEdgeToEdge()
        // form triggers Play Console's "Edge-to-edge may not display for all
        // users" warning on apps targeting Android 15+; passing SystemBarStyle
        // explicitly resolves it.
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT),
        )
        super.onCreate(savedInstanceState)
        // A keyboard the writer closed stays closed when the app comes back
        // (see WindowActivities.kt).
        keepKeyboardStateOnReturn()

        // No parent-view padding — the WebView is full-bleed so HTML content
        // sees the real env(safe-area-inset-*) values and can place the menu
        // bar / page header below the status bar via CSS (see
        // frontend/src/styles/screenplay.css `.android` rules near
        // env(safe-area-inset-top)). Padding the parent here hides the inset
        // from the WebView, which produced the visible blank stripe above the
        // editor.
    }

    companion object {
        private const val DICTATION_REQUEST_FIRST = 0x4000
        private const val DICTATION_REQUEST_LAST = 0x7fff
        private data class DictationRequest(
            val id: String,
            val activity: java.lang.ref.WeakReference<android.app.Activity>,
        )
        // Accessed only on the main thread. Retired requests keep their code
        // until their result drains, so an old result cannot finish a new session.
        private val dictationRequests = mutableMapOf<Int, DictationRequest>()
        private var activeDictationRequest: Int? = null
        private val dictationEvents = java.util.concurrent.ConcurrentLinkedQueue<JSONObject>()

        /**
         * Ask Google Play for its in-app review sheet.
         *
         * Play decides whether to show it (a quota applies, and it never says
         * which way it went), so the reply only means the request was made.
         * Returns null when there is no Activity to anchor the sheet to, or
         * the Play review library fails — a missed request is not worth a crash.
         * Must run on the main thread, so it hops there itself: Rust calls
         * this from a worker.
         *
         * The sheet itself lives in PlayReview.kt, which only the Play bundle
         * compiles (see that file). The APK on GitHub Releases has neither it
         * nor Google's library, so this answers "unavailable": nothing will
         * ever show there, and a non-null reply is counted as asked, which
         * keeps the app from retrying for a sheet that cannot appear.
         */
        @JvmStatic
        fun requestReview(context: Context): String? {
            val launch = try {
                Class.forName("com.proteus.opendraft.PlayReview")
                    .getMethod("launch", android.app.Activity::class.java)
            } catch (e: ReflectiveOperationException) {
                android.util.Log.i("OpenDraft", "review request skipped: this build has no Play review library")
                return "unavailable"
            }
            val activity = context as? android.app.Activity ?: return null
            if (activity.isFinishing) return null
            // The share chooser from an export, or any other app, still in
            // front: asking now would put the sheet over it or waste Play's
            // quota. Report nothing asked, so the next export tries again.
            if (!activity.hasWindowFocus()) {
                android.util.Log.i("OpenDraft", "review request skipped: another window is in front")
                return null
            }
            return try {
                activity.runOnUiThread {
                    try {
                        launch.invoke(null, activity)
                    } catch (e: Exception) {
                        android.util.Log.w("OpenDraft", "review request failed", e)
                    }
                }
                "requested"
            } catch (e: Exception) {
                android.util.Log.w("OpenDraft", "review request failed", e)
                null
            }
        }

        private fun dictationEvent(id: String, kind: String, text: String = "", message: String = "") {
            while (dictationEvents.size > 50) dictationEvents.poll()
            dictationEvents.add(JSONObject().put("id", id).put("kind", kind).put("text", text).put("message", message))
        }

        @JvmStatic
        fun dictationStart(context: Context, id: String, language: String): String? {
            val activity = context as? android.app.Activity ?: return "No speech activity is available."
            activity.runOnUiThread {
                dictationRequests.entries.removeAll { it.value.activity.get()?.isDestroyed != false }
                val active = activeDictationRequest
                if (active != null && !dictationRequests.containsKey(active)) activeDictationRequest = null
                if (activeDictationRequest != null) {
                    dictationEvent(id, "error", message = "Close the previous device speech dialog first.")
                } else {
                    val requestCode = (DICTATION_REQUEST_FIRST..DICTATION_REQUEST_LAST)
                        .firstOrNull { !dictationRequests.containsKey(it) }
                    if (requestCode == null) {
                        dictationEvent(id, "error", message = "Close earlier device speech dialogs and try again.")
                        return@runOnUiThread
                    }
                    dictationRequests[requestCode] = DictationRequest(id, java.lang.ref.WeakReference(activity))
                    activeDictationRequest = requestCode
                    try {
                        val intent = Intent(android.speech.RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                        intent.putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE_MODEL, android.speech.RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                        intent.putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE, language)
                        // Providers may ignore this preference; the activation dialog discloses that.
                        intent.putExtra(android.speech.RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
                        intent.putExtra(android.speech.RecognizerIntent.EXTRA_PROMPT, "Dictate a screenplay phrase")
                        activity.startActivityForResult(intent, requestCode)
                    } catch (e: Exception) {
                        dictationRequests.remove(requestCode)
                        activeDictationRequest = null
                        dictationEvent(id, "error", message = "Device speech recognition is unavailable. Install or enable a speech provider.")
                    }
                }
            }
            return null
        }

        @JvmStatic
        fun dictationStop(context: Context, id: String): String? {
            Handler(Looper.getMainLooper()).post {
                val code = activeDictationRequest ?: return@post
                val request = dictationRequests[code] ?: return@post
                if (request.id != id) return@post
                // Release ownership even if the original activity is gone or
                // cancellation came from another window. Keep its result retired.
                activeDictationRequest = null
                dictationEvent(id, "end")
                try {
                    request.activity.get()?.finishActivity(code)
                } catch (error: Exception) {
                    android.util.Log.w("OpenDraft", "Could not close device speech dialog", error)
                }
            }
            return null
        }

        fun handleDictationResult(requestCode: Int, resultCode: Int, data: Intent?): Boolean {
            val request = dictationRequests.remove(requestCode) ?: return false
            if (activeDictationRequest != requestCode) return true
            activeDictationRequest = null
            if (resultCode == android.app.Activity.RESULT_OK) {
                val text = data?.getStringArrayListExtra(android.speech.RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()
                if (!text.isNullOrBlank()) dictationEvent(request.id, "result", text)
            }
            dictationEvent(request.id, "end")
            return true
        }

        @JvmStatic
        fun dictationPoll(context: Context, id: String): String? {
            val events = org.json.JSONArray()
            for (event in dictationEvents) {
                if (event.optString("id") == id && dictationEvents.remove(event)) events.put(event)
            }
            return events.toString()
        }

        /** URI from a file picker (ACTION_OPEN_DOCUMENT) result. */
        @JvmStatic
        var pickedFileUri: String? = null

        /** URI from a warm-start "Open with" intent (onNewIntent). */
        @JvmStatic
        var newIntentUri: String? = null

        /** Path to the temp file being exported (set by Rust before launching save-as). */
        @JvmStatic
        var exportSourcePath: String? = null

        /**
         * Read a content:// document as raw bytes.
         *
         * The text path (ContentResolver + Scanner, in Rust) mangles anything
         * that is not UTF-8 text, which meant archive formats — .fadein is a
         * zip — could never be imported on Android at all.
         *
         * Done in Kotlin rather than JNI because minSdk is 26, so
         * InputStream.readAllBytes() (API 33) is unavailable and the
         * alternative is a hand-rolled read loop across the JNI boundary.
         * `context` is passed in because a companion object has none.
         *
         * Returns null on any failure; the Rust side turns that into a
         * user-facing error.
         */
        @JvmStatic
        fun readUriBytes(context: android.content.Context, uriString: String): ByteArray? {
            return try {
                val uri = android.net.Uri.parse(uriString)
                context.contentResolver.openInputStream(uri)?.use { input ->
                    // A provider that reports its size lets the buffer be sized
                    // once. readBytes() grows by doubling and holds the old and
                    // new buffer together, so a big document briefly needs about
                    // three times its own size in the Java heap.
                    val declared = uriSize(context, uriString)
                    val out = java.io.ByteArrayOutputStream(
                        if (declared in 1..MAX_READ_BYTES) declared.toInt() else 8192,
                    )
                    val chunk = ByteArray(64 * 1024)
                    var total = 0L
                    while (true) {
                        val n = input.read(chunk)
                        if (n < 0) break
                        total += n
                        if (total > MAX_READ_BYTES) {
                            android.util.Log.e("OpenDraft", "[content-uri] readUriBytes: over $MAX_READ_BYTES bytes, refusing")
                            return null
                        }
                        out.write(chunk, 0, n)
                    }
                    out.toByteArray()
                }
            } catch (e: Exception) {
                android.util.Log.e("OpenDraft", "[content-uri] readUriBytes failed: ${e.message}")
                null
            } catch (e: OutOfMemoryError) {
                // An Error, not an Exception, so the clause above never saw it.
                // Left alone it reaches the main thread's uncaught handler and
                // the app dies; here it becomes the same null the Rust side
                // already turns into a message.
                android.util.Log.e("OpenDraft", "[content-uri] readUriBytes ran out of memory")
                null
            }
        }

        /**
         * The largest document the importers will read into memory, in bytes.
         * A screenplay, with its images, is a few megabytes; this leaves a wide
         * margin while keeping a wrong pick (a video, a disk image) from taking
         * the app down with it.
         */
        const val MAX_READ_BYTES = 64L * 1024 * 1024

        /**
         * The size a provider reports for a document, or -1 when it does not say.
         *
         * Asked before the content is read so an oversized file can be refused
         * with a message rather than loaded and then failed. Providers are free
         * to omit the column or to report 0 for a stream, so -1 and 0 both mean
         * "unknown" to the caller, which then relies on the bounded read.
         */
        @JvmStatic
        fun uriSize(context: android.content.Context, uriString: String): Long {
            return try {
                val uri = android.net.Uri.parse(uriString)
                context.contentResolver.query(
                    uri, arrayOf(android.provider.OpenableColumns.SIZE), null, null, null,
                )?.use { cursor ->
                    if (cursor.moveToFirst() && !cursor.isNull(0)) cursor.getLong(0) else -1L
                } ?: -1L
            } catch (e: Exception) {
                android.util.Log.e("OpenDraft", "[content-uri] uriSize failed: ${e.message}")
                -1L
            }
        }

        /**
         * The clipboard's HTML flavour, or null when it holds none.
         *
         * The clipboard plugin only offers plain text, so a paste through the
         * Edit menu arrived stripped of bold, italic and colour — everything
         * the long-press callout preserves, because that hands the web view
         * the real thing. `ClipData.Item.getHtmlText()` is the same flavour,
         * so reading it here closes the gap (issue #102).
         *
         * Null is the ordinary answer, not a failure: most clips are plain
         * text and carry no HTML at all. The Rust side turns null into "no
         * HTML flavour" and the caller falls back to plain text.
         *
         * `context` is passed in because a companion object has none.
         */
        @JvmStatic
        fun readClipboardHtml(context: android.content.Context): String? {
            return try {
                val manager = context.getSystemService(android.content.Context.CLIPBOARD_SERVICE)
                    as? android.content.ClipboardManager ?: return null
                val clip = manager.primaryClip ?: return null
                if (clip.itemCount == 0) return null
                clip.getItemAt(0).htmlText
            } catch (e: Exception) {
                android.util.Log.e("OpenDraft", "[clipboard] readClipboardHtml failed: ${e.message}")
                null
            }
        }

        /**
         * The folder a file waits in between being written and being handed
         * to the rest of Android — the save-as picker, or the print spooler.
         *
         * The Rust side reached for `std::env::temp_dir()` first, which on
         * Android means `/data/local/tmp`: TMPDIR is unset, and that is the
         * fallback Rust compiles in. It belongs to the shell user, so every
         * export and every print died on the staging write with "Permission
         * denied (os error 13)" — and no permission exists that would have
         * opened it, which is why the report read as a missing permission
         * prompt (issue #125). The app's own cache directory needs no
         * permission at all, and Android reclaims it under storage pressure,
         * which is the right lifetime for files this short-lived.
         *
         * `context` is passed in because a companion object has none.
         *
         * Returns null on any failure; the Rust side turns that into a
         * user-facing error.
         */
        @JvmStatic
        fun exportStagingDir(context: Context): String? {
            return try {
                val dir = File(context.cacheDir, "exports")
                if (!dir.isDirectory && !dir.mkdirs()) {
                    android.util.Log.e("OpenDraft", "[export] could not create ${dir.path}")
                    null
                } else {
                    dir.absolutePath
                }
            } catch (e: Exception) {
                android.util.Log.e("OpenDraft", "[export] exportStagingDir failed: ${e.message}")
                null
            }
        }

        // ── Table Read (issue #131) ──────────────────────────────────────
        @JvmStatic
        fun ttsTableReadRequest(context: Context, request: String): String? = try {
            TableReadService.request(context, request)
        } catch (_: Exception) {
            // Never log a request or parser error: it can contain the script.
            "{\"status\":\"error\"}"
        }

        // Android's WebView has no speechSynthesis, so Table Read speaks
        // through the platform's TextToSpeech. Rust starts a line with
        // ttsSpeak and polls ttsPoll for what happened since — start, each
        // word (onRangeStart, API 26+, which is minSdk), done or error — so no
        // JNI call is held open while a sentence plays.
        //
        // The engine binds its service asynchronously; ttsVoices returns null
        // until it is ready and the frontend retries.

        private var tts: android.speech.tts.TextToSpeech? = null
        /** null = still binding; SUCCESS or ERROR once onInit has run. */
        @Volatile private var ttsStatus: Int? = null
        private val ttsEvents = java.util.concurrent.ConcurrentLinkedQueue<JSONObject>()
        private val ttsLock = Any()

        private fun ttsEvent(id: String?, kind: String, start: Int? = null, end: Int? = null, message: String? = null) {
            val n = id?.toLongOrNull() ?: return
            val ev = JSONObject().put("id", n).put("kind", kind)
            if (start != null) ev.put("start", start)
            if (end != null) ev.put("end", end)
            if (message != null) ev.put("message", message)
            // A frontend that stopped polling must not grow this forever.
            while (ttsEvents.size > 500) ttsEvents.poll()
            ttsEvents.add(ev)
        }

        /** The engine, created on first use. Null until it has finished binding. */
        private fun ttsEngine(context: Context): android.speech.tts.TextToSpeech? {
            synchronized(ttsLock) {
                if (tts == null) {
                    ttsStatus = null
                    // The application context: the engine outlives any one activity.
                    tts = android.speech.tts.TextToSpeech(context.applicationContext) { status ->
                        ttsStatus = status
                        if (status != android.speech.tts.TextToSpeech.SUCCESS) {
                            android.util.Log.e("OpenDraft", "[tts] engine failed to start: $status")
                        }
                    }.also { engine ->
                        engine.setOnUtteranceProgressListener(object : android.speech.tts.UtteranceProgressListener() {
                            override fun onStart(utteranceId: String?) = ttsEvent(utteranceId, "start")
                            override fun onDone(utteranceId: String?) = ttsEvent(utteranceId, "done")
                            @Deprecated("Deprecated in Java")
                            override fun onError(utteranceId: String?) =
                                ttsEvent(utteranceId, "error", message = "The voice could not speak this line.")
                            override fun onError(utteranceId: String?, errorCode: Int) =
                                ttsEvent(utteranceId, "error", message = "The voice could not speak this line (error $errorCode).")
                            override fun onStop(utteranceId: String?, interrupted: Boolean) = ttsEvent(utteranceId, "done")
                            override fun onRangeStart(utteranceId: String?, start: Int, end: Int, frame: Int) =
                                ttsEvent(utteranceId, "word", start, end)
                        })
                    }
                }
                return if (ttsStatus == android.speech.tts.TextToSpeech.SUCCESS) tts else null
            }
        }

        /**
         * Installed voices as a JSON array of {id, name, lang, detail}; null
         * while the engine is still starting; {"error": …} if it never will.
         */
        @JvmStatic
        fun ttsVoices(context: Context): String? {
            return try {
                val engine = ttsEngine(context)
                if (engine == null) {
                    val status = ttsStatus
                    if (status != null && status != android.speech.tts.TextToSpeech.SUCCESS) {
                        // Let the next attempt rebind — the writer may install an engine meanwhile.
                        synchronized(ttsLock) { tts?.shutdown(); tts = null; ttsStatus = null }
                        return JSONObject().put("error", "No text-to-speech engine is available on this device.").toString()
                    }
                    return null
                }
                val out = JSONArray()
                val voices = engine.voices ?: emptySet()
                for (v in voices.sortedBy { it.name }) {
                    // Voices that would need a download, or the network, cannot read offline.
                    if (v.features?.contains(android.speech.tts.TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED) == true) continue
                    if (v.isNetworkConnectionRequired) continue
                    val locale = v.locale
                    val detail = listOfNotNull(
                        locale.getDisplayCountry().takeIf { it.isNotEmpty() },
                        if (v.quality >= android.speech.tts.Voice.QUALITY_HIGH) "high quality" else null,
                    ).joinToString(", ")
                    out.put(JSONObject()
                        .put("id", v.name)
                        .put("name", v.name)
                        .put("lang", locale.toLanguageTag())
                        .put("detail", detail.ifEmpty { JSONObject.NULL }))
                }
                out.toString()
            } catch (e: Exception) {
                android.util.Log.e("OpenDraft", "[tts] listing voices failed: ${e.message}")
                JSONObject().put("error", "Could not list the voices: ${e.message}").toString()
            }
        }

        /** Speak one line. Returns null once it is queued, or a message saying why not. */
        @JvmStatic
        fun ttsSpeak(context: Context, id: String, text: String, voiceName: String, rate: String, pitch: String): String? {
            return try {
                val engine = ttsEngine(context) ?: return "The speech engine is still starting. Try again in a moment."
                if (voiceName.isNotEmpty()) {
                    val voice = engine.voices?.firstOrNull { it.name == voiceName }
                    if (voice != null) engine.voice = voice
                }
                engine.setSpeechRate(rate.toFloatOrNull()?.coerceIn(0.25f, 4f) ?: 1f)
                engine.setPitch(pitch.toFloatOrNull()?.coerceIn(0.25f, 2f) ?: 1f)
                // QUEUE_FLUSH: a new line replaces anything still playing.
                val result = engine.speak(text, android.speech.tts.TextToSpeech.QUEUE_FLUSH, null, id)
                if (result == android.speech.tts.TextToSpeech.SUCCESS) null
                else "The speech engine refused the line."
            } catch (e: Exception) {
                android.util.Log.e("OpenDraft", "[tts] speak failed: ${e.message}")
                "Could not speak: ${e.message}"
            }
        }

        /** Everything that has happened since the last poll, as a JSON array. */
        @JvmStatic
        fun ttsPoll(context: Context): String? {
            val out = JSONArray()
            while (true) {
                val ev = ttsEvents.poll() ?: break
                out.put(ev)
            }
            return out.toString()
        }

        @JvmStatic
        fun ttsStop(context: Context): String? {
            return try {
                synchronized(ttsLock) { tts?.stop() }
                null
            } catch (e: Exception) {
                android.util.Log.e("OpenDraft", "[tts] stop failed: ${e.message}")
                "Could not stop: ${e.message}"
            }
        }

        /** Request code for the document picker activity. */
        const val PICK_FILE_REQUEST = 42

        /** Request code for the export save-as activity. */
        const val EXPORT_FILE_REQUEST = 43

        /** Request code for the backup folder picker (ACTION_OPEN_DOCUMENT_TREE). */
        const val PICK_BACKUP_FOLDER_REQUEST = 44

        // ── Automatic backups ────────────────────────────────────────────
        // The backup folder is a SAF tree the writer picks once and OpenDraft
        // keeps writing snapshots into — Android's counterpart to the iOS
        // security-scoped folder bookmark. A persisted tree grant is the only
        // handle that survives a relaunch, which is what makes "turn backups
        // on today, find them next month" work.
        //
        // Everything here is Kotlin rather than JNI because the SAF calls are
        // cursor-shaped: a JNI transcription would be several hundred lines of
        // hand-rolled Cursor iteration for no gain. Each returns a String? and
        // uses null for failure, so a single JNI helper on the Rust side calls
        // all of them.

        /** Tree URI from the backup folder picker; "" when the user cancelled. */
        @JvmStatic
        var pickedBackupFolderUri: String? = null

        /** One row of a SAF directory listing. */
        private data class SafChild(
            val id: String,
            val name: String,
            val isDir: Boolean,
            val size: Long,
            val modified: Long,
        )

        /**
         * List one SAF directory. Returns an empty list rather than throwing:
         * an unreadable project folder must not make every other backup vanish
         * from the Recover dialog.
         */
        private fun listChildren(context: Context, treeUri: Uri, parentId: String): List<SafChild> {
            val out = mutableListOf<SafChild>()
            val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentId)
            try {
                context.contentResolver.query(
                    childrenUri,
                    arrayOf(
                        DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                        DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                        DocumentsContract.Document.COLUMN_MIME_TYPE,
                        DocumentsContract.Document.COLUMN_SIZE,
                        DocumentsContract.Document.COLUMN_LAST_MODIFIED,
                    ),
                    null, null, null,
                )?.use { cursor ->
                    while (cursor.moveToNext()) {
                        val id = cursor.getString(0) ?: continue
                        val name = cursor.getString(1) ?: continue
                        val mime = cursor.getString(2) ?: ""
                        out.add(
                            SafChild(
                                id = id,
                                name = name,
                                isDir = mime == DocumentsContract.Document.MIME_TYPE_DIR,
                                size = if (cursor.isNull(3)) 0L else cursor.getLong(3),
                                modified = if (cursor.isNull(4)) 0L else cursor.getLong(4),
                            )
                        )
                    }
                }
            } catch (e: Exception) {
                android.util.Log.w("OpenDraft", "[backup] could not list $parentId: ${e.message}")
            }
            return out
        }

        /** The project subfolder, created if this is the first snapshot for it. */
        private fun findOrCreateFolder(
            context: Context,
            treeUri: Uri,
            parentId: String,
            name: String,
        ): String? {
            listChildren(context, treeUri, parentId)
                .firstOrNull { it.isDir && it.name == name }
                ?.let { return it.id }

            val created = DocumentsContract.createDocument(
                context.contentResolver,
                DocumentsContract.buildDocumentUriUsingTree(treeUri, parentId),
                DocumentsContract.Document.MIME_TYPE_DIR,
                name,
            )
            return created?.let { DocumentsContract.getDocumentId(it) }
        }

        /**
         * Write a snapshot into <tree>/<folderName>/<fileName>, replacing any
         * file already there. Returns the document URI, or null on failure.
         *
         * An existing file is reused rather than left for SAF to rename: two
         * snapshots a second apart share a filename, and letting the provider
         * make "name (1).odraft" would leave a file the pruner cannot parse and
         * so can never clean up.
         */
        @JvmStatic
        fun backupWriteFile(
            context: Context,
            treeUriString: String,
            folderName: String,
            fileName: String,
            contents: String,
        ): String? {
            return try {
                val treeUri = Uri.parse(treeUriString)
                val rootId = DocumentsContract.getTreeDocumentId(treeUri)
                val folderId = findOrCreateFolder(context, treeUri, rootId, folderName)
                    ?: return null

                val existing = listChildren(context, treeUri, folderId)
                    .firstOrNull { !it.isDir && it.name == fileName }
                val docUri = if (existing != null) {
                    DocumentsContract.buildDocumentUriUsingTree(treeUri, existing.id)
                } else {
                    // octet-stream keeps the .odraft extension intact; a more
                    // specific MIME type makes SAF rewrite the name.
                    DocumentsContract.createDocument(
                        context.contentResolver,
                        DocumentsContract.buildDocumentUriUsingTree(treeUri, folderId),
                        "application/octet-stream",
                        fileName,
                    ) ?: return null
                }

                // "wt" truncates: plain "w" would leave the tail of a longer
                // previous snapshot appended to a shorter new one.
                context.contentResolver.openOutputStream(docUri, "wt")?.use {
                    it.write(contents.toByteArray(Charsets.UTF_8))
                } ?: return null

                docUri.toString()
            } catch (e: Exception) {
                android.util.Log.e("OpenDraft", "[backup] write failed: ${e.message}")
                null
            }
        }

        /**
         * Every .odraft in the backup folder and its project subfolders, as a
         * JSON array. Descends exactly one level, matching the desktop listing.
         * Returns null only when the folder itself could not be read — an empty
         * folder is "[]", which means "no backups yet" rather than "gone".
         */
        @JvmStatic
        fun backupList(context: Context, treeUriString: String): String? {
            return try {
                val treeUri = Uri.parse(treeUriString)
                val rootId = DocumentsContract.getTreeDocumentId(treeUri)
                val out = JSONArray()

                fun add(child: SafChild, project: String) {
                    if (!child.name.endsWith(".odraft", ignoreCase = true)) return
                    val uri = DocumentsContract.buildDocumentUriUsingTree(treeUri, child.id)
                    out.put(
                        JSONObject()
                            .put("name", child.name)
                            .put("path", uri.toString())
                            .put("project", project)
                            .put("size", child.size)
                            .put("modified_ms", child.modified)
                    )
                }

                for (child in listChildren(context, treeUri, rootId)) {
                    if (child.isDir) {
                        for (file in listChildren(context, treeUri, child.id)) {
                            if (!file.isDir) add(file, child.name)
                        }
                    } else {
                        add(child, "")
                    }
                }
                out.toString()
            } catch (e: Exception) {
                android.util.Log.e("OpenDraft", "[backup] list failed: ${e.message}")
                null
            }
        }

        /** Delete one snapshot by document URI. Returns "1" on success. */
        @JvmStatic
        fun backupDeleteFile(context: Context, docUriString: String): String? {
            return try {
                val ok = DocumentsContract.deleteDocument(
                    context.contentResolver, Uri.parse(docUriString)
                )
                if (ok) "1" else null
            } catch (e: Exception) {
                android.util.Log.e("OpenDraft", "[backup] delete failed: ${e.message}")
                null
            }
        }

        /**
         * Whether the backup folder is still there and still writable, as JSON
         * matching the desktop probe ({exists, is_dir, writable, name, error}).
         *
         * Checked against the persisted grant and the folder's own flags rather
         * than by writing a probe file: a revoked grant is the failure that
         * actually happens on Android — the writer moves the folder, or clears
         * the app's access from Settings — and it needs saying in those words.
         */
        @JvmStatic
        fun backupProbeFolder(context: Context, treeUriString: String): String? {
            val probe = JSONObject()
            try {
                val treeUri = Uri.parse(treeUriString)
                val granted = context.contentResolver.persistedUriPermissions.any {
                    it.uri == treeUri && it.isWritePermission
                }

                val rootId = DocumentsContract.getTreeDocumentId(treeUri)
                val docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, rootId)
                var exists = false
                var isDir = false
                var name = ""
                var canCreate = false

                context.contentResolver.query(
                    docUri,
                    arrayOf(
                        DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                        DocumentsContract.Document.COLUMN_MIME_TYPE,
                        DocumentsContract.Document.COLUMN_FLAGS,
                    ),
                    null, null, null,
                )?.use { cursor ->
                    if (cursor.moveToFirst()) {
                        exists = true
                        name = cursor.getString(0) ?: ""
                        isDir = cursor.getString(1) == DocumentsContract.Document.MIME_TYPE_DIR
                        val flags = if (cursor.isNull(2)) 0 else cursor.getInt(2)
                        canCreate =
                            (flags and DocumentsContract.Document.FLAG_DIR_SUPPORTS_CREATE) != 0
                    }
                }

                probe.put("exists", exists)
                probe.put("is_dir", isDir)
                probe.put("writable", exists && isDir && granted && canCreate)
                probe.put("name", name)
                if (!exists) {
                    probe.put(
                        "error",
                        "The backup folder could not be found. It may have been moved or deleted."
                    )
                } else if (!isDir) {
                    probe.put("error", "Not a folder")
                } else if (!granted) {
                    probe.put(
                        "error",
                        "OpenDraft no longer has permission to this folder — choose it again."
                    )
                } else if (!canCreate) {
                    probe.put("error", "This folder does not allow new files")
                }
            } catch (e: Exception) {
                android.util.Log.e("OpenDraft", "[backup] probe failed: ${e.message}")
                return try {
                    JSONObject()
                        .put("exists", false)
                        .put("is_dir", false)
                        .put("writable", false)
                        .put("error", e.message ?: "Could not read the backup folder")
                        .toString()
                } catch (_: Exception) {
                    null
                }
            }
            return probe.toString()
        }

        // ── Printing ─────────────────────────────────────────────────────
        // Android's WebView, unlike Chrome for Android, does not implement
        // window.print(), so File → Print did nothing at all until this.
        // PrintManager is the platform's answer, and it takes a document
        // rather than a page — which suits OpenDraft, whose printable form is
        // the PDF the exporter already produces. Printing the WebView instead
        // would have meant printing the app rather than the script.

        /**
         * Start a system print job for an already-rendered PDF.
         *
         * Returns null when the job was handed to the print service, or a
         * message the Rust side turns into a user-facing error. Note that null
         * means "the print dialog is opening", not "the pages came out": once
         * PrintManager has the job the writer owns it, and cancelling is a
         * normal outcome the app never hears about.
         */
        @JvmStatic
        fun startPrintJob(context: Context, filePath: String, jobName: String): String? {
            val file = File(filePath)
            if (!file.isFile) return "The file to print is missing: $filePath"
            val printManager = context.getSystemService(Context.PRINT_SERVICE) as? PrintManager
                ?: return "This device has no print service."

            // PrintManager.print must be called from the main thread, and Rust
            // calls in on whichever thread served the command.
            // Normally no paper preference of our own: the dialog opens on the
            // printer's default, and the spooler fits the PDF's pages to
            // whatever the writer picks. The exception is a landscape PDF
            // (sides printed two pages to a sheet): left to the default, the
            // dialog previews each sheet shrunk onto portrait paper, so the
            // job asks for the same paper turned sideways instead.
            val attributes = landscapePrintAttributes(file)
            Handler(Looper.getMainLooper()).post {
                try {
                    printManager.print(jobName, PdfPrintAdapter(file, jobName), attributes)
                } catch (e: Exception) {
                    android.util.Log.e("OpenDraft", "[print] could not start job: ${e.message}")
                }
            }
            return null
        }

        /**
         * Print attributes asking for landscape Letter or A4 when the PDF's
         * first page is that paper turned sideways; null otherwise, which keeps
         * the printer's own default. Any failure reading the PDF is null too —
         * this only chooses how the dialog opens, never whether it does.
         */
        private fun landscapePrintAttributes(file: File): PrintAttributes? {
            return try {
                ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY).use { fd ->
                    android.graphics.pdf.PdfRenderer(fd).use { renderer ->
                        if (renderer.pageCount == 0) return null
                        renderer.openPage(0).use { page ->
                            // Points: Letter is 792 x 612 landscape, A4 842 x 595.
                            val w = page.width
                            val h = page.height
                            if (w <= h) return null
                            val media = when {
                                kotlin.math.abs(w - 792) <= 4 && kotlin.math.abs(h - 612) <= 4 ->
                                    PrintAttributes.MediaSize.NA_LETTER.asLandscape()
                                kotlin.math.abs(w - 842) <= 4 && kotlin.math.abs(h - 595) <= 4 ->
                                    PrintAttributes.MediaSize.ISO_A4.asLandscape()
                                else -> return null
                            }
                            PrintAttributes.Builder().setMediaSize(media).build()
                        }
                    }
                }
            } catch (e: Exception) {
                android.util.Log.w("OpenDraft", "[print] could not read page size: ${e.message}")
                null
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        // Critical: update the Activity's intent so getIntent() returns the new one
        setIntent(intent)
        intent.data?.let { uri ->
            newIntentUri = uri.toString()
            android.util.Log.i("OpenDraft", "[file-assoc] onNewIntent URI: $newIntentUri")
        }
    }

    @Suppress("DEPRECATION")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (handleDictationResult(requestCode, resultCode, data)) return;
        when (requestCode) {
            PICK_FILE_REQUEST -> {
                if (resultCode == RESULT_OK) {
                    data?.data?.let { uri ->
                        // Persist read AND write, so a document opened from
                        // Drive/Dropbox can be saved back to — including in a
                        // later session (issue #62). Write is requested
                        // separately: some providers grant read but not write,
                        // and asking for both at once fails the whole call,
                        // which would lose read access too.
                        try {
                            contentResolver.takePersistableUriPermission(
                                uri, Intent.FLAG_GRANT_READ_URI_PERMISSION
                            )
                        } catch (_: Exception) {}
                        try {
                            contentResolver.takePersistableUriPermission(
                                uri, Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                            )
                        } catch (e: Exception) {
                            android.util.Log.i(
                                "OpenDraft",
                                "[file-picker] no persistable write access: ${e.message}"
                            )
                        }
                        pickedFileUri = uri.toString()
                        android.util.Log.i("OpenDraft", "[file-picker] picked URI: $pickedFileUri")
                    }
                } else {
                    pickedFileUri = ""
                    android.util.Log.i("OpenDraft", "[file-picker] user cancelled")
                }
            }
            PICK_BACKUP_FOLDER_REQUEST -> {
                if (resultCode == RESULT_OK) {
                    val treeUri = data?.data
                    if (treeUri == null) {
                        // Nothing came back. Reported as a cancellation so the
                        // frontend stops polling instead of waiting out its
                        // timeout on a picker that has already closed.
                        pickedBackupFolderUri = ""
                        android.util.Log.w("OpenDraft", "[backup] folder pick returned no URI")
                    } else {
                        // Read and write together for a tree: unlike a single
                        // document, a folder OpenDraft cannot write to is of no
                        // use as a backup destination, so a partial grant is a
                        // failure worth reporting rather than working around.
                        try {
                            contentResolver.takePersistableUriPermission(
                                treeUri,
                                Intent.FLAG_GRANT_READ_URI_PERMISSION or
                                    Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                            )
                            pickedBackupFolderUri = treeUri.toString()
                            android.util.Log.i(
                                "OpenDraft", "[backup] folder picked: $pickedBackupFolderUri"
                            )
                        } catch (e: Exception) {
                            pickedBackupFolderUri = ""
                            android.util.Log.e(
                                "OpenDraft",
                                "[backup] could not persist folder permission: ${e.message}"
                            )
                        }
                    }
                } else {
                    pickedBackupFolderUri = ""
                    android.util.Log.i("OpenDraft", "[backup] folder pick cancelled")
                }
            }
            EXPORT_FILE_REQUEST -> {
                if (resultCode == RESULT_OK) {
                    data?.data?.let { destUri ->
                        val srcPath = exportSourcePath
                        if (srcPath != null) {
                            try {
                                val srcFile = File(srcPath)
                                contentResolver.openOutputStream(destUri)?.use { out ->
                                    srcFile.inputStream().use { input ->
                                        input.copyTo(out)
                                    }
                                }
                                android.util.Log.i("OpenDraft", "[export] Saved to: $destUri")
                            } catch (e: Exception) {
                                android.util.Log.e("OpenDraft", "[export] Failed to save: ${e.message}")
                            } finally {
                                exportSourcePath = null
                            }
                        }
                    }
                } else {
                    exportSourcePath = null
                    android.util.Log.i("OpenDraft", "[export] user cancelled save-as")
                }
            }
        }
    }
}

/**
 * Feeds a finished PDF to the Android print spooler.
 *
 * The whole file is written on every pass, whatever range was asked for, and
 * onWriteFinished then reports ALL_PAGES — that is the contract that lets the
 * spooler pull the writer's selected pages out of the document itself. Getting
 * this wrong is the classic PrintDocumentAdapter bug: report a narrower range
 * than was written and the print preview shows blank pages.
 *
 * The page count is left unknown rather than guessed. Two things depend on it
 * being right — the "N pages" the dialog shows and the range it will accept —
 * and neither is worth a number the exporter has not confirmed.
 */
private class PdfPrintAdapter(
    private val file: File,
    private val jobName: String,
) : PrintDocumentAdapter() {

    override fun onLayout(
        oldAttributes: PrintAttributes?,
        newAttributes: PrintAttributes?,
        cancellationSignal: CancellationSignal?,
        callback: LayoutResultCallback,
        extras: Bundle?,
    ) {
        if (cancellationSignal?.isCanceled == true) {
            callback.onLayoutCancelled()
            return
        }
        val info = PrintDocumentInfo.Builder(jobName)
            .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT)
            .setPageCount(PrintDocumentInfo.PAGE_COUNT_UNKNOWN)
            .build()
        // Always `changed = true`, even though the document genuinely never
        // changes between passes: `false` invites the spooler to reuse a
        // previously written document, and on the first pass there is none —
        // which is how this adapter shape ends up previewing blank pages. One
        // redundant file copy is the cheaper mistake.
        callback.onLayoutFinished(info, true)
    }

    override fun onWrite(
        pages: Array<out PageRange>?,
        destination: ParcelFileDescriptor,
        cancellationSignal: CancellationSignal?,
        callback: WriteResultCallback,
    ) {
        // Off the main thread: a feature-length script is megabytes, and these
        // callbacks arrive on the UI thread where that copy would show as jank
        // or, on a slow device, an ANR.
        Thread {
            val result = try {
                file.inputStream().use { input ->
                    java.io.FileOutputStream(destination.fileDescriptor).use { output ->
                        input.copyTo(output)
                    }
                }
                null
            } catch (e: Exception) {
                android.util.Log.e("OpenDraft", "[print] could not write document: ${e.message}")
                e.message ?: "The document could not be written."
            }

            Handler(Looper.getMainLooper()).post {
                when {
                    cancellationSignal?.isCanceled == true -> callback.onWriteCancelled()
                    result != null -> callback.onWriteFailed(result)
                    else -> callback.onWriteFinished(arrayOf(PageRange.ALL_PAGES))
                }
            }
        }.start()
    }
}
