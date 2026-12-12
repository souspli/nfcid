# Zero-knowledge proofs from a passport export

These scripts turn a Passport-tab export (see the top-level README) into zero-knowledge proofs with [zkPassport's Noir circuits](https://github.com/zkpassport/circuits): signature checks up to the CSCA, then age and nationality claims.

```
zk/run.sh ~/nfcid-private/passport-<timestamp>.json      # outputs go to ~/nfcid-private/zk
```

To build a proof package for Souspli, bound to one Souspli address:

```
zk/package.sh ~/nfcid-private/passport-<timestamp>.json ~/nfcid-private/souspli/proof.json \
    --address 0x<souspli address> --scope souspli:group:<group hash> --min-age 18 --nationality CAN
```

Both scripts share `setup.sh`. `run.sh` does the following:
1. Checks the toolchain: **nargo 1.0.0**, **bb 6.0.0** (the versions zkPassport's CI pins), and Node.
2. Uses a zkPassport checkout at `$ZKP_DIR` (default `~/zk/zkpassport-circuits`).
   - If there's no checkout, it fetches commit `4d90f1f` (release 0.23.0).
   - It refuses to touch an existing checkout at a different commit.
3. Runs `npm ci --ignore-scripts` there if needed.
4. Copies the `.ts` scripts into the checkout's git-excluded `nfcid-local/` folder. They import zkPassport's test helper and `node_modules`, so they have to run from inside that repo.
5. Compiles the circuits the scripts name, skipping any already built.
6. Generates witnesses with zkPassport's own input builders. The CSCA certificate registry is built from the folder under `trust/` whose certificates signed the passport (`trust/canada/`, `trust/netherlands/`).
7. Proves and verifies each witness with `bb`, printing gates, prove time and peak memory.

## The proof chain

| Step | Circuit | Proves |
|---|---|---|
| `dsc` | `sig_check_dsc_tbs_1000_rsa_pss_4096_sha256` | A CSCA in the registry signed the DSC (RSA-PSS 4096) |
| `id_data` | `sig_check_id_data_tbs_1000_rsa_pss_2048_sha256` | The DSC signed the SOD (RSA-PSS 2048), and the DSC key is in its certificate |
| `integrity` | `data_check_integrity_sa_sha256_dg_sha256` | DG1 hashes to the value in the signed SOD |
| `age_gte_18` | `compare_age` | Age ≥ 18 today |
| `nationality_in_*` | `inclusion_check_nationality` | Nationality is in a country list, and the document isn't expired |

Each step's `comm_in` must equal the output commitment of the step it chains from; `witness.ts` checks this. `nationality_in_USA_GBR_FRA` is a **negative control**: it must be refused, or the run fails.

**The circuit choice depends on the passport.** The table shows an older Canadian passport: RSA-PSS with SHA-256, a 922-byte DSC certificate body (hence `tbs_1000`), a 2048-bit DSC key and a 4096-bit CSCA key. A newer Canadian passport has a 1053-byte certificate body and a 3072-bit DSC key, so it takes the `tbs_1200` and `3072` variants; a state that signs with RSA PKCS#1 v1.5 takes the `rsa_pkcs` ones. `package.ts` works all three chain circuit names out from the passport (certificate size, signature scheme, key sizes, hashes) and compiles one the first time it is needed, which takes a minute or so. `chain-circuits.ts` lists the ones `setup.sh` compiles ahead of time. `witness.ts` still names the older Canadian passport's circuits. ECDSA-signed passports are not handled yet.

**One certificate registry per state.** `trust/` holds one folder per state, and each is a registry with its own root, so adding a state never changes the root a verifier already pinned for another. The tools pick the folder whose certificates signed the passport. `zk/registry-roots.sh` prints every state's root.

## Proof packages for Souspli

`package.sh` runs `package.ts`, which proves in-process with bb.js (the library a verifier uses too), so no witness is written to disk. It proves the chain `dsc`, `id_data`, `integrity`, the claims asked for (`age`, `nationality`) and `bind`, then wraps them in zkPassport's recursive **outer** circuit. The package holds that one proof (format 2).

- **One proof, about 20 KB.** Small enough for a Souspli letter to travel through a relay. The outer circuit checks inside the proof that every inner proof came from a circuit in zkPassport's circuit registry (for the pinned release) and that they chain. The tool refuses to continue if a circuit compiled here does not hash to the value in zkPassport's own list. `--format 1` writes the six separate proofs instead (about 120 KB).

- **Bound to an address.** The `bind` circuit commits to the Souspli address, and all disclosure proofs share one integrity commitment, so the claims belong to that address.
- **Scope decides the nullifier.** One passport gives one nullifier per `--scope` (plus `--subscope`). Use a group's or a ballot's hash to allow one membership or one vote per passport.
- **Fresh salts every run.** Two packages from the same passport share no public value except the nullifier when they share a scope (checked 2026-11-18). The benchmark script above uses fixed salts and its outputs are not safe to publish.
- **`--pins <file>`** writes what a verifier must pin: the certificate registry root, the circuit registry root and the outer circuit's verification key (for format 1, a key per circuit). `outer-pins.sh` prints the part that depends on no passport: the circuit registry root and all three outer keys. The certificate root is reproducible because `common.ts` fixes the registry timestamp (`TRUST_SET_TIMESTAMP`).

A package takes about 45 s to build on 16 threads; the outer proof is about 30 s of that. Before writing it, the tool makes the same checks a verifier makes: every proof verifies, the commitments chain, and the scope, date, parameters and nullifier agree across the proofs and in the outer proof's public inputs.

Public inputs, in order:

| Proof | Public inputs |
|---|---|
| `dsc` | registry root, commitment out |
| `id_data` | commitment in, commitment out |
| `integrity` | commitment in, commitment out, verification method (100 = chip signatures) |
| `age`, `nationality`, `bind` | commitment in, date, scope, subscope, parameter commitment, nullifier type, nullifier, OPRF key hash |
| outer | certificate registry root, circuit registry root, date, scope, subscope, one parameter commitment per claim and the bind, nullifier type, nullifier, OPRF key hash, verification method |

### Test fixtures without a real passport

`fixture.sh <dir> <name> --address 0x… --scope <text> [options] [-- <name> …]` makes a synthetic passport (a made-up person under a made-up state certificate, built with zkPassport's generator) and proof packages from it. The first run in a directory writes `export.json` and `trust/csca.pem`; later runs reuse them, so packages share one passport and its nullifiers. Souspli's tests are built from these. A different directory is a different passport.

### Test authorities: passports on demand

`fixture.sh` makes one person under a certificate nobody keeps. For testing with many people
there are standing made-up states, themed on Middle-earth, whose keys are kept so that more
passports can be issued at any time:

```sh
zk/authority.sh init     # once: keys and certificates for Gondor, Rohan, the Shire, Rivendell, Erebor, Mordor
zk/issue.sh --cast       # a dozen people, including the ones a rule should turn away
zk/issue.sh ROH --surname Eorling --given Theodred --born 1988-02-25 --sex M
zk/authority.sh env      # the registry root, and how to start Souspli so it accepts these
```

- **Where things are.** The state certificates are in [`trust-test/middle-earth/`](../trust-test/middle-earth/README.md),
  apart from `trust/` so that no real registry or root changes. The private keys and the passports
  are in `~/nfcid-private/middle-earth/` (`MIDDLE_EARTH_DIR` moves it), never in this repository.
- **A passport** is a file in the reader app's export format, `passports/<realm>-<surname>-<given>.json`.
  Nothing here can be tapped with a phone.
- **Chip signatures.** Each passport has a chip key of its own (P-256, in `chips/`), listed in the
  passport as DG15 and covered by the state's signature like a real one. `zk/tap.sh` stands in for
  holding the passport to the phone with a Souspli address filled in:

  ```sh
  zk/tap.sh shr-baggins-frodo 0x<souspli address>     # writes readings/shr-baggins-frodo-<address start>.json
  ```

  The chip key signs the challenge derived from that address (plain ECDSA with SHA-256), and the
  reading carries the signature as `chipAuth`, as a bound read of a real passport does. Souspli's
  Passport letter then reports that the chip signed that key. A reading works wherever a
  passport file does, for proofs too.
- **One person, one passport.** Issuing for someone who has one leaves the file alone, so its
  nullifiers stay the same. `--renew` issues another with a new document number, which is a new
  nullifier, as a real renewal is.
- **The cast**: nine adults across five realms; Elanor Gamgee, born 2015, who fails `age>=18`;
  Bilbo Baggins, whose passport expired in 2020; and Gothmog of Mordor, for a nationality list
  that leaves `MOR` out.
- **Proofs** are made as from any export, naming the test certificates:

  ```sh
  zk/package.sh ~/nfcid-private/middle-earth/passports/shr-baggins-frodo.json frodo.json \
      --trust trust-test/middle-earth --address 0x… --scope souspli:group:<group hash> \
      --min-age 18 --nationality SHR,GON,ROH,RIV,ERB
  ```

- **In Souspli**, set the two variables `authority.sh env` prints before starting the app
  (`SHELL_PASSPORT_TEST_ROOT`, `SHELL_PROVING_TEST_REGISTRY`). It then verifies these proofs,
  naming their source "TEST REGISTRY (not real states)", and can make them itself from a passport
  file. Every person who is to see such a proof as verified has to start the app that way.
  The plain Passport letter (the passport itself, not a proof) needs `SHELL_PASSPORT_TEST_ANCHOR`
  instead: one realm's certificate as base64 DER, so one realm at a time
  (`openssl x509 -in trust-test/middle-earth/csca-shr.pem -outform DER | base64 -w0`).
- All six realms are one registry with one root. The certificates use the same algorithms as
  `fixture.sh` (RSA PKCS#1 v1.5, SHA-256, 4096 and 2048 bits), so no new circuit is needed.

### What an app needs to prove by itself

Souspli makes proof packages itself, for joining a forum and for voting, with the same circuits
run as WebAssembly. It reads them from files this writes:

```sh
zk/app-assets.sh <out-dir>     # about 46 MB; nothing from a passport
```

- `circuits/<name>.json`: the ABI and bytecode of each circuit in `app-assets.ts`. Every one's
  verification key is checked against zkPassport's published list first.
- `g1.dat`: the start of the BN254 reference string, as many points as the largest of those
  circuits needs (2^19 + 1 today).
- `registries.json`: one certificate registry per state in `trust/`.
- `manifest.json`: the SHA-256 of each file, which the app pins, and each circuit's key.

The files are published as releases of this repository named `proving-assets-<circuits>-<n>` (the
circuit files under their bare names), which is where Souspli's build fetches them from. It pins
each file's SHA-256, so a new set means a new release and a new manifest there.

An app can make only the six-proof format this way: the outer circuit is too large for
WebAssembly's 4 GB of memory. `zk/registry.sh <dir>` prints the registry of one folder of PEM
files, for a test certificate.

## Measured (2026-11-17, 16 threads)

| Circuit | Gates | Prove | Peak memory |
|---|---|---|---|
| DSC, RSA-PSS 4096 | 309k | 1.6 s | 499 MB |
| SOD, RSA-PSS 2048 | 187k | 1.1 s | 316 MB |
| Integrity | 78k | 0.5 s | 153 MB |
| Age | 80k | 0.5 s | 188 MB |
| Nationality | 84k | 0.5 s | 194 MB |

Each proof is 14 KB and verifies in under 20 ms. The DSC proof takes 8.6 s on 1 thread and 2.9 s on 4.

## Caveats

- **The verifier must check the claim parameters.** A disclosure proof's first output is `param_commitment`, a commitment to the claim's parameters (for example the country list). Recompute it from the list you asked for and compare; otherwise the prover could have used a different list.
- **`run.sh`'s test proofs are linkable and use fixed salts.** They all use `service_scope = 0`. Use `package.sh` for anything that leaves this machine.
- **Anyone holding DG1 and the SOD can make these proofs**: the issuing state, and anyone who has read the chip. The circuits prove possession of the signed data, not of the chip.
- **These are separate proofs.** zkPassport normally wraps the chain into one recursive proof (`main/outer`); that isn't done here.
- **The registries are Canada and the Netherlands only, and revocation inputs are empty.**

## Privacy

Witnesses contain DG1 (name, document number, date of birth). `run.sh` writes everything with umask 077 into an owner-only directory, and `witness.ts` prints only commitment hashes and circuit assertion messages. Keep the output directory out of this repository.
