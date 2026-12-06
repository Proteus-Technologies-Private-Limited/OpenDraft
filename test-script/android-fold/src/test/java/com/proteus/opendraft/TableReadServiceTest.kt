package com.proteus.opendraft

import android.app.Application
import android.app.Service
import android.app.NotificationManager
import android.content.Intent
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.session.MediaSession
import android.os.Bundle
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.Voice
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements
import org.robolectric.shadows.ShadowTextToSpeech
import org.robolectric.util.ReflectionHelpers
import java.time.Duration
import java.util.Locale

@Implements(TextToSpeech::class)
class ControlledReadSpeech : ShadowTextToSpeech() {
    @Implementation
    override fun speak(text: CharSequence, mode: Int, params: Bundle?, id: String?): Int {
        spoken.add(text.toString() to (id ?: ""))
        return TextToSpeech.SUCCESS
    }
    companion object { val spoken = mutableListOf<Pair<String, String>>() }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [28, 35], shadows = [ControlledReadSpeech::class])
class TableReadServiceTest {
    private val app: Application get() = RuntimeEnvironment.getApplication()
    private fun request(action: String, session: String = "read", owner: String = "main"): JSONObject {
        return JSONObject().put("action", action).put("owner", owner).put("session", session)
    }
    private fun start(session: String = "read", owner: String = "main"): JSONObject = request("start", session, owner).put("index", 0).put("offset", 0)
        .put("labels", JSONObject().apply { for (key in listOf("title", "play", "pause", "stop", "next", "previous")) put(key, "Translated $key") })
        .put("lines", JSONArray().put(JSONObject().put("text", "Synthetic first line").put("voice", "reader").put("gap", 250))
            .put(JSONObject().put("text", "Synthetic next line").put("voice", "reader").put("gap", 250)))
    private fun send(value: JSONObject) = JSONObject(TableReadService.request(app, value.toString()))
    private fun snapshot() = send(request("snapshot"))

    @Test fun staleNotificationCannotKeepAnEmptyServiceAlive() {
        val intent = Intent(app, TableReadService::class.java).setAction("play").putExtra("session", "obsolete")
        val controller = Robolectric.buildService(TableReadService::class.java, intent).create().startCommand(0, 1)
        assertTrue(shadowOf(controller.get()).isStoppedBySelf)
        controller.destroy()
        assertTrue(shadowOf(ShadowTextToSpeech.getLastTextToSpeechInstance()).isShutdown)
    }

    @Test fun nativeQueueAndMediaControlsWorkWithoutAnyFrontendPollLoop() {
        ControlledReadSpeech.spoken.clear()
        ShadowTextToSpeech.addVoice(Voice("reader", Locale.US, Voice.QUALITY_NORMAL, Voice.LATENCY_NORMAL, false, emptySet()))
        send(start())
        val intent = shadowOf(app).nextStartedService
        val controller = Robolectric.buildService(TableReadService::class.java, intent).create().startCommand(0, 1)
        val service = controller.get()
        val engine = ShadowTextToSpeech.getLastTextToSpeechInstance()
        shadowOf(engine).onInitListener.onInit(TextToSpeech.SUCCESS)
        val looper = shadowOf(Looper.getMainLooper())
        looper.idle()
        assertEquals("playing", snapshot().getString("status"))
        assertEquals("Synthetic first line", ControlledReadSpeech.spoken.last().first)
        service.onTaskRemoved(Intent().setClassName(app.packageName, "${app.packageName}.WindowActivity1"))
        assertEquals("playing", snapshot().getString("status"))
        val media = ReflectionHelpers.getField<MediaSession>(service, "media")
        // Robolectric's MediaController transport does not deliver Binder
        // commands. Drive the callback actually registered with MediaSession;
        // the real APK scenario separately requires native media-key delivery.
        val callbackHandler = ReflectionHelpers.getField<Any>(media, "mCallback")
        val controls = ReflectionHelpers.getField<MediaSession.Callback>(callbackHandler, "mCallback")
        controls.onPause(); looper.idle()
        assertEquals("paused", snapshot().getString("status"))
        assertTrue(shadowOf(engine).isStopped)
        controls.onPlay(); looper.idle()
        val focus = ReflectionHelpers.getField<AudioFocusRequest>(service, "focus")
        val listener = ReflectionHelpers.getField<AudioManager.OnAudioFocusChangeListener>(focus, "mFocusListener")
        listener.onAudioFocusChange(AudioManager.AUDIOFOCUS_LOSS_TRANSIENT)
        assertEquals("paused", snapshot().getString("status"))
        listener.onAudioFocusChange(AudioManager.AUDIOFOCUS_GAIN)
        assertEquals("playing", snapshot().getString("status"))
        listener.onAudioFocusChange(AudioManager.AUDIOFOCUS_LOSS_TRANSIENT)
        controls.onPause()
        listener.onAudioFocusChange(AudioManager.AUDIOFOCUS_GAIN)
        assertEquals("paused", snapshot().getString("status"))
        controls.onPlay(); looper.idle()
        val current = ControlledReadSpeech.spoken.last().second
        shadowOf(engine).utteranceProgressListener.onDone(current)
        looper.idleFor(Duration.ofMillis(250))
        assertEquals("Synthetic next line", ControlledReadSpeech.spoken.last().first)
        assertEquals(1, snapshot().getInt("index"))
        val notification = shadowOf(app.getSystemService(NotificationManager::class.java)).allNotifications.single()
        assertEquals("Translated title", notification.extras.getString("android.title"))
        assertFalse(notification.extras.toString().contains("Synthetic"))
        controls.onCustomAction("stop", null); looper.idle()
        assertEquals("idle", snapshot().getString("status"))
        controller.destroy()
        assertTrue(shadowOf(engine).isShutdown)
    }

