package org.anypath.installer

import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.provider.Settings
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.view.View
import android.webkit.MimeTypeMap
import android.webkit.WebView
import androidx.annotation.RequiresApi
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.io.IOException
import java.net.URL
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.net.ssl.HttpsURLConnection
import kotlin.concurrent.thread

@InvokeArg
class FetchArgs {
    lateinit var url: String
    lateinit var name: String
    var limit: Long = 0
}

@InvokeArg
class NameArgs {
    lateinit var name: String
}

@InvokeArg
class ExportArgs {
    lateinit var path: String
    lateinit var name: String
}

@InvokeArg
class AppearanceArgs {
    var dark: Boolean = false
}

@InvokeArg
class WrapKeyArgs {
    lateinit var data: IntArray
}

@InvokeArg
class UnwrapKeyArgs {
    lateinit var text: String
}

private const val KEY_ALIAS = "org.anypath.vault"
private const val ACTION = "org.anypath.installer.STATUS"
private val SAFE_NAME = Regex("^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")

// Called only from Rust. Rust chooses the URL from the verified update feed
// and checks the signature of every file before asking to install it.
@TauriPlugin
class InstallerPlugin(private val activity: Activity) : Plugin(activity) {
    @Volatile private var received = 0L
    @Volatile private var total = -1L

