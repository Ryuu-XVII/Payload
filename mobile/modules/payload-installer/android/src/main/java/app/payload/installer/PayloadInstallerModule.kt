package app.payload.installer

import android.app.PendingIntent
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.os.SystemClock
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject
import java.security.MessageDigest

class PayloadInstallerModule : Module() {
  private val context get() = requireNotNull(appContext.reactContext).applicationContext
  private val activity get() = requireNotNull(appContext.currentActivity)
  private var missingSessionId = -1
  private var missingSince = 0L

  override fun definition() = ModuleDefinition {
    Name("PayloadInstaller")

    OnCreate {
      appContext.reactContext?.applicationContext?.let { ApkDownloadService.dismissStaleProgress(it) }
    }

    Function("device") {
      val ownPackage = requireNotNull(installedPackage(context.packageName))
      mapOf("sdk" to Build.VERSION.SDK_INT, "packageId" to ownPackage.packageName,
        "versionCode" to versionCode(ownPackage).toDouble(), "versionName" to ownPackage.versionName)
    }

    AsyncFunction("lookup") { packages: List<String> ->
      packages.associateWith { id ->
        installedPackage(id)?.let { info ->
          mapOf("versionCode" to versionCode(info).toDouble(), "versionName" to info.versionName)
        }
      }
    }

    AsyncFunction("openApp") { id: String ->
      val intent = context.packageManager.getLaunchIntentForPackage(id)
        ?: throw failure("OPEN", "Android could not open this app.")
      activity.startActivity(intent)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("canInstall") { canInstall() }

    AsyncFunction("openInstallSettings") {
      activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}")))
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("hasDownload") { id: String, version: Double, size: Double, sha256: String ->
      downloadedApk(context, id, version.toLong(), sha256).let { it.isFile && it.length() == size.toLong() }
    }

    AsyncFunction("downloadApk") { origin: String, token: String, id: String, name: String,
      version: Double, size: Double, sha256: String ->
      ApkDownloadService.enqueue(context, DownloadRequest(origin, token, id, name, version.toLong(), size.toLong(), sha256))
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("downloadState") { ApkDownloadService.status() }.runOnQueue(Queues.MAIN)

    AsyncFunction("clearDownloadResult") { id: String ->
      ApkDownloadService.clearResult(context, id)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("startInstall") { id: String, version: Double, size: Double, sha256: String ->
      withTransfer {
        prepareInstall(id, version.toLong(), size.toLong(), sha256)
      }
    }

    AsyncFunction("installState") { state() }.runOnQueue(Queues.MAIN)

    AsyncFunction("launchConfirmation") {
      val current = InstallState.read(context) ?: throw failure("INTERRUPTED", "Installation was interrupted.")
      if (current.getString("stage") != "confirm") return@AsyncFunction null
      val intent = InstallState.confirmation()
        ?: throw failure("INTERRUPTED", "Installation was interrupted.")
      activity.startActivity(intent)
      InstallState.write(context, current.put("stage", "waiting"))
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("cancelInstall") {
      // Android reports the abandoned session as cancelled, or ignores this once it has started installing.
      InstallState.read(context)?.takeIf { it.getString("stage") in listOf("confirm", "waiting") }?.let {
        runCatching { context.packageManager.packageInstaller.abandonSession(it.getInt("sessionId")) }
      }
      Unit
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("clearResult") { id: Int ->
      val current = InstallState.read(context)
      if (current?.optString("stage") == "finished") InstallState.forget(context, id)
    }.runOnQueue(Queues.MAIN)
  }

  private fun canInstall(): Boolean =
    Build.VERSION.SDK_INT < Build.VERSION_CODES.O || context.packageManager.canRequestPackageInstalls()

  @Suppress("DEPRECATION")
  private fun installedPackage(id: String): PackageInfo? = try {
    context.packageManager.getPackageInfo(id, 0)
  } catch (_: PackageManager.NameNotFoundException) {
    null
  }

  private fun state(): Map<String, Any>? {
    val current = InstallState.read(context) ?: return null
    val sessionId = current.getInt("sessionId")
    val packageId = current.getString("packageId")
    var stage = current.getString("stage")
    // Replacing Payload can kill its process before it receives the final installer callback.
    if (packageId == context.packageName && stage in listOf("waiting", "confirm") &&
      installedPackage(packageId)?.let { versionCode(it) >= current.getLong("versionCode") } == true) {
      stage = "finished"
      InstallState.write(context, current.put("stage", stage).put("result", "success"))
    }
    val installer = context.packageManager.packageInstaller
    val session = if (stage == "finished") null else installer.getSessionInfo(sessionId)
    if (!transferBusy.get() && stage != "finished") {
      if (session == null && missingSessionId != sessionId) {
        missingSessionId = sessionId
        missingSince = SystemClock.elapsedRealtime()
      }
      if (session != null) missingSessionId = -1
      val noResult = session == null && SystemClock.elapsedRealtime() - missingSince > 3000
      val lostConfirmation = stage == "confirm" && InstallState.confirmation() == null
      val lostCommit = stage == "preparing"
      if (noResult || lostConfirmation || lostCommit) {
        if (session != null) runCatching { installer.abandonSession(sessionId) }
        stage = "finished"
        val installed = noResult && !lostCommit &&
          installedPackage(packageId)?.let { versionCode(it) >= current.getLong("versionCode") } == true
        InstallState.write(context, current.put("stage", stage).put("result", if (installed) "success" else "interrupted"))
      }
    }
    val result = current.optString("result")
    return buildMap {
      put("sessionId", sessionId)
      put("packageId", packageId)
      put("stage", stage)
      if (stage != "finished" && session != null) put("progress", session.progress.toDouble())
      if (result.isNotEmpty()) put("result", result)
    }
  }

  private inline fun withTransfer(work: () -> Unit) {
    if (!transferBusy.compareAndSet(false, true)) throw failure("BUSY", "Another APK operation is in progress.")
    try {
      if (InstallState.read(context) != null) throw failure("BUSY", "Finish the current install first.")
      work()
    } finally {
      transferBusy.set(false)
    }
  }

  private fun prepareInstall(id: String, version: Long, size: Long, sha256: String) {
    if (!canInstall()) throw failure("PERMISSION", "Allow installs from Payload in Android settings.")
    if (id == context.packageName && version <= versionCode(requireNotNull(installedPackage(id)))) {
      throw failure("CURRENT_VERSION", "Payload is already running this version or a newer one.")
    }
    val apk = downloadedApk(context, id, version, sha256)
    if (!apk.isFile || apk.length() != size) throw failure("MISSING_APK", "Download the APK before installing.")
    val installer = context.packageManager.packageInstaller
    var sessionId: Int? = null
    try {
      val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
        setAppPackageName(id)
        setSize(size)
        if (Build.VERSION.SDK_INT >= 31) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED)
      }
      val created = installer.createSession(params)
      sessionId = created
      InstallState.write(context, JSONObject().put("sessionId", created).put("packageId", id)
        .put("versionCode", version).put("stage", "preparing"))
      installer.openSession(created).use { session ->
        val digest = MessageDigest.getInstance("SHA-256")
        session.openWrite("base.apk", 0, size).use { output ->
          apk.inputStream().use { input ->
            val buffer = ByteArray(64 * 1024)
            var copied = 0L
            var lastProgress = -1
            while (true) {
              val count = input.read(buffer)
              if (count < 0) break
              output.write(buffer, 0, count)
              digest.update(buffer, 0, count)
              copied += count
              val progress = (copied * 100 / size).toInt().coerceAtMost(100)
              if (progress != lastProgress) {
                session.setStagingProgress(progress / 100f)
                lastProgress = progress
              }
            }
          }
          if (digest.hex() != sha256) {
            apk.delete()
            throw failure("INTEGRITY", "The saved APK did not pass its SHA-256 check. Download it again.")
          }
          session.fsync(output)
        }
        val callback = Intent(context, InstallResultReceiver::class.java)
          .setAction("app.payload.installer.INSTALL_RESULT")
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or
          (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
        val receiver = PendingIntent.getBroadcast(context, created, callback, flags)
        session.commit(receiver.intentSender)
        ApkDownloadService.dismissResult(context)
        completeCommit(created)
      }
    } catch (error: Exception) {
      sessionId?.let {
        runCatching { installer.abandonSession(it) }
        InstallState.forget(context, it)
      }
      if (error is CodedException) throw error
      throw failure("STAGING", "Android could not prepare the APK. Check available storage and retry.")
    }
  }

  private fun completeCommit(id: Int) {
    // Persist the committed state without overwriting a callback that arrived first.
    synchronized(InstallState) {
      val current = InstallState.read(context) ?: return
      if (current.getInt("sessionId") == id && current.getString("stage") == "preparing") {
        InstallState.write(context, current.put("stage", "waiting"))
      }
    }
  }

}
