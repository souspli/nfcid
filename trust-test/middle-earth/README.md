# Middle-earth test certificates

**These are not states.** Gondor, Rohan, the Shire, Rivendell, Erebor and Mordor issue passports
only for testing: made-up people, signed with keys made by `zk/authority.sh init`. Anyone who
holds those keys can issue a passport for anybody.

- Never copy these into `trust/`, into an app's bundled certificates or into a shipped list of
  registry roots. They are trusted only where someone turns them on for a test.
- The private keys are not in this repository. They are in `~/nfcid-private/middle-earth/keys/`
  on the machine that made them. Without them no new passport can be issued under these
  certificates; making new ones (`zk/authority.sh init` in an empty folder) changes the root.

| File | Realm | Code in its passports |
|---|---|---|
| `csca-gon.pem` | Gondor | `GON` |
| `csca-roh.pem` | Rohan | `ROH` |
| `csca-shr.pem` | The Shire | `SHR` |
| `csca-riv.pem` | Rivendell | `RIV` |
| `csca-erb.pem` | Erebor | `ERB` |
| `csca-mor.pem` | Mordor | `MOR` |

None of the codes is an ISO 3166 code, so a rule such as `nationality=SHR,GON` cannot be met by a
real passport.

All six are one certificate registry, with one root:

```
0x2a4c150de2211247c6f4a6197f45a17c1eaa890688ff6ee6065cd5862bb0e75c
```

`zk/authority.sh env` prints it, with how to start Souspli so that it accepts proofs from these
passports. Souspli then names the source "TEST REGISTRY (not real states)".

Each certificate is self-signed, RSA-4096 with SHA-256 (PKCS#1 v1.5), made 2026-12-12 and valid
for twenty years. Its country field holds the realm's three-letter code where a real certificate
has an ISO two-letter one: zkPassport's circuits want the certificate's country to be the
passport's issuing state. `sha256sum -c SHA256SUMS` checks the files.
