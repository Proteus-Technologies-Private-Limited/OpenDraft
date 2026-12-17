package com.proteus.opendraft

import android.app.Activity

/**
 * Google Play's in-app review sheet.
 *
 * Only the Play build (the .aab) compiles this file and links Google's
 * proprietary review library: CI adds both when OPENDRAFT_PLAY_BUILD=1. The
 * APK on GitHub Releases — the one F-Droid-style repositories such as
 * IzzyOnDroid serve — is built without them, and there
 * MainActivity.requestReview finds no PlayReview class and asks nothing. A
 * sideloaded install could never show Play's sheet anyway.
 *
 * Called by name from MainActivity (kept by jni-keep-rules.pro), on the main
 * thread.
 */
object PlayReview {
    @JvmStatic
    fun launch(activity: Activity) {
        try {
            val manager = com.google.android.play.core.review.ReviewManagerFactory.create(activity)
            manager.requestReviewFlow().addOnCompleteListener { request ->
                if (request.isSuccessful && !activity.isFinishing) {
                    manager.launchReviewFlow(activity, request.result)
                } else {
                    android.util.Log.w("OpenDraft", "review flow unavailable", request.exception)
                }
            }
        } catch (e: Exception) {
            android.util.Log.w("OpenDraft", "review request failed", e)
        }
    }
}
