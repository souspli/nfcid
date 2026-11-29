package com.example.nfcid.nfc.licence

import android.nfc.Tag
import android.nfc.TagLostException
import android.nfc.tech.IsoDep
import android.os.SystemClock
import android.util.Base64
import android.util.Log
import com.example.nfcid.nfc.passport.KeyBinding
import java.io.ByteArrayInputStream
import java.io.File
import java.security.KeyFactory
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.Signature
import java.security.interfaces.ECPublicKey
import java.security.interfaces.RSAPublicKey
import java.security.spec.X509EncodedKeySpec
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import net.sf.scuba.smartcards.CardServiceException
import net.sf.scuba.smartcards.CommandAPDU
import net.sf.scuba.smartcards.IsoDepCardService
import org.bouncycastle.jce.provider.BouncyCastleProvider
import org.jmrtd.PACEKeySpec
import org.jmrtd.PassportService
import org.jmrtd.Util
import org.jmrtd.lds.CardAccessFile
import org.jmrtd.lds.PACEInfo
import org.jmrtd.lds.SODFile
import org.jmrtd.protocol.AAAPDUSender
import org.jmrtd.protocol.BACAPDUSender
import org.jmrtd.protocol.BACProtocol
import org.jmrtd.protocol.ReadBinaryAPDUSender
import org.jmrtd.protocol.SecureMessagingWrapper
import org.json.JSONArray
import org.json.JSONObject

/**
 * Reads an ISO/IEC 18013 driving licence chip: unlocks it from the printed line, reads the data
 * and the chip's keys, and asks the chip to sign a challenge (a Souspli address, if one is given).
 * It began as a probe, and still records how each step went.
 *
 * It checks that DG1 matches EF.SOD and that the chip's signature fits the chip's key. It does
 * not check EF.SOD's signer against the issuer's certificate: the reader of the export does that
 * (trust-licence/ holds the certificates).
 *
 * The printed line is never stored or logged. The portrait, signature and biometric groups, the
 * personal number and the copy of the line on the chip are not read.
 */
class LicenceProbe(private val onStep: (String) -> Unit) {

  /** [summary] holds no personal data and may be shown and logged; [json] holds DG1 and stays private. */
  class Report(val readAtMillis: Long, val summary: List<String>, val json: JSONObject)