    private val status = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, 1) !=
                PackageInstaller.STATUS_PENDING_USER_ACTION) return
            val confirm = if (Build.VERSION.SDK_INT >= 33) {
                intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
            } else {
                @Suppress("DEPRECATION")
                intent.getParcelableExtra(Intent.EXTRA_INTENT)
            } ?: return
            confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(confirm)
        }
    }

    init {
        ContextCompat.registerReceiver(
            activity, status, IntentFilter(ACTION), ContextCompat.RECEIVER_NOT_EXPORTED
        )
    }

    // Android 15 and later draw every app behind the status and navigation
    // bars. The page keeps clear of them, the display cutout and the keyboard;
    // the strips behind the bars take the page's background color.
    override fun load(webView: WebView) {
        super.load(webView)
        val content = activity.findViewById<View>(android.R.id.content)
        ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
            val safe = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or
                    WindowInsetsCompat.Type.displayCutout() or
                    WindowInsetsCompat.Type.ime()
            )
            view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
            WindowInsetsCompat.CONSUMED
        }
        ViewCompat.requestApplyInsets(content)
        val night = activity.resources.configuration.uiMode and
            android.content.res.Configuration.UI_MODE_NIGHT_MASK
        paint(night == android.content.res.Configuration.UI_MODE_NIGHT_YES)
    }

    private fun paint(dark: Boolean) {
        // The page background, --bg in web/src/style.css.
        val color = if (dark) 0xFF101419.toInt() else 0xFFF7F9FB.toInt()
        activity.findViewById<View>(android.R.id.content).setBackgroundColor(color)
        val window = activity.window
        window.decorView.setBackgroundColor(color)
        val bars = WindowCompat.getInsetsController(window, window.decorView)
        bars.isAppearanceLightStatusBars = !dark
        bars.isAppearanceLightNavigationBars = !dark
    }

    // The page reports the theme it shows, which the user may set apart
    // from the system's.
    @Command
    fun appearance(invoke: Invoke) {
        val args = invoke.parseArgs(AppearanceArgs::class.java)
        activity.runOnUiThread { paint(args.dark) }
        invoke.resolve()
    }

    private fun file(name: String): File {
        if (!SAFE_NAME.matches(name)) throw IOException("invalid name")
        val dir = File(activity.cacheDir, "updates")
        dir.mkdirs()
        return File(dir, name)
    }

    @Command
    fun fetch(invoke: Invoke) {
        val args = invoke.parseArgs(FetchArgs::class.java)
        thread {
            var connection: HttpsURLConnection? = null
            try {
                val target = file(args.name)
                val part = file(args.name + ".part")
                val url = URL(args.url)
                if (url.protocol != "https") throw IOException("HTTPS required")
                connection = url.openConnection() as HttpsURLConnection
                connection.instanceFollowRedirects = false
                connection.connectTimeout = 10_000
                connection.readTimeout = 45_000
                if (connection.responseCode != 200) throw IOException("HTTP " + connection.responseCode)
                received = 0
                total = connection.contentLengthLong
                if (total > args.limit) throw IOException("too large")
                connection.inputStream.use { input ->
                    part.outputStream().use { output ->
                        val buffer = ByteArray(64 * 1024)
                        while (true) {
                            val n = input.read(buffer)
                            if (n < 0) break
                            if (received + n > args.limit) throw IOException("too large")
                            output.write(buffer, 0, n)
                            received += n
                        }
                    }
                }
                if (!part.renameTo(target)) throw IOException("cannot store download")
                val result = JSObject()
                result.put("path", target.absolutePath)
                invoke.resolve(result)
            } catch (e: Exception) {
                invoke.reject(e.message ?: "download failed")
            } finally {
                connection?.disconnect()
            }
        }
    }

    // A file the user saved from another device: from cache/downloads into
    // the system downloads folder. The media store picks a free name.
    @Command
    fun export(invoke: Invoke) {
        val args = invoke.parseArgs(ExportArgs::class.java)
        thread {
            val source = File(args.path)
            try {
                val root = File(activity.cacheDir, "downloads").canonicalFile
                if (source.canonicalFile.parentFile != root) throw IOException("路径无效")
                if (Build.VERSION.SDK_INT < 29) throw IOException("保存到下载文件夹需要 Android 10 或更高版本")
                val result = JSObject()
                result.put("name", store(source, args.name))
                invoke.resolve(result)
            } catch (e: Exception) {
                invoke.reject(e.message ?: "无法保存到下载文件夹")
            }
        }
    }

    @RequiresApi(29)
    private fun store(source: File, name: String): String {
        val resolver = activity.contentResolver
        val type = MimeTypeMap.getSingleton()
            .getMimeTypeFromExtension(name.substringAfterLast('.', "").lowercase())
            ?: "application/octet-stream"
        val values = ContentValues()
        values.put(MediaStore.Downloads.DISPLAY_NAME, name)
        values.put(MediaStore.Downloads.MIME_TYPE, type)
        values.put(MediaStore.Downloads.IS_PENDING, 1)
        val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
            ?: throw IOException("无法保存到下载文件夹")
        try {
            val output = resolver.openOutputStream(uri) ?: throw IOException("无法保存到下载文件夹")
            output.use { out -> source.inputStream().use { it.copyTo(out, 64 * 1024) } }
            values.clear()
            values.put(MediaStore.Downloads.IS_PENDING, 0)
            resolver.update(uri, values, null, null)
        } catch (e: Exception) {
            resolver.delete(uri, null, null)
            throw e
        }
        resolver.query(uri, arrayOf(MediaStore.Downloads.DISPLAY_NAME), null, null, null)?.use {
            if (it.moveToFirst()) return it.getString(0) ?: name
        }
        return name
    }

    // The device key of the vault (openspec/changes/sync-key) is stored
    // encrypted under a Keystore key, which no app can read out.
    private fun wrapping(): SecretKey? {
        val store = KeyStore.getInstance("AndroidKeyStore")
        store.load(null)
        return store.getKey(KEY_ALIAS, null) as SecretKey?
    }

    @Command
    fun wrapKey(invoke: Invoke) {
        val args = invoke.parseArgs(WrapKeyArgs::class.java)
        try {
            val key = wrapping() ?: KeyGenerator
                .getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
                    init(
                        KeyGenParameterSpec.Builder(
                            KEY_ALIAS,
                            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
                        )
                            .setKeySize(256)
                            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                            .build()
                    )
                    generateKey()
                }
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, key)
            val sealed = cipher.doFinal(ByteArray(args.data.size) { args.data[it].toByte() })
            val result = JSObject()
            result.put("text", Base64.encodeToString(cipher.iv + sealed, Base64.NO_WRAP))
            invoke.resolve(result)
        } catch (e: Exception) {
            invoke.reject(e.message ?: "keystore failed")
        }
    }

    @Command
    fun unwrapKey(invoke: Invoke) {
        val args = invoke.parseArgs(UnwrapKeyArgs::class.java)
        try {
            val result = JSObject()
            val key = wrapping() ?: return invoke.resolve(result)
            val all = Base64.decode(args.text, Base64.NO_WRAP)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, all, 0, 12))
            val data = JSArray()
            for (b in cipher.doFinal(all, 12, all.size - 12)) data.put(b.toInt() and 255)
            result.put("data", data)
            invoke.resolve(result)
        } catch (e: Exception) {
            invoke.reject(e.message ?: "keystore failed")
        }
    }

    @Command
    fun progress(invoke: Invoke) {
        val result = JSObject()
        result.put("received", received)
        result.put("total", total)
        invoke.resolve(result)
    }

    @Command
    fun install(invoke: Invoke) {
        val args = invoke.parseArgs(NameArgs::class.java)
        if (Build.VERSION.SDK_INT >= 26 && !activity.packageManager.canRequestPackageInstalls()) {
            activity.runOnUiThread {
                activity.startActivity(
                    Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + activity.packageName)
                    )
                )
            }
            invoke.reject("install permission required", "permission")
            return
        }
        thread {
            try {
                val apk = file(args.name)
                val installer = activity.packageManager.packageInstaller
                val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
                params.setAppPackageName(activity.packageName)
                val id = installer.createSession(params)
                installer.openSession(id).use { session ->
                    session.openWrite("AnyPath.apk", 0, apk.length()).use { output ->
                        apk.inputStream().use { it.copyTo(output) }
                        session.fsync(output)
                    }
                    val flags = PendingIntent.FLAG_UPDATE_CURRENT or
                        (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
                    val callback = PendingIntent.getBroadcast(
                        activity, id, Intent(ACTION).setPackage(activity.packageName), flags
                    )
                    session.commit(callback.intentSender)
                }
                invoke.resolve()
            } catch (e: Exception) {
                invoke.reject(e.message ?: "install failed")
            }
        }
    }
}
