package com.example.nfcid.nfc

import com.example.nfcid.nfc.passport.PassportExport
import java.io.File
import java.time.LocalDateTime
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter

/** One saved scan, described well enough to pick it out of a list without opening it. */
data class StoredScan(
  val file: File,
  val kind: Kind,
  /** When the document was read, taken from the file name. Null if the name is not one of ours. */
  val readAtMillis: Long?,
  /** Issuing state and expiry of a passport. Null for a licence, or a file that does not parse. */
  val detail: String?,
) {
  enum class Kind {
    Passport,
    Licence,
  }
}

/** The scans in app-private storage: passports in one folder, driving licences in another. */
class ScanShelf(private val passportDir: File, private val licenceDir: File) {

  /** Newest first. */
  fun list(): List<StoredScan> =
    (scans(passportDir, StoredScan.Kind.Passport) + scans(licenceDir, StoredScan.Kind.Licence)).sortedWith(
      compareByDescending<StoredScan> { it.readAtMillis ?: 0L }.thenBy { it.file.name }
    )

  private fun scans(dir: File, kind: StoredScan.Kind): List<StoredScan> =
    dir.listFiles { f -> f.isFile && f.name.endsWith(".json") }.orEmpty().map { file ->
      StoredScan(file, kind, readAt(file.name), if (kind == StoredScan.Kind.Passport) passportDetail(file) else null)
    }

  private fun passportDetail(file: File): String? =
    try {
      with(PassportExport.fromJson(file.readText()).dg1) { "$issuingState, expires $dateOfExpiry" }
    } catch (e: Exception) {
      null
    }

  companion object {
    private val NAME = Regex("""(?:passport|licence)-(\d{8}-\d{6})\.json""")
    private val FILE_TIME: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss")

    /** The read time in a name like `passport-20260102-030405.json` (UTC). */
    fun readAt(name: String): Long? {
      val stamp = NAME.matchEntire(name)?.groupValues?.get(1) ?: return null
      return try {
        LocalDateTime.parse(stamp, FILE_TIME).toInstant(ZoneOffset.UTC).toEpochMilli()
      } catch (e: Exception) {
        null
      }
    }
  }
}