  /** [line]: the machine-readable line printed on the card, upper-case, no spaces. */
  fun run(tag: Tag, line: String, bindAddress: ByteArray? = null): Report {
    val now = System.currentTimeMillis()
    val summary = mutableListOf<String>()
    val json = JSONObject().put("schema", "nfcid-licence/1").put("readAt", DateTimeFormatter.ISO_INSTANT.format(Instant.ofEpochMilli(now)))
    fun note(text: String) {
      summary += text
      Log.i(TAG, "Licence probe: $text")
    }
    val isoDep = IsoDep.get(tag)
    if (isoDep == null) {
      note("Not an ISO-DEP chip")
      return Report(now, summary, json.put("summary", JSONArray(summary)))
    }
    val card = IsoDepCardService(isoDep)
    try {
      onStep("Connecting")
      isoDep.timeout = TIMEOUT_MS
      card.open()
      json.put("historicalBytes", isoDep.historicalBytes?.hex()).put("hiLayerResponse", isoDep.hiLayerResponse?.hex())
      val reader = ReadBinaryAPDUSender(card)

      // 1. EF.CardAccess in the master file says whether the chip offers PACE.
      onStep("Reading EF.CardAccess")
      var paceInfos = emptyList<PACEInfo>()
      attempt("EF.CardAccess", json) {
        runCatching { reader.sendSelectMF() }
        val bytes = readFile(reader, null, PassportService.EF_CARD_ACCESS.toInt())
        json.put("cardAccess", bytes.b64())
        paceInfos = CardAccessFile(ByteArrayInputStream(bytes)).securityInfos.filterIsInstance<PACEInfo>()
        json.put("paceInfos", JSONArray(paceInfos.map { "${it.objectIdentifier} parameters ${it.parameterId}" }))
        note("EF.CardAccess: ${bytes.size} B, PACE options: ${paceInfos.size}")
      } ?: note("EF.CardAccess: not readable (${json.optString("EF.CardAccess.error")})")

      // 2. Unlock: Basic Access Protection first (the line's second character says the card uses it), then PACE.
      onStep("Unlocking")
      val candidates = keyCandidates(line)
      json.put("lineCheckDigitMatches", checkDigitMatches(line)).put("lineConfiguration", line.substring(0, 2))
      var wrapper: SecureMessagingWrapper? = null
      var unlockedBy: String? = null
      val tried = JSONArray()
      onStep("Selecting the licence application")
      var selected = select(card, reader, null, json)
      note(if (selected != null) "Licence application: selected ($selected)" else "Licence application: not selected (${json.optJSONArray("selectAttempts")})")
      if (wrapper == null && selected != null) {
        // Is anything readable with no key at all?
        val open = runCatching { readFile(reader, null, EF_COM) }.getOrNull()
        if (open != null) {
          unlockedBy = "no access protection"
        } else {
          for ((name, input) in candidates.take(CUTS)) {
            val label = "BAP with $name"
            try {
              select(card, reader, null, JSONObject())
              onStep("Unlocking with Basic Access Protection")
              val seed = sha1(input).copyOf(16)
              val result = BACProtocol(BACAPDUSender(card), PassportService.NORMAL_MAX_TRANSCEIVE_LENGTH, true)
                .doBAC(Util.deriveKey(seed, Util.ENC_MODE), Util.deriveKey(seed, Util.MAC_MODE))
              wrapper = result.wrapper
              unlockedBy = label
              tried.put("$label: ok")
              break
            } catch (e: Exception) {
              if (isTagLost(e)) throw e
              tried.put("$label: ${describe(e)}")
            }
          }
        }
      }
      // PACE, only if the application did not open with Basic Access Protection: a wrong PACE
      // password makes the chip answer slowly from then on.
      if (unlockedBy == null && paceInfos.isNotEmpty()) {
        val service = PassportService(card, PassportService.NORMAL_MAX_TRANSCEIVE_LENGTH, PassportService.DEFAULT_MAX_BLOCKSIZE, false, false)
        service.open()
        // How the password is made from the printed line is the open question, so each cut of the
        // line is tried in each form. A wrong password costs a second or two and blocks nothing.
        pace@ for (info in paceInfos) {
          for (form in 0 until FORMS) {
            for ((name, input) in candidates.take(CUTS)) {
              val (formName, password) = passwordForms(input)[form]
              val label = "PACE ${info.objectIdentifier} with $formName $name"
              onStep("Unlocking: attempt ${tried.length() + 1} of ${FORMS * CUTS}. Keep holding, it can take 20 seconds.")
              val began = SystemClock.elapsedRealtime()
              try {
                service.doPACE(PACEKeySpec(password, MRZ_KEY_REFERENCE), info.objectIdentifier, PACEInfo.toParameterSpec(info.parameterId), info.parameterId)
                wrapper = service.wrapper
                unlockedBy = label
                tried.put("$label: ok (${SystemClock.elapsedRealtime() - began} ms)")
                break@pace
              } catch (e: Exception) {
                tried.put("$label: ${describe(e)} (${SystemClock.elapsedRealtime() - began} ms)")
                if (isTagLost(e)) {
                  json.put("unlockAttempts", tried)
                  throw e
                }
              }
            }
          }
        }
      }

      if (wrapper != null && selected == null) {
        selected = select(card, reader, wrapper, json)
        note(if (selected != null) "Licence application after PACE: selected ($selected)" else "Licence application after PACE: not selected")
      }
      json.put("unlockAttempts", tried).put("unlockedBy", unlockedBy ?: JSONObject.NULL)
      note("Unlock: ${unlockedBy ?: "failed (${tried.length()} attempts)"}")
      if (unlockedBy == null) return Report(now, summary, json.put("summary", JSONArray(summary)))

      // 3. The text files. Others are listed by EF.COM and EF.SOD and deliberately not read.
      val files = JSONObject()
      val read = linkedMapOf<String, ByteArray>()
      for ((name, fid) in FILES) {
        onStep("Reading $name")
        try {
          val bytes = readFile(reader, wrapper, fid)
          read[name] = bytes
          files.put(name, bytes.b64())
          note("$name: ${bytes.size} B, tag ${"%02X".format(bytes[0].toInt() and 0xFF)}")
        } catch (e: Exception) {
          if (isTagLost(e)) throw e
          files.put("$name.error", describe(e))
          note("$name: ${describe(e)}")
        }
      }
      json.put("files", files)

      // 4. What signs the data.
      read["EF.SOD"]?.let { sod ->
        attempt("sod", json) {
          val file = SODFile(ByteArrayInputStream(sod))
          val cert = file.docSigningCertificate
          val groups = file.dataGroupHashes
          val dg1Matches = read["DG1"]?.let { MessageDigest.getInstance(file.digestAlgorithm).digest(it).contentEquals(groups[1]) }
          val info = JSONObject()
            .put("digestAlgorithm", file.digestAlgorithm)
            .put("signatureAlgorithm", file.digestEncryptionAlgorithm)
            .put("dataGroups", JSONArray(groups.keys.sorted()))
            .put("dg1HashMatches", dg1Matches ?: JSONObject.NULL)
            .put("signerSubject", cert?.subjectX500Principal?.name)
            .put("signerIssuer", cert?.issuerX500Principal?.name)
            .put("signerKey", cert?.publicKey?.let(::describeKey))
            .put("signerSignatureAlgorithm", cert?.sigAlgName)
          json.put("sod", info)
          note("EF.SOD: groups ${groups.keys.sorted()}, ${file.digestAlgorithm}, signed with ${file.digestEncryptionAlgorithm}")
          note("Signer: ${cert?.subjectX500Principal?.name} (${cert?.publicKey?.let(::describeKey)}), issued by ${cert?.issuerX500Principal?.name}")
          note("DG1 hash matches EF.SOD: $dg1Matches")
        } ?: note("EF.SOD: could not be parsed (${json.optString("sod.error")})")
      }

      // 5. Active Authentication, if the chip has a key for it (DG13 on a licence).
      read["DG13"]?.let { dg13 ->
        onStep("Asking the chip to sign")
        attempt("chipAuth", json) {
          val spki = innerValue(dg13)
          val key = runCatching { KeyFactory.getInstance("EC", BouncyCastleProvider()).generatePublic(X509EncodedKeySpec(spki)) }
            .recoverCatching { KeyFactory.getInstance("RSA").generatePublic(X509EncodedKeySpec(spki)) }
            .getOrNull()
          val challenge = bindAddress?.let(KeyBinding::challengeFor) ?: ByteArray(8).also { SecureRandom().nextBytes(it) }
          val response = AAAPDUSender(card).sendInternalAuthenticate(wrapper, PassportService.NORMAL_MAX_TRANSCEIVE_LENGTH, challenge)
          // The chip answers with plain ECDSA (r || s); which hash it uses is stated in DG14, so each is tried.
          val scheme = (key as? ECPublicKey)?.let { ec ->
            listOf("SHA256", "SHA384", "SHA512", "SHA224", "SHA1").firstOrNull { hash ->
              runCatching {
                Signature.getInstance("${hash}withPLAIN-ECDSA", BouncyCastleProvider()).run {
                  initVerify(ec)
                  update(challenge)
                  verify(response)
                }
              }.getOrDefault(false)
            }
          }
          val status = when {
            key !is ECPublicKey -> "Unverified"
            scheme != null -> "Passed"
            else -> "Failed"
          }
          // The same shape as a passport export's chipAuth, so one reader of it serves both.
          json.put(
            "chipAuth",
            JSONObject()
              .put("method", "Active Authentication")
              .put("status", status)
              .put("detail", if (scheme != null) "ECDSA ${scheme}withPLAIN-ECDSA" else "chip key ${key?.let(::describeKey) ?: "unreadable"}")
              .put("aaChallengeHex", challenge.hex())
              .put("aaResponseHex", response.hex())
              .put("aaBoundAddressHex", bindAddress?.hex() ?: JSONObject.NULL),
          )
          note("Chip signature: $status (${key?.let(::describeKey) ?: "unreadable key"}, ${response.size} B)" + if (bindAddress != null) ", over the Souspli address" else ", over a random challenge")
        } ?: note("Active Authentication: failed (${json.optString("chipAuth.error")})")
      } ?: note("Active Authentication: no DG13 read")
    } catch (e: Exception) {
      note(if (isTagLost(e)) "Lost the card, or it took over a minute to answer. Hold it still and try again." else "Stopped: ${describe(e)}")
    } finally {
      runCatching { card.close() }
    }
    return Report(now, summary, json.put("summary", JSONArray(summary)))
  }

