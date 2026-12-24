package app.payload.installer

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import android.text.format.Formatter
import expo.modules.kotlin.exception.CodedException
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URI
import java.security.MessageDigest
import java.util.UUID

internal data class DownloadRequest(
  val origin: String, val ownerToken: String, val packageId: String, val name: String,
  val version: Long, val size: Long, val sha256: String,
)

internal data class DownloadStatus(
  val id: String, val packageId: String, val name: String, val version: Long, val size: Long,
  val sha256: String, val received: Long = 0, val stage: String = "downloading", val error: String? = null,
) {
  val active get() = stage == "downloading" || stage == "verifying"

  fun asMap() = mapOf(
    "id" to id, "packageId" to packageId, "versionCode" to version.toDouble(),
    "totalBytes" to size.toDouble(), "received" to received.toDouble(), "sha256" to sha256,
    "stage" to stage, "error" to error,
  )
}

class ApkDownloadService : Service() {
  private val notifications get() = getSystemService(NotificationManager::class.java)
  private val main = Handler(Looper.getMainLooper())
  private var worker: Thread? = null
  private var foreground = false

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val request = pending
    val status = current
    if (request == null || status == null) {
      if (worker == null) stopSelf(startId)
      return START_NOT_STICKY
    }
    pending = null
    try {
      if (Build.VERSION.SDK_INT >= 26) {
        notifications.createNotificationChannel(NotificationChannel(
          CHANNEL, "APK downloads", NotificationManager.IMPORTANCE_LOW,
        ).apply { description = "Download progress and when an APK is ready to install" })
      }
      notifications.cancel(RESULT_NOTIFICATION)
      startForeground(NOTIFICATION, notification(status))
      foreground = true
    } catch (_: Exception) {
      finish(status.copy(stage = "failed", error = "ERR_PAYLOAD_DOWNLOAD_START"))
      return START_NOT_STICKY
    }

