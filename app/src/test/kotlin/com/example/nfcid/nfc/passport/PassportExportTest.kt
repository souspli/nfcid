package com.example.nfcid.nfc.passport

import com.example.nfcid.nfc.ScanShelf
import com.example.nfcid.nfc.StoredScan
import java.io.File
import java.nio.file.Files
import java.util.Base64
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PassportExportTest {

  private fun sampleResult(): PassportReadResult {
    val signed = TestPassport.sign(TestPassport.ecKeyPair(), "SHA256withECDSA")
    return PassportReadResult(
      readAtMillis = 1_700_000_000_000,
      accessProtocol = "PACE",
      paceOid = "0.4.0.127.0.7.2.2.4.2.2",
      files = mapOf("EF.SOD" to signed.sod, "DG1" to TestPassport.dg1),
      dg1 = Dg1Fields.parse(TestPassport.dg1),
      passiveAuth = PassiveAuth.verify(signed.sod, signed.dataGroups),
      chipAuth = ChipAuthResult("none", ChipAuthResult.Status.NotSupported),
      durationMillis = 1234,
    )
  }

  @Test
  fun roundTripsThroughJson() {
    val export = PassportExport.from(sampleResult())
    assertEquals(export, PassportExport.fromJson(export.toJson()))
  }

  @Test
  fun rawFilesAreByteExact() {
    val result = sampleResult()
    val export = PassportExport.fromJson(PassportExport.from(result).toJson())
    for ((name, bytes) in result.files) {
      assertTrue(name, Base64.getDecoder().decode(export.files.getValue(name)).contentEquals(bytes))
    }
    assertEquals("2023-11-14T22:13:20Z", export.readAt)
    assertTrue(export.passiveAuth.signatureValid)
    assertEquals(mapOf("1" to true, "2" to true), export.passiveAuth.dataGroupHashMatches)
    assertEquals("UTO", export.dg1.nationality)
  }

  @Test
  fun storeSavesListsAndDeletes() {
    val dir = Files.createTempDirectory("passport-store").toFile()
    val store = PassportStore(dir)
    val export = PassportExport.from(sampleResult())
    val file = store.save(export, 1_700_000_000_000)
    assertEquals("passport-20231114-221320.json", file.name)
    assertEquals(listOf(file), store.list())
    assertEquals(export, PassportExport.fromJson(file.readText()))
    assertEquals(1, store.deleteAll())
    assertTrue(store.list().isEmpty())
    dir.delete()
  }

  @Test
  fun shelfListsBothKindsNewestFirstAndDescribesThem() {
    val root = Files.createTempDirectory("scan-shelf").toFile()
    val passports = File(root, "passport")
    val licences = File(root, "licence").apply { mkdirs() }
    val older = PassportStore(passports).save(PassportExport.from(sampleResult()), 1_700_000_000_000)
    val licence = File(licences, "licence-20231115-000000.json").apply { writeText("{}") }
    // Not ours, and not a scan: listed last without a time, or left out.
    val odd = File(passports, "copy.json").apply { writeText("not json") }
    File(passports, "notes.txt").writeText("x")

    val scans = ScanShelf(passports, licences).list()
    assertEquals(listOf(licence, older, odd), scans.map { it.file })
    assertEquals(listOf(StoredScan.Kind.Licence, StoredScan.Kind.Passport, StoredScan.Kind.Passport), scans.map { it.kind })
    assertEquals(1_700_000_000_000, scans[1].readAtMillis)
    val dg1 = PassportExport.from(sampleResult()).dg1
    assertEquals("${dg1.issuingState}, expires ${dg1.dateOfExpiry}", scans[1].detail)
    assertEquals(null, scans[0].detail)
    assertEquals(null, scans[2].readAtMillis)
    assertEquals(null, scans[2].detail)
    assertTrue(ScanShelf(File(root, "none"), File(root, "nothing")).list().isEmpty())
    root.deleteRecursively()
  }
}
