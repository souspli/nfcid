# Netherlands CSCA certificates

Country Signing CA certificates for Dutch ePassports and identity cards (`CN=CSCA NL, C=NL`). These are public trust anchors for verifying Document Signer certificates (DSCs).

All five keys are **RSA-4096**, and every certificate is signed with **RSA PKCS#1 v1.5** (SHA-256).

| File | Kind | Key (SKI) | Signed by | Certificate validity |
|---|---|---|---|---|
| `csca-nl-2014.pem` | Self-signed CSCA (serial number 4) | `47:BB:B8:1B…` | itself | 2014-02-21 → 2027-03-02 |
| `csca-nl-2017.pem` | Self-signed CSCA (serial number 5) | `18:00:C0:EB…` | itself | 2017-02-21 → 2030-03-02 |
| `csca-nl-2018.pem` | Self-signed CSCA | `38:E3:CB:31…` | itself | 2018-06-21 → 2031-06-30 |
| `csca-nl-2021.pem` | Self-signed CSCA (serial number 6) | `54:DF:E2:96…` | itself | 2021-06-21 → 2034-06-30 |
| `csca-nl-2024.pem` | Self-signed CSCA (serial number 7) | `F2:42:3B:A9…` | itself | 2024-06-21 → 2037-06-30 |
| `link-2014-to-2017.pem` | Link certificate | `18:00:C0:EB…` (2017 key) | 2014 key | 2017-01-26 → 2027-03-02 |
| `link-2017-to-2018.pem` | Link certificate | `38:E3:CB:31…` (2018 key) | 2017 key | 2018-04-24 → 2030-03-02 |
| `link-2018-to-2021.pem` | Link certificate | `54:DF:E2:96…` (2021 key) | 2018 key | 2021-03-08 → 2031-06-30 |
| `link-2021-to-2024.pem` | Link certificate | `F2:42:3B:A9…` (2024 key) | 2021 key | 2024-05-31 → 2034-06-30 |

The 2018, 2021 and 2024 certificates carry a Private Key Usage Period of three years each (2018–2021, 2021–2024, 2024–2027): the time that key signs DSCs. The certificate stays valid for verification long after.

The subject changed in 2018 from `O=State of the Netherlands, OU=Ministry of the Interior and Kingdom Relations` to `O=Kingdom of the Netherlands, OU=Kingdom of the Netherlands`.

## SHA-256 fingerprints

```
csca-nl-2014       C877B30A6F1D9DB789646E28B5CA7756A68E50C0EDAF0993529F391D57D76641
csca-nl-2017       5D1E30BEAE2638A19D647F0C60DD14A7F09777344142CBAFC260445D57598136
csca-nl-2018       F810AA106687CB50AECA4E852141084303A384CA61A5EC85939C2EADB8D0A6A6
csca-nl-2021       5FC67BDF4558D18946C5EEF6FA9AEF7D4BC8082A04EA4758BB4F24FD9CEE9C96
csca-nl-2024       411356D206B99DA15EFADF4B84149F8600EE6260C6727CD6BC230D6B6E151A24
link-2014-to-2017  2BA5406932F76E5BA037CE1304FDE9BA4AF5192C9F6D1F5008798906EC179A69
link-2017-to-2018  884031AB3113D4AC752516B98CCAAB728D91778CE5AAC16974FEC8DFD66BB700
link-2018-to-2021  A377AB27964021DD50E7BEADBD2FF5678AF25274EF6055688D5AD578F2BF43B5
link-2021-to-2024  987268ED1C08353FBDB82DEA3690FAA5B4B66832150CCE620C4338E58F0305B1
```

`sha256sum -c SHA256SUMS` checks the files themselves. Those hashes are of the PEM files, not the certificate fingerprints above.

## Provenance

Extracted on 2026-11-29 from the **German CSCA Master List** issued 2026-10-01 (`DE_ML_2026-10-01-11-50-52.ml`), downloaded from [BSI](https://bsi.bund.de/SharedDocs/Downloads/DE/BSI/ElekAusweise/CSCA/GermanMasterList.html). The ZIP's SHA-256 is `a0d2b448d8a2ef383c66991897c970ab2f0494173d33ef0d55195127dae08a6a`: the same file the Canadian certificates came from, whose signature was checked then (see `../canada/README.md`).

Checks done:
1. **Every CSCA's self-signature verifies.**
2. **Each link certificate verifies against the previous CSCA** and carries the same public key as the next one, so the five form one chain from 2014 to 2024.
3. **A real DSC:** a Dutch passport's DSC (`CN=DS-M-02 NL`, certificate serial `0564`, RSA-4096, PKCS#1 v1.5 with SHA-256, valid 2018-10-07 → 2028-10-16) verifies against `csca-nl-2018` and fails against the other four keys. It has not been checked against a revocation list.

**Left out:** the master list holds a tenth Dutch certificate, `CN=CSCA NL, OU=Ministry of Security and Justice, O=Kingdom of the Netherlands`, serial number 4, RSA-3072, valid 2017-08-17 → 2030-08-26 (fingerprint `0FD7E3BE…D2BC`). It is self-signed, linked to none of the others, and comes from a different ministry, so it is likely for another kind of document than passports. It is not included until that is known.

Trust in these certificates rests on BSI having collected and checked them. For stronger assurance, compare the fingerprints against a second source such as the ICAO PKD master list or the Dutch government's own publication.