    worker = Thread({
      val result = try {
        save(request, status)
        status.copy(stage = "downloaded", received = status.size)
      } catch (error: Exception) {
        val code = if (error is InterruptedException || Thread.currentThread().isInterrupted) {
          "ERR_PAYLOAD_DOWNLOAD_INTERRUPTED"
        } else {
          (error as? CodedException)?.code ?: "ERR_PAYLOAD_DOWNLOAD"
        }
        (current ?: status).copy(stage = "failed", error = code)
      }
      main.post { finish(result) }
    }, "Payload APK download").also { it.start() }
    return START_NOT_STICKY
  }

  override fun onTimeout(startId: Int, fgsType: Int) {
    worker?.interrupt()
    stopSelf()
  }

  override fun onDestroy() {
    worker?.interrupt()
    foreground = false
    super.onDestroy()
  }

  private fun finish(result: DownloadStatus) {
    worker = null
    current = result
    transferBusy.set(false)
    if (foreground) {
      runCatching { stopForeground(STOP_FOREGROUND_REMOVE) }
      foreground = false
    }
    // The result has its own ID so a dropped or late progress update cannot leave a stale notification.
    runCatching { notifications.cancel(NOTIFICATION) }
    if (result.error != "ERR_PAYLOAD_DOWNLOAD_START") {
      runCatching { notifications.notify(RESULT_NOTIFICATION, notification(result)) }
    }
    stopSelf()
  }

  private fun notification(status: DownloadStatus): Notification {
    val ongoing = status.active
    val percent = (status.received * 100 / status.size).toInt().coerceIn(0, 100)
    val verifying = status.stage == "verifying"
    val title = when {
      verifying -> "Verifying ${status.name}"
      ongoing -> "Downloading ${status.name}"
      status.stage == "downloaded" -> "${status.name} is ready to install"
      else -> "${status.name} download failed"
    }
    val text = when {
      verifying -> "Checking the downloaded APK"
      ongoing -> "$percent% · ${Formatter.formatShortFileSize(this, status.received)} of " +
        Formatter.formatShortFileSize(this, status.size)
      status.stage == "downloaded" -> "Open Payload to install the app"
      else -> "Open Payload to view the error or retry"
    }
    val launch = packageManager.getLaunchIntentForPackage(packageName)
    val action = launch?.let {
      PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }
    @Suppress("DEPRECATION")
    val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL) else Notification.Builder(this)
    if (ongoing && Build.VERSION.SDK_INT >= 31) builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
    return builder.setSmallIcon(if (ongoing) android.R.drawable.stat_sys_download else android.R.drawable.stat_sys_download_done)
      .setContentTitle(title).setContentText(text).setContentIntent(action)
      .setCategory(Notification.CATEGORY_PROGRESS).setVisibility(Notification.VISIBILITY_PRIVATE)
      .setOnlyAlertOnce(true).setOngoing(ongoing).setAutoCancel(!ongoing)
      .setProgress(if (ongoing && !verifying) 100 else 0, if (ongoing && !verifying) percent else 0, verifying)
      .build()
  }

  private fun requestUrl(request: DownloadRequest): String {
    val base = URI(request.origin)
    val address = base.resolve("/v1/downloads/${request.packageId}/${request.version}")
    val connection = connection(address)
    try {
      connection.requestMethod = "POST"
      connection.setRequestProperty("Authorization", "Bearer ${request.ownerToken}")
      connection.setRequestProperty("Accept", "application/json")
      when (connection.responseCode) {
        200 -> return connection.inputStream.bufferedReader().use { JSONObject(it.readText()).getString("url") }
        401 -> throw failure("DOWNLOAD_ACCESS", "The store rejected your owner token.")
        404, 410 -> throw failure("DOWNLOAD_UNAVAILABLE", "This APK is no longer available.")
        else -> throw failure("DOWNLOAD", "The store could not start the download. Try again.")
      }
    } finally {
      connection.disconnect()
    }
  }

  private fun connection(uri: URI): HttpURLConnection {
    val debug = applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0
    val local = uri.host in listOf("127.0.0.1", "localhost", "10.0.2.2")
    require(uri.scheme == "https" || (debug && local && uri.scheme == "http"))
    return (uri.toURL().openConnection() as HttpURLConnection).also {
      it.connectTimeout = 20_000
      it.readTimeout = 30_000
      it.instanceFollowRedirects = false
      it.useCaches = false
    }
  }

  private fun save(request: DownloadRequest, status: DownloadStatus) {
    val apk = downloadedApk(this, request.packageId, request.version, request.sha256)
    if (apk.isFile && apk.length() == request.size) return
    val directory = requireNotNull(apk.parentFile)
    val partial = File(directory, "download.part.apk")
    try {
      directory.mkdirs()
      partial.delete()
      if (directory.usableSpace < request.size) throw failure("STORAGE", "There is not enough free space for this APK.")
      download(requestUrl(request), partial, status)
      val verifying = status.copy(stage = "verifying", received = status.size)
      current = verifying
      runCatching { notifications.notify(NOTIFICATION, notification(verifying)) }
      verifyDigest(partial, request.sha256)
      @Suppress("DEPRECATION")
      val archive = packageManager.getPackageArchiveInfo(partial.path, 0)
      if (archive == null || archive.packageName != request.packageId || versionCode(archive) != request.version ||
        (archive.applicationInfo?.minSdkVersion ?: Int.MAX_VALUE) > Build.VERSION.SDK_INT) {
        throw failure("INCOMPATIBLE", "This APK is incompatible or does not match the selected release.")
      }
      if (Thread.currentThread().isInterrupted) throw InterruptedException()
      check(partial.renameTo(apk))
      directory.listFiles()?.filter { it != apk && it.extension == "apk" }?.forEach { it.delete() }
    } finally {
      partial.delete()
    }
  }

  private fun download(address: String, file: File, status: DownloadStatus) {
    var total = 0L
    var lastUpdate = 0L
    var lastNotification = 0L
    val connection = connection(URI(address))
    try {
      connection.setRequestProperty("Accept-Encoding", "identity")
      check(connection.responseCode == 200)
      connection.inputStream.use { input ->
        file.outputStream().buffered().use { output ->
          val buffer = ByteArray(64 * 1024)
          while (true) {
            if (Thread.currentThread().isInterrupted) throw InterruptedException()
            val count = input.read(buffer)
            if (count < 0) break
            total += count
            if (total > status.size) throw failure("INTEGRITY", "Unexpected APK size.")
            output.write(buffer, 0, count)
            val now = SystemClock.elapsedRealtime()
            if (now - lastUpdate >= 250) {
              val snapshot = status.copy(received = total)
              current = snapshot
              lastUpdate = now
              if (now - lastNotification >= 750) {
                runCatching { notifications.notify(NOTIFICATION, notification(snapshot)) }
                lastNotification = now
              }
            }
          }
        }
      }
    } finally {
      connection.disconnect()
    }
    if (total != status.size) throw failure("DOWNLOAD", "The download ended early.")
  }

  private fun verifyDigest(file: File, sha256: String) {
    val digest = MessageDigest.getInstance("SHA-256")
    file.inputStream().use { input ->
      val buffer = ByteArray(256 * 1024)
      while (true) {
        if (Thread.currentThread().isInterrupted) throw InterruptedException()
        val count = input.read(buffer)
        if (count < 0) break
        digest.update(buffer, 0, count)
      }
    }
    if (digest.hex() != sha256) throw failure("INTEGRITY", "The APK did not pass its SHA-256 check.")
  }

  companion object {
    private const val CHANNEL = "apk-downloads"
    private const val NOTIFICATION = 3101
    private const val RESULT_NOTIFICATION = 3102
    private var pending: DownloadRequest? = null
    @Volatile private var current: DownloadStatus? = null

    internal fun enqueue(context: Context, request: DownloadRequest) {
      downloadedApk(context, request.packageId, request.version, request.sha256)
      require(request.size in 1..(5L * 1024 * 1024 * 1024))
      if (!transferBusy.compareAndSet(false, true)) throw failure("BUSY", "Another APK operation is in progress.")
      try {
        if (InstallState.read(context) != null) throw failure("BUSY", "Finish the current installation first.")
        pending = request
        current = DownloadStatus(UUID.randomUUID().toString(), request.packageId, request.name, request.version,
          request.size, request.sha256)
        val intent = Intent(context, ApkDownloadService::class.java)
        if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent) else context.startService(intent)
      } catch (error: Exception) {
        pending = null
        current = null
        transferBusy.set(false)
        if (error is CodedException) throw error
        throw failure("DOWNLOAD_START", "Could not start the download. Open Payload and retry.")
      }
    }

    internal fun status() = current?.asMap()

    internal fun clearResult(context: Context, id: String) {
      if (current?.let { it.id == id && !it.active } == true) {
        current = null
        dismissResult(context)
      }
    }

    internal fun dismissResult(context: Context) {
      runCatching { context.getSystemService(NotificationManager::class.java).cancel(RESULT_NOTIFICATION) }
    }

    /** Removes a progress notification left behind by an earlier process or version. */
    internal fun dismissStaleProgress(context: Context) {
      if (current?.active == true) return
      runCatching { context.getSystemService(NotificationManager::class.java).cancel(NOTIFICATION) }
    }
  }
}