  /**
   * Selects the licence application, trying the forms of SELECT chips differ on. Returns the form
   * that worked, or null. Every attempt's status word is recorded.
   */
  private fun select(card: IsoDepCardService, reader: ReadBinaryAPDUSender, wrapper: SecureMessagingWrapper?, json: JSONObject): String? {
    val attempts = JSONArray()
    json.put("selectAttempts", attempts)
    for ((application, aid) in AIDS) {
      try {
        reader.sendSelectApplet(wrapper, aid)
        attempts.put("$application, no response data: ok")
        json.put("selectedApplication", application)
        return "$application, no response data"
      } catch (e: Exception) {
        if (isTagLost(e)) throw e
        attempts.put("$application, no response data: ${describe(e).substringBefore(" [")}")
      }
      for ((name, p2) in listOf("with file control information" to 0x00, "with file control parameters" to 0x04)) {
        try {
          val plain = CommandAPDU(0x00, 0xA4, 0x04, p2, aid, 256)
          val response = card.transmit(wrapper?.wrap(plain) ?: plain).let { wrapper?.unwrap(it) ?: it }
          attempts.put("$application, $name: SW %04X, %d B".format(response.sw and 0xFFFF, response.data.size))
          if (response.sw == 0x9000) {
            json.put("selectResponse", response.data.hex()).put("selectedApplication", application)
            return "$application, $name"
          }
        } catch (e: Exception) {
          if (isTagLost(e)) throw e
          attempts.put("$application, $name: ${describe(e).substringBefore(" [")}")
        }
      }
    }
    return null
  }

  /** Runs [block]; on failure records `<name>.error` and returns null. A lost tag is rethrown. */
  private fun <T> attempt(name: String, json: JSONObject, block: () -> T): T? =
    try {
      block()
    } catch (e: Exception) {
      if (isTagLost(e)) throw e
      json.put("$name.error", describe(e))
      null
    }

  /** Selects a file by identifier and reads the one TLV object it holds. */
  private fun readFile(reader: ReadBinaryAPDUSender, wrapper: SecureMessagingWrapper?, fid: Int): ByteArray {
    reader.sendSelectFile(wrapper, fid.toShort())
    val head = reader.sendReadBinary(wrapper, NO_SFI, 0, 8, false, false)
    val total = tlvLength(head)
    require(total in 2..MAX_FILE) { "file length $total" }
    val out = head.copyOf(minOf(head.size, total)).toMutableList()
    while (out.size < total) {
      val chunk = reader.sendReadBinary(wrapper, NO_SFI, out.size, minOf(CHUNK, total - out.size), false, false)
      require(chunk.isNotEmpty()) { "empty read at ${out.size}" }
      out += chunk.toList()
    }
    return out.toByteArray()
  }

  class Store(private val dir: File) {
    fun save(report: Report): File {
      dir.mkdirs()
      val file = File(dir, "licence-" + FILE_TIME.format(Instant.ofEpochMilli(report.readAtMillis)) + ".json")
      file.writeText(report.json.toString(2))
      return file
    }

    fun deleteAll(): Int = dir.listFiles { f -> f.name.endsWith(".json") }?.count { it.delete() } ?: 0
  }

  companion object {
    private const val TAG = "NfcId"
    /**
     * Long, because a chip answers slowly on purpose after wrong passwords, and Android reports a
     * reply that outlasts the timeout as the card having moved away.
     */
    private const val TIMEOUT_MS = 60_000
    /**
     * PACE password forms to try. None for now: SHA-1 of characters 2 to 29 was refused by a real
     * Dutch licence, every wrong guess makes the chip slower, and the right form is not known.
     */
    private const val FORMS = 0
    private const val CUTS = 1
    private const val NO_SFI = -1
    private const val CHUNK = 0xDF
    private const val MAX_FILE = 32 * 1024
    private const val MRZ_KEY_REFERENCE: Byte = 1
    private const val EF_COM = 0x001E
    private val FILE_TIME: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss").withZone(ZoneOffset.UTC)

    /**
     * The driving licence applications: the European Union's (RID A000000456, then "EDL-01") and
     * the ISO/IEC 18013 one.
     */
    private val AIDS =
      listOf(
        "EU driving licence application" to byteArrayOf(0xA0.toByte(), 0x00, 0x00, 0x04, 0x56, 0x45, 0x44, 0x4C, 0x2D, 0x30, 0x31),
        "ISO driving licence application" to byteArrayOf(0xA0.toByte(), 0x00, 0x00, 0x02, 0x48, 0x02, 0x00),
      )

    /**
     * What a verifier needs: DG1 (the data printed on the card), DG13 and DG14 (the chip's keys).
     * Left on the chip: DG11, which on a Dutch licence holds a national personal number, DG12,
     * which holds the printed line, and the photo and signature groups.
     */
    private val FILES = listOf("EF.COM" to EF_COM, "EF.SOD" to 0x001D, "DG1" to 0x0001, "DG13" to 0x000D, "DG14" to 0x000E)

    const val LINE_LENGTH = 30

    /** The line as typed, cleaned; null if it cannot be a licence line. */
    fun cleanLine(input: String): String? =
      input.filterNot { it.isWhitespace() }.uppercase().takeIf { it.length == LINE_LENGTH && it.all { c -> c in 'A'..'Z' || c in '0'..'9' || c == '<' } }

    /**
     * Whether the last character is the check digit of the 29 before it, by the rule of
     * ISO/IEC 18013-3:2009 Amd.1, 8.3.2.5.4 (weights 7, 3, 1; letters count from 10; the filler counts 0). A mismatch usually means a
     * mistyped character, such as O for 0.
     */
    fun checkDigitMatches(line: String): Boolean {
      val weights = intArrayOf(7, 3, 1)
      val sum = line.dropLast(1).withIndex().sumOf { (i, c) ->
        weights[i % 3] * when (c) {
          in '0'..'9' -> c - '0'
          in 'A'..'Z' -> c - 'A' + 10
          else -> 0
        }
      }
      return line.last() == '0' + sum % 10
    }

    /** Ways the access key might be cut from the printed line, most likely first. Names only are ever recorded. */
    fun keyCandidates(line: String): List<Pair<String, ByteArray>> =
      listOf(
        "characters 2 to 29" to line.substring(1, line.length - 1),
        "the whole line" to line,
        "characters 2 to 30" to line.substring(1),
        "characters 1 to 29" to line.dropLast(1),
      ).map { (name, text) -> name to text.toByteArray(Charsets.US_ASCII) }

    /** Forms the PACE password might take: the hash a passport uses, the 16-byte document key, or the text itself. */
    fun passwordForms(input: ByteArray): List<Pair<String, ByteArray>> =
      listOf("SHA-1 of" to sha1(input), "the first 16 bytes of SHA-1 of" to sha1(input).copyOf(16), "the text of" to input)

    /** Total length of the TLV object that starts [head]: tag, length field and value. */
    fun tlvLength(head: ByteArray): Int {
      require(head.size >= 2) { "short file header" }
      var i = if ((head[0].toInt() and 0x1F) == 0x1F) 2 else 1
      val first = head[i++].toInt() and 0xFF
      if (first < 0x80) return i + first
      val n = first and 0x7F
      require(n in 1..3 && head.size >= i + n) { "length field" }
      var len = 0
      repeat(n) { len = (len shl 8) or (head[i++].toInt() and 0xFF) }
      return i + len
    }

    /** The value of the outermost TLV object. */
    fun innerValue(file: ByteArray): ByteArray = file.copyOfRange(tlvLength(file) - valueLength(file), tlvLength(file))

    private fun valueLength(head: ByteArray): Int {
      var i = if ((head[0].toInt() and 0x1F) == 0x1F) 2 else 1
      val first = head[i++].toInt() and 0xFF
      if (first < 0x80) return first
      var len = 0
      repeat(first and 0x7F) { len = (len shl 8) or (head[i++].toInt() and 0xFF) }
      return len
    }

    private fun describeKey(key: java.security.PublicKey): String =
      when (key) {
        is RSAPublicKey -> "RSA ${key.modulus.bitLength()}"
        is ECPublicKey -> "EC ${key.params.curve.field.fieldSize}"
        else -> key.algorithm
      }

    private fun sha1(input: ByteArray): ByteArray = MessageDigest.getInstance("SHA-1").digest(input)

    private fun describe(e: Throwable): String {
      // JMRTD's messages name the protocol step that failed and hold no card data.
      val step = (e as? CardServiceException)?.message?.take(120)?.let { " [$it]" }.orEmpty()
      val sw = (e as? CardServiceException)?.sw?.takeIf { it != CardServiceException.SW_NONE && it > 0 }?.let { " SW %04X".format(it and 0xFFFF) }.orEmpty()
      return e.javaClass.simpleName + sw + step
    }

    private fun isTagLost(e: Throwable): Boolean = generateSequence(e) { it.cause }.any { it is TagLostException }

    private fun ByteArray.hex(): String = joinToString("") { "%02X".format(it) }

    private fun ByteArray.b64(): String = Base64.encodeToString(this, Base64.NO_WRAP)
  }
}
