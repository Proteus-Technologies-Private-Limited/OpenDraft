package com.proteus.opendraft

import android.view.WindowManager.LayoutParams
import android.webkit.WebView
import androidx.activity.ComponentActivity
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * keepKeyboardStateOnReturn (WindowActivities.kt): a keyboard the writer
 * closed must stay closed when a window comes back, without changing how the
 * window resizes for the keyboard.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [28, 35], manifest = Config.NONE)
class KeyboardStateTest {
    private fun mode(activity: ComponentActivity) = activity.window.attributes.softInputMode

    @Test fun undeclaredModeKeepsTheKeyboardAsLeftAndStillResizes() {
        val activity = Robolectric.buildActivity(ComponentActivity::class.java).create().get()
        assertEquals(LayoutParams.SOFT_INPUT_ADJUST_UNSPECIFIED, mode(activity) and LayoutParams.SOFT_INPUT_MASK_ADJUST)
        activity.keepKeyboardStateOnReturn()
        assertEquals(LayoutParams.SOFT_INPUT_STATE_UNCHANGED, mode(activity) and LayoutParams.SOFT_INPUT_MASK_STATE)
        // Setting the state on its own would turn an unspecified adjust into
        // "pan"; the resize these windows had before is kept explicitly.
        @Suppress("DEPRECATION")
        assertEquals(LayoutParams.SOFT_INPUT_ADJUST_RESIZE, mode(activity) and LayoutParams.SOFT_INPUT_MASK_ADJUST)
    }

    /**
     * A Play Store review from Android 10: the keyboard covered the line being
     * written. The page has to be told where the keyboard begins there too, but
     * not that it is down, which these insets cannot tell from one that floats.
     */
    @Config(sdk = [28, 29])
    @Suppress("DEPRECATION") // setSystemWindowInsets: the only way these versions report the keyboard
    @Test fun beforeAndroid11ReportsWhereTheKeyboardBeginsButNotThatItIsDown() {
        val controller = Robolectric.buildActivity(ComponentActivity::class.java)
        val activity = controller.get()
        activity.setTheme(android.R.style.Theme_Material_Light_NoActionBar) // as the app: no 56 px offset
        controller.setup()
        var reachedWebView = 0
        val view = object : WebView(activity) {
            override fun onApplyWindowInsets(insets: android.view.WindowInsets): android.view.WindowInsets {
                reachedWebView++
                return super.onApplyWindowInsets(insets)
            }
        }
        activity.setContentView(view)
        KeyboardVisibility.attach(view, activity)
        // Robolectric's WebView provider ignores layout: set both frames directly.
        for (v in listOf(activity.window.decorView, view)) {
            for ((field, value) in mapOf("mLeft" to 0, "mTop" to 0, "mRight" to 1080, "mBottom" to 2280)) {
                org.robolectric.util.ReflectionHelpers.setField(v, field, value)
            }
        }
        val report = shadowOf(view).getJavascriptInterface(KeyboardVisibility.INTERFACE)
        assertTrue(report is KeyboardGeometry)
        assertFalse(report.javaClass.methods.any { it.name == "isVisible" })
        fun dispatch(bottom: Int) = ViewCompat.dispatchApplyWindowInsets(view,
            WindowInsetsCompat.Builder().setSystemWindowInsets(Insets.of(0, 63, 0, bottom)).build())
        fun snapshot() = org.json.JSONObject((report as KeyboardGeometry).snapshot())
        dispatch(800)
        assertTrue(snapshot().getBoolean("visible"))
        assertEquals(1480, snapshot().getInt("bottom"))
        dispatch(0)
        assertFalse(snapshot().getBoolean("visible"))
        assertEquals(2280, snapshot().getInt("bottom"))
        assertEquals(2, reachedWebView)
    }