    @Test fun pendingPauseAndWindowOwnershipPreventUnwantedPlayback() {
        send(start())
        send(request("pause"))
        val controller = Robolectric.buildService(TableReadService::class.java, shadowOf(app).nextStartedService).create().startCommand(0, 1)
        val engine = ShadowTextToSpeech.getLastTextToSpeechInstance()
        shadowOf(engine).onInitListener.onInit(TextToSpeech.SUCCESS)
        val looper = shadowOf(Looper.getMainLooper()); looper.idle()
        assertEquals("paused", snapshot().getString("status"))
        assertFalse(send(request("snapshot", owner = "other-window")).getBoolean("owned"))
        send(request("stop", owner = "other-window")); looper.idle()
        assertEquals("paused", snapshot().getString("status"))
        send(request("stop", session = "obsolete")); looper.idle()
        assertEquals("paused", snapshot().getString("status"))
        controller.get().onTaskRemoved(null)
        assertEquals("paused", snapshot().getString("status"))
        controller.get().onTaskRemoved(Intent().setClassName(app.packageName, "${app.packageName}.MainActivity"))
        assertEquals("idle", snapshot().getString("status"))
        controller.destroy()
    }

    @Test fun taskRemovalOnlyStopsTheOwningWindow() {
        for (owner in listOf("main", "main-1")) {
            send(start(owner = owner))
            send(request("pause", owner = owner))
            val controller = Robolectric.buildService(TableReadService::class.java, shadowOf(app).nextStartedService).create().startCommand(0, 1)
            val engine = ShadowTextToSpeech.getLastTextToSpeechInstance()
            shadowOf(engine).onInitListener.onInit(TextToSpeech.SUCCESS)
            shadowOf(Looper.getMainLooper()).idle()
            fun state() = send(request("snapshot", owner = owner)).getString("status")
            assertEquals("paused", state())
            val ownClass = if (owner == "main") "MainActivity" else "WindowActivity1"
            val otherClass = if (owner == "main") "WindowActivity1" else "MainActivity"
            controller.get().onTaskRemoved(Intent().setClassName(app.packageName, "${app.packageName}.$otherClass"))
            assertEquals("paused", state())
            controller.get().onTaskRemoved(Intent().setClassName("other.app", "${app.packageName}.$ownClass"))
            assertEquals("paused", state())
            controller.get().onTaskRemoved(Intent().setClassName(app.packageName, "${app.packageName}.$ownClass"))
            assertEquals("idle", state())
            controller.destroy()
            assertTrue(shadowOf(engine).isShutdown)
        }
    }

    @Test fun aStartWhoseReadWasCancelledStillEntersTheForegroundBeforeStopping() {
        // An instance that left the foreground after its last read gets a new
        // startForegroundService, and the read is stopped before the start is delivered.
        send(start())
        val intent = shadowOf(app).nextStartedService
        val controller = Robolectric.buildService(TableReadService::class.java, intent).create()
        val service = shadowOf(controller.get())
        controller.get().stopForeground(Service.STOP_FOREGROUND_REMOVE)
        send(request("stop")); shadowOf(Looper.getMainLooper()).idle()
        // Leaving the foreground nulls Robolectric's last notification but keeps its id.
        ReflectionHelpers.setField(service, "lastForegroundNotificationId", 0)
        controller.startCommand(0, 4)
        // Android kills the app unless startForeground answers this start.
        assertEquals(131, service.lastForegroundNotificationId)
        assertTrue(service.isForegroundStopped)
        assertTrue(service.isStoppedBySelf)
        assertEquals(4, service.stopSelfId)
        controller.destroy()
    }

    @Test fun finishingAReadStopsOnlyUpToTheLatestStart() {
        ShadowTextToSpeech.addVoice(Voice("reader", Locale.US, Voice.QUALITY_NORMAL, Voice.LATENCY_NORMAL, false, emptySet()))
        send(start())
        val controller = Robolectric.buildService(TableReadService::class.java, shadowOf(app).nextStartedService).create().startCommand(0, 3)
        shadowOf(ShadowTextToSpeech.getLastTextToSpeechInstance()).onInitListener.onInit(TextToSpeech.SUCCESS)
        val looper = shadowOf(Looper.getMainLooper()); looper.idle()
        assertEquals("playing", snapshot().getString("status"))
        send(request("stop")); looper.idle()
        assertEquals("idle", snapshot().getString("status"))
        val service = shadowOf(controller.get())
        assertTrue(service.isForegroundStopped)
        // stopSelf(id), not stopSelf(): a start sent after this one must not be cut off.
        assertTrue(service.isStoppedBySelf)
        assertEquals(3, service.stopSelfId)
        controller.destroy()
    }

    @Test fun removingTheOwnerCancelsAQueueWhoseStartHasNotBeenDelivered() {
        send(start(owner = "main-1"))
        val intent = shadowOf(app).nextStartedService
        val controller = Robolectric.buildService(TableReadService::class.java, intent).create()
        controller.get().onTaskRemoved(Intent().setClassName(app.packageName, "${app.packageName}.WindowActivity1"))
        controller.startCommand(0, 1)
        assertTrue(shadowOf(controller.get()).isStoppedBySelf)
        assertEquals("idle", send(request("snapshot", owner = "main-1")).getString("status"))
        controller.destroy()
    }
}
