package com.example.nfcid.ui.passport

import android.nfc.Tag
import androidx.lifecycle.ViewModel
import com.example.nfcid.nfc.ScanShelf
import com.example.nfcid.nfc.StoredScan
import com.example.nfcid.nfc.licence.LicenceProbe
import com.example.nfcid.nfc.passport.KeyBinding
import com.example.nfcid.nfc.passport.MrzKey
import com.example.nfcid.nfc.passport.PassportExport
import com.example.nfcid.nfc.passport.PassportReadOutcome
import com.example.nfcid.nfc.passport.PassportReadResult
import com.example.nfcid.nfc.passport.PassportReader
import com.example.nfcid.nfc.passport.PassportStep
import com.example.nfcid.nfc.passport.PassportStore
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update

data class PassportUiState(
  val documentNumber: String = "",
  val dateOfBirth: String = "",
  val dateOfExpiry: String = "",
  /** Optional Souspli address for the chip to sign. */
  val bindAddress: String = "",
  val bindAddressError: String? = null,
  /** Validation errors for the current input (the screen shows them only for non-empty fields). */
  val errors: Map<MrzKey.Field, String> = emptyMap(),
  val keyReady: Boolean = false,
  /** Non-null while a read is in progress. */
  val step: PassportStep? = null,
  val result: PassportReadResult? = null,
  /** File name of the export saved for [result]. */
  val savedFile: String? = null,
  /** Whether the read behind [result] asked the chip to sign a Souspli address. */
  val resultBindRequested: Boolean = false,
  val failure: String? = null,
  /** Every saved scan, newest first. */
  val stored: List<StoredScan> = emptyList(),
  /** The machine-readable line of a driving licence. When filled in, a tap runs the licence probe. */
  val licenceLine: String = "",
  val licenceLineError: String? = null,
  /** Non-null while the licence probe runs. */
  val licenceStep: String? = null,
  /** What the last probe found: no personal data. */
  val licenceSummary: List<String> = emptyList(),
  val licenceSavedFile: String? = null,
)

/**
 * Holds the MRZ key in memory only (never persisted) and runs passport reads.
 *
 * [onTag] is called on the NFC binder thread and blocks for the duration of the read.
 */
class PassportViewModel(
  private val store: PassportStore,
  private val licenceStore: LicenceProbe.Store,
  private val shelf: ScanShelf,
) : ViewModel() {

  private val _uiState = MutableStateFlow(PassportUiState(stored = shelf.list()))
  val uiState: StateFlow<PassportUiState> = _uiState.asStateFlow()

  @Volatile private var key: MrzKey? = null
  @Volatile private var bindAddress: ByteArray? = null
  /** Held in memory only, like the passport key. */
  @Volatile private var licenceLine: String? = null
  private val reading = AtomicBoolean(false)

  fun onDocumentNumberChange(value: String) = updateInput { it.copy(documentNumber = value) }

  fun onDateOfBirthChange(value: String) = updateInput { it.copy(dateOfBirth = value.filter(Char::isDigit).take(6)) }

  fun onDateOfExpiryChange(value: String) = updateInput { it.copy(dateOfExpiry = value.filter(Char::isDigit).take(6)) }

  fun onBindAddressChange(value: String) {
    val text = value.trim()
    val parsed = KeyBinding.parseAddress(text)
    bindAddress = parsed
    _uiState.update {
      it.copy(
        bindAddress = text,
        bindAddressError = if (text.isEmpty() || parsed != null) null else "0x followed by 40 hex characters",
      )
    }
  }

  fun onLicenceLineChange(value: String) {
    val text = value.uppercase().filterNot { it.isWhitespace() }.take(LicenceProbe.LINE_LENGTH)
    val cleaned = LicenceProbe.cleanLine(text)
    // A line whose check digit does not fit is mistyped, and a wrong line costs a slow, failed
    // unlock that makes the chip slower still. So it is not sent.
    val fits = cleaned != null && LicenceProbe.checkDigitMatches(cleaned)
    licenceLine = cleaned.takeIf { fits }
    _uiState.update {
      it.copy(
        licenceLine = text,
        licenceLineError =
          when {
            text.isEmpty() -> null
            cleaned == null -> "${LicenceProbe.LINE_LENGTH} letters, digits or <"
            !fits -> "The last digit does not fit the rest: a character is mistyped (O and 0, I and 1, S and 5, B and 8)"
            else -> null
          },
      )
    }
  }

  private fun probeLicence(tag: Tag, line: String) {
    if (_uiState.value.bindAddressError != null) {
      _uiState.update { it.copy(failure = "Fix the Souspli address, or clear it.") }
      return
    }
    if (!reading.compareAndSet(false, true)) return
    try {
      _uiState.update { it.copy(licenceStep = "Connecting", failure = null, licenceSummary = emptyList(), licenceSavedFile = null) }
      val report = LicenceProbe { step -> _uiState.update { it.copy(licenceStep = step) } }.run(tag, line, bindAddress)
      val file = licenceStore.save(report)
      _uiState.update { it.copy(licenceSummary = report.summary, licenceSavedFile = file.name, stored = shelf.list()) }
    } finally {
      reading.set(false)
      _uiState.update { it.copy(licenceStep = null) }
    }
  }

  private fun updateInput(change: (PassportUiState) -> PassportUiState) {
    _uiState.update { old ->
      val new = change(old)
      when (val parsed = MrzKey.parse(new.documentNumber, new.dateOfBirth, new.dateOfExpiry)) {
        is MrzKey.Result.Valid -> {
          key = parsed.key
          new.copy(errors = emptyMap(), keyReady = true)
        }
        is MrzKey.Result.Invalid -> {
          key = null
          new.copy(errors = parsed.errors, keyReady = false)
        }
      }
    }
  }

  fun onTag(tag: Tag) {
    if (_uiState.value.licenceLine.isNotEmpty()) {
      val line = licenceLine
      if (line == null) _uiState.update { it.copy(failure = "Fix the driving licence line, or clear it to read a passport.") }
      else probeLicence(tag, line)
      return
    }
    val key = key
    if (key == null) {
      _uiState.update { it.copy(failure = "Enter the document number and dates first.") }
      return
    }
    if (_uiState.value.bindAddressError != null) {
      _uiState.update { it.copy(failure = "Fix the Souspli address, or clear it.") }
      return
    }
    val bindAddress = bindAddress
    if (!reading.compareAndSet(false, true)) return
    try {
      _uiState.update { it.copy(step = PassportStep.Connecting, failure = null, result = null, savedFile = null) }
      val reader = PassportReader { step -> _uiState.update { it.copy(step = step) } }
      when (val outcome = reader.read(tag, key, bindAddress)) {
        is PassportReadOutcome.Success -> {
          val file = store.save(PassportExport.from(outcome.result), outcome.result.readAtMillis)
          _uiState.update {
            it.copy(
              result = outcome.result,
              savedFile = file.name,
              resultBindRequested = bindAddress != null,
              stored = shelf.list(),
            )
          }
        }
        is PassportReadOutcome.Failure -> _uiState.update { it.copy(failure = outcome.message) }
      }
    } finally {
      reading.set(false)
      _uiState.update { it.copy(step = null) }
    }
  }

  /** Removes stored exports and clears the on-screen result. */
  fun deleteStoredData() {
    store.deleteAll()
    licenceStore.deleteAll()
    _uiState.update { it.copy(result = null, savedFile = null, stored = shelf.list(), licenceSummary = emptyList(), licenceSavedFile = null) }
  }
}