    @Config(sdk = [35])
    @Test fun reportsKeyboardVisibilityAndPassesInsetsOn() {
        val activity = Robolectric.buildActivity(ComponentActivity::class.java).setup().get()
        var reachedWebView = 0
        val view = object : WebView(activity) {
            override fun onApplyWindowInsets(insets: android.view.WindowInsets): android.view.WindowInsets {
                reachedWebView++
                return super.onApplyWindowInsets(insets)
            }
        }
        KeyboardVisibility.attach(view, activity)
        val report = shadowOf(view).getJavascriptInterface(KeyboardVisibility.INTERFACE) as KeyboardVisibility
        assertFalse(report.isVisible())
        fun dispatch(imeVisible: Boolean) = ViewCompat.dispatchApplyWindowInsets(view,
            WindowInsetsCompat.Builder()
                .setInsets(WindowInsetsCompat.Type.ime(), Insets.of(0, 0, 0, if (imeVisible) 800 else 0))
                .setVisible(WindowInsetsCompat.Type.ime(), imeVisible)
                .build())
        dispatch(true)
        assertTrue(report.isVisible())
        dispatch(false)
        assertFalse(report.isVisible())
        // The WebView's own inset handling (safe areas) still runs.
        assertEquals(2, reachedWebView)
    }

    @Config(sdk = [35])
    @Test fun geometryIsRelativeToEachWebViewAndRecoversAfterHideAndResize() {
        val controller = Robolectric.buildActivity(ComponentActivity::class.java)
        val activity = controller.get()
        // Match the app's edge-to-edge, no-native-action-bar window. The
        // default test Activity theme otherwise adds a 56 px content offset.
        activity.setTheme(android.R.style.Theme_Material_Light_NoActionBar)
        controller.setup()
        val root = android.widget.FrameLayout(activity)
        val view = WebView(activity)
        root.addView(view, android.widget.FrameLayout.LayoutParams(1000, 1600).apply {
            leftMargin = 100
            topMargin = 200
        })
        activity.setContentView(root)
        activity.window.decorView.layout(0, 0, 1200, 2000)
        root.measure(android.view.View.MeasureSpec.makeMeasureSpec(1200, android.view.View.MeasureSpec.EXACTLY),
            android.view.View.MeasureSpec.makeMeasureSpec(2000, android.view.View.MeasureSpec.EXACTLY))
        root.layout(0, 0, 1200, 2000)
        // WebView.setFrame delegates to its provider; Robolectric's provider
        // is a stub. Set the View frame explicitly, then exercise real inset
        // dispatch/global-layout handling. APK tests cover actual WebView layout.
        fun frame(left: Int, top: Int, right: Int, bottom: Int) {
            org.robolectric.util.ReflectionHelpers.setField(view, "mLeft", left)
            org.robolectric.util.ReflectionHelpers.setField(view, "mTop", top)
            org.robolectric.util.ReflectionHelpers.setField(view, "mRight", right)
            org.robolectric.util.ReflectionHelpers.setField(view, "mBottom", bottom)
        }
        frame(100, 200, 1100, 1800)
        KeyboardVisibility.attach(view, activity)
        val report = shadowOf(view).getJavascriptInterface(KeyboardVisibility.INTERFACE) as KeyboardVisibility
        fun dispatch(visible: Boolean, bottom: Int) = ViewCompat.dispatchApplyWindowInsets(view,
            WindowInsetsCompat.Builder()
                .setInsets(WindowInsetsCompat.Type.systemBars(), Insets.of(0, 56, 0, 0))
                .setVisible(WindowInsetsCompat.Type.systemBars(), true)
                .setInsets(WindowInsetsCompat.Type.ime(), Insets.of(0, 0, 0, bottom))
                .setVisible(WindowInsetsCompat.Type.ime(), visible).build())
        dispatch(true, 800)
        var json = org.json.JSONObject(report.snapshot())
        assertTrue(report.snapshot(), json.getBoolean("available"))
        assertEquals(1600, json.getInt("height"))
        assertEquals(1000, json.getInt("bottom")) // 2000 - 800 - WebView top 200
        assertEquals(0, json.getInt("top")) // this WebView starts below the status bar
        frame(0, 0, 1000, 1600)
        view.viewTreeObserver.dispatchOnGlobalLayout()
        assertEquals(56, org.json.JSONObject(report.snapshot()).getInt("top"))
        // A WebView already resized above the IME must not lose that height again.
        frame(100, 200, 1100, 1200)
        view.viewTreeObserver.dispatchOnGlobalLayout()
        json = org.json.JSONObject(report.snapshot())
        assertEquals(1000, json.getInt("height"))
        assertEquals(1000, json.getInt("bottom"))
        dispatch(false, 800) // stale hidden inset cannot occlude the page
        assertEquals(1000, org.json.JSONObject(report.snapshot()).getInt("bottom"))
        val other = WebView(activity)
        root.addView(other)
        other.layout(0, 0, 500, 600)
        KeyboardVisibility.attach(other, activity)
        val second = shadowOf(other).getJavascriptInterface(KeyboardVisibility.INTERFACE) as KeyboardVisibility
        assertFalse(second.isVisible())
        assertFalse(org.json.JSONObject(second.snapshot()).getBoolean("available"))
        activity.finish()
        // Explicit lifecycle destruction removes the read-only interfaces.
        report.onDestroy(activity)
        assertNull(shadowOf(view).getJavascriptInterface(KeyboardVisibility.INTERFACE))
        val before = report.snapshot()
        view.viewTreeObserver.dispatchOnGlobalLayout()
        assertEquals(before, report.snapshot())
    }

