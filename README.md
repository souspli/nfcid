# NFC ID

Android app (minSdk 36) for experimenting with the NFC reader.

- **Scanner tab:** shows each tag's UID, technologies, tech-specific properties and NDEF records. ISO-DEP cards are also probed with read-only SELECTs: payment directory, e-passport, HID Seos, NDEF, PIV, OpenPGP, FIDO, Calypso, plus DESFire GetVersion.
- **Passport tab:** unlocks an ICAO eMRTD with PACE (falling back to BAC) from the typed MRZ key and reads EF.COM, EF.SOD, DG1, and DG14/DG15 if present. It checks the chip is genuine (Chip or Active Authentication) and runs passive authentication: data-group hashes plus the SOD signature against the embedded Document Signer certificate. CSCA chain validation is not done in the app.

## Build

```
./gradlew testDebugUnitTest installDebug
```

Needs JDK 21 and an Android SDK with `platforms/android-37.0`.

## Passport exports

Each successful passport read is saved as JSON in app-private storage (`files/passport/`), never in shared storage or logs. Cloud backup is disabled. A driving licence read is saved the same way in `files/licence/`.

**Sharing a scan.** The Passport tab lists the saved scans, newest first, each with what it is and when it was read. *Share* opens the phone's share sheet with that one file, after a dialog that says what the file holds. Sending it to yourself in a messaging app (Signal's *Note to Self*, for instance) and saving it from the desktop client is the easy way to get it onto a computer. The app the user picks gets read access to that file only; nothing is copied to shared storage.

To copy exports to a PC over adb instead (debug builds only):

```
mkdir -p ~/nfcid-private && chmod 700 ~/nfcid-private
adb shell run-as com.example.nfcid ls files/passport
adb exec-out run-as com.example.nfcid cat files/passport/<file>.json > ~/nfcid-private/<file>.json
```

The JSON contains full passport data (DG1 includes the name and document number). Keep it out of this repository.

## Binding a read to a Souspli key

The Passport tab has an optional **Souspli address** field. With it filled in, and on a chip that supports Active Authentication, the chip signs a challenge derived from that address instead of a random one:

```
challenge = SHA-256("souspli-passport-bind-v1:" ‖ 20 address bytes)[0..8]
```

The export records the address as `chipAuth.aaBoundAddressHex`. Souspli's Passport letter type reads the export, and Souspli's header then reports that the chip signed that key. Active Authentication signs exactly 8 bytes, so the binding is 64 bits of a hash. A chip with only Chip Authentication cannot sign an address; the result card says so.

## Driving licences

The Passport tab also reads an ISO/IEC 18013 driving licence (tested with a Dutch one). Type the single 30-character line printed on the back of the card in the **Driving licence** field; while it is filled in, a tap reads a licence instead of a passport. With a Souspli address in the field above, the chip signs that address, by the same challenge as a passport.

- The chip is unlocked with Basic Access Protection, keyed from characters 2 to 29 of the line. A line whose check digit does not fit is refused before it reaches the chip.
- Read: EF.COM, EF.SOD, DG1 (the data printed on the card), DG13 and DG14 (the chip's keys). Not read: the photo and signature, DG11 (on a Dutch licence, a national personal number) and DG12 (a copy of the printed line).
- Saved as `files/licence/licence-<time>.json` in app-private storage; copy it to a PC as above. It holds the name, birth date and licence number: keep it out of this repository.
- The app checks that DG1 matches EF.SOD and that the chip's signature fits its key. It does not check EF.SOD's signer against the issuer's certificate; Souspli's Driving licence letter type does, with the certificates in [`trust-licence/`](trust-licence/netherlands/README.md).

There are no zero-knowledge proofs from a licence: its data is not in the form zkPassport's circuits read, and it states no nationality.

For zero-knowledge proofs bound to a Souspli address, see [`zk/`](zk/README.md).

## Third-party licenses

- [JMRTD](https://jmrtd.org) (eMRTD protocols and parsing): **LGPL-3.0-or-later**
- SCUBA (smart-card abstraction): LGPL-3.0-or-later
- [Bouncy Castle](https://www.bouncycastle.org): MIT-style license
