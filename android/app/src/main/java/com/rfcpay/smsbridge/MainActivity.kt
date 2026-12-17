package com.rfcpay.smsbridge

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ClipboardManager
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.text.format.DateUtils
import android.view.View
import android.view.WindowInsets
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import kotlin.concurrent.thread

/** Setup checklist and the last messages. The app does its work without this screen being open. */
class MainActivity : Activity() {
    private lateinit var content: LinearLayout
    private val handler = Handler(Looper.getMainLooper())
    private val refresh = object : Runnable {
        override fun run() {
            render()
            handler.postDelayed(this, 3_000)
        }
    }
    private val primaryTextColor by lazy {
        obtainStyledAttributes(intArrayOf(android.R.attr.textColorPrimary)).run { getColorStateList(0).also { recycle() } }
    }
    private var testing = false
    private var serverMessage: String? = null
    private var shown: Any? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val pad = dp(20)
        content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(pad, pad, pad, pad)
        }
        val scroll = ScrollView(this).apply {
            addView(content)
            setOnApplyWindowInsetsListener { v, insets ->
                if (Build.VERSION.SDK_INT >= 30) {
                    val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
                    v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
                }
                insets
            }
        }
        actionBar?.hide()
        setContentView(scroll)
        SyncWorker.schedulePeriodic(this)
    }

    override fun onResume() {
        super.onResume()
        handler.post(refresh)
    }

    override fun onPause() {
        handler.removeCallbacks(refresh)
        super.onPause()
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        render()
    }

    private fun render() {
        val smsAllowed = SMS_PERMISSIONS.all { checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }
        val unrestricted = getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(packageName)
        val config = Config.load(this)
        val recent = SmsQueue.get(this).recent()

        val state = listOf(smsAllowed, unrestricted, config, recent, testing, serverMessage)
        if (state == shown) return // don't rebuild the buttons under the user's finger
        shown = state
        content.removeAllViews()

        text(getString(R.string.app_name), 24f, bold = true)
        text(getString(R.string.intro), 14f)

        step(R.string.step_permission, if (smsAllowed) R.string.done else R.string.permission_missing)
        if (!smsAllowed) {
            button(R.string.allow) { requestPermissions(SMS_PERMISSIONS, 1) }
            button(R.string.app_settings) { open(Settings.ACTION_APPLICATION_DETAILS_SETTINGS) }
        }

        step(R.string.step_battery, if (unrestricted) R.string.done else R.string.battery_missing)
        if (!unrestricted) button(R.string.allow) { requestBatteryExemption() }

        step(R.string.step_server, if (config != null) R.string.configured else R.string.server_missing)
        config?.let { text(it.url, 14f) }
        serverMessage?.let { text(it, 14f, bold = true) }
        button(R.string.paste_code) { pasteCode() }
        if (config != null) {
            button(if (testing) R.string.testing else R.string.test_connection, enabled = !testing) { test(config) }
        }

        text(getString(R.string.recent), 18f, bold = true, top = 24)
        if (recent.isEmpty()) text(getString(R.string.recent_empty), 14f)
        for (sms in recent) {
            val time = DateUtils.formatDateTime(
                this, sms.receivedAt, DateUtils.FORMAT_SHOW_DATE or DateUtils.FORMAT_SHOW_TIME,
            )
            text("${sms.sender} · $time", 14f, bold = true, top = 12)
            text(stateLabel(sms), 14f, top = 0)
            text(sms.body, 12f, top = 0)
        }
    }

    private fun stateLabel(sms: QueuedSms): String = when (sms.state) {
        SmsQueue.PENDING -> getString(R.string.state_pending)
        SmsQueue.FAILED -> getString(R.string.state_failed, sms.result)
        else -> when (sms.result) {
            "matched" -> getString(R.string.result_matched)
            "parsed" -> getString(R.string.result_parsed)
            "duplicate" -> getString(R.string.result_duplicate)
            else -> getString(R.string.result_unparsed)
        }
    }

    private fun pasteCode() {
        val code = getSystemService(ClipboardManager::class.java).primaryClip?.getItemAt(0)?.coerceToText(this)
        val config = code?.let { Config.parse(it.toString()) }
        if (config == null) {
            Toast.makeText(this, R.string.bad_code, Toast.LENGTH_LONG).show()
            return
        }
        if (!BuildConfig.DEBUG && !config.url.startsWith("https://")) {
            Toast.makeText(this, R.string.https_required, Toast.LENGTH_LONG).show()
            return
        }
        Config.save(this, config)
        test(config)
    }

    private fun test(config: Config) {
        testing = true
        serverMessage = null
        render()
        thread {
            var outcome = Uploader.testConnection(config)
            if (outcome == Outcome.Ok) outcome = Uploader.sendPending(applicationContext)
            runOnUiThread {
                testing = false
                serverMessage = when (outcome) {
                    Outcome.Ok -> getString(R.string.connected)
                    Outcome.NoNetwork -> getString(R.string.error_network)
                    is Outcome.Refused -> getString(R.string.error_auth, outcome.message)
                    is Outcome.ServerError -> getString(R.string.error_http, outcome.code)
                    Outcome.NotConfigured -> getString(R.string.server_missing)
                }
                render()
            }
        }
    }

    // This app exists only to react to incoming SMS, the use case this exemption is meant for.
    @SuppressLint("BatteryLife")
    private fun requestBatteryExemption() = open(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS)

    private fun open(action: String) = startActivity(Intent(action, Uri.parse("package:$packageName")))

    private fun step(title: Int, status: Int) {
        text(getString(title), 18f, bold = true, top = 24)
        text(getString(status), 14f)
    }

    private fun text(value: String, size: Float, bold: Boolean = false, top: Int = 6) {
        add(top, TextView(this).apply {
            text = value
            textSize = size
            if (bold) {
                setTypeface(typeface, Typeface.BOLD)
                setTextColor(primaryTextColor)
            }
        })
    }

    private fun button(label: Int, enabled: Boolean = true, onClick: () -> Unit) {
        add(6, Button(this).apply {
            setText(label)
            isAllCaps = false
            isEnabled = enabled
            setOnClickListener { onClick() }
        })
    }

    private fun add(top: Int, view: View) {
        val params = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT)
        params.topMargin = dp(top)
        content.addView(view, params)
    }

    private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()

    private companion object {
        val SMS_PERMISSIONS = arrayOf(Manifest.permission.RECEIVE_SMS, Manifest.permission.READ_SMS)
    }
}