    @Test fun aDeclaredAdjustModeIsLeftAlone() {
        val activity = Robolectric.buildActivity(ComponentActivity::class.java).create().get()
        activity.window.setSoftInputMode(LayoutParams.SOFT_INPUT_ADJUST_PAN or LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE)
        activity.keepKeyboardStateOnReturn()
        assertEquals(LayoutParams.SOFT_INPUT_ADJUST_PAN, mode(activity) and LayoutParams.SOFT_INPUT_MASK_ADJUST)
        assertEquals(LayoutParams.SOFT_INPUT_STATE_UNCHANGED, mode(activity) and LayoutParams.SOFT_INPUT_MASK_STATE)
    }

    @Config(sdk = [35])
    @Test fun aTearingDownWebViewCannotBreakInsetDispatchOrTheCachedReport() {
        val controller = Robolectric.buildActivity(ComponentActivity::class.java).setup()
        val activity = controller.get()
        var attempts = 0
        val view = object : WebView(activity) {
            override fun evaluateJavascript(script: String, resultCallback: android.webkit.ValueCallback<String>?) {
                attempts++
                throw IllegalStateException("WebView is being destroyed")
            }
        }
        KeyboardVisibility.attach(view, activity)
        val report = shadowOf(view).getJavascriptInterface(KeyboardVisibility.INTERFACE) as KeyboardVisibility
        fun dispatch(visible: Boolean) = ViewCompat.dispatchApplyWindowInsets(view,
            WindowInsetsCompat.Builder()
                .setInsets(WindowInsetsCompat.Type.ime(), Insets.of(0, 0, 0, 800))
                .setVisible(WindowInsetsCompat.Type.ime(), visible).build())
        dispatch(true)
        assertTrue(report.isVisible())
        assertTrue(org.json.JSONObject(report.snapshot()).getBoolean("visible"))
        dispatch(false)
        assertFalse(report.isVisible())
        assertTrue(attempts >= 2)
        report.onDestroy(activity)
        val cached = report.snapshot()
        val before = attempts
        view.viewTreeObserver.dispatchOnGlobalLayout()
        assertEquals(cached, report.snapshot())
        assertEquals(before, attempts)
        controller.pause().stop().destroy()
    }
}
