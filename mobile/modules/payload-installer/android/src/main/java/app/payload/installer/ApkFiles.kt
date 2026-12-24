package app.payload.installer

import android.content.Context
import android.content.pm.PackageInfo
import android.os.Build
import expo.modules.kotlin.exception.CodedException
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicBoolean

internal val transferBusy = AtomicBoolean(false)
private val packagePattern = Regex("[A-Za-z][\\w]*(\\.[A-Za-z][\\w]*)+")
private val digestPattern = Regex("[a-f0-9]{64}")

internal fun downloadedApk(context: Context, id: String, version: Long, sha256: String): File {
  require(packagePattern.matches(id) && version > 0 && digestPattern.matches(sha256))
  return File(File(context.noBackupFilesDir, "payload-downloads/$id"), "$version-$sha256.apk")
}

@Suppress("DEPRECATION")
internal fun versionCode(info: PackageInfo): Long =
  if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else info.versionCode.toLong() and 0xffffffffL

internal fun MessageDigest.hex() = digest().joinToString("") { "%02x".format(it) }

internal fun failure(code: String, message: String) = CodedException("ERR_PAYLOAD_$code", message, null)
