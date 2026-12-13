# The Middle-earth passport office

A Souspli identity that issues **test passports**: made-up people from made-up states (see [Test authorities](../zk/README.md#test-authorities-passports-on-demand)). You send it a request form as a private letter; it answers with a copy of your form, approved or declined with the reasons, and, if approved, your passport as a second letter.

None of this is real. The passports prove nothing about anyone, and Souspli accepts them only when it is started for testing as below.

## For testers

**1. Start Souspli for testing.** You need Souspli 0.2.11 or later. Download [`registry.json`](../trust-test/middle-earth/registry.json) and start the app with two variables set (close it first if it is running):

```sh
SHELL_PASSPORT_TEST_ROOT=0x2a4c150de2211247c6f4a6197f45a17c1eaa890688ff6ee6065cd5862bb0e75c \
SHELL_PROVING_TEST_REGISTRY=/path/to/registry.json \
souspli
```

With these, the app verifies proofs from Middle-earth passports (naming their source "TEST REGISTRY (not real states)") and can make them. Without them it refuses both, as it should.

**2. Find the office.** Add the relay `wss://relay.souspli.org` (Relays tab) if you have not. The office's address is in [the section below](#the-offices-identity); find it under People. It has posted a name tag and a blank request form: open the form, which also puts the form among your types.

**3. Fill in the form.** New, then *Middle-earth passport request*.

- **A new passport:** choose a country (Gondor, Rohan, the Shire, Rivendell or Erebor), male or female, and an age range. The office chooses the name and the date of birth. Tick *already expired* if you want one a rule should refuse.
- **A renewal:** give the number of a passport the office issued you.
- Leave *For official use only* alone: it has no boxes for you, on purpose.

Put the office in **To**, so that the letter is sealed, and publish. Keep *send it through the relays* ticked.

**4. Read the answer.** Within a minute or so while the office is running, two letters arrive, both sealed to you:

- **Your form, returned.** Part 2 now says *Approved* or *Declined*, with the reasons, a reference number, and the person you have been given. Only a copy signed by the office's key is a decision: check the header.
- **A Passport letter** (if approved): the passport itself.

**5. Use the passport.** Where Souspli asks for your passport reading, to join a forum that admits by proof or to vote, choose the Passport letter from the list in that dialog. No file is needed. The list calls it "a passport Souspli cannot check", sent by the office's address: the app has no certificate to read a made-up state's passport by, and proves from it all the same.

For a Passport letter of your own, whose chip signed your key: save the text under *Passport reading, as a file* on your returned form as `passport.json`, then **New → Passport** and load that file.

### The rules

| | |
|---|---|
| How long a passport lasts | 60 days from the day it is issued |
| Renewal | From 14 days before it expires, or any time after; by the person it was issued to; the same person, a new number. A renewed passport counts as a new one wherever passports are counted |
| How many | Three people for each applicant. Renewals do not count |
| In all | 500 people, for now |
| Not issued | Mordor |

A declined form says why. You can send another.

## The office's identity

<!-- office-identity -->
| | |
|---|---|
| Name | Middle-earth Passport Office |
| Address | `0x0bfc4f6e209f6297c76981e8c032157fc20ebd8a` |
| Relay | `wss://relay.souspli.org` |
| Blank form | letter `6e5a112b6788cba9d7317035884060c9665220056b3759df9ba7dbdc40a16651` |

A decision is a form signed by that address and no other.
<!-- /office-identity -->

## For whoever runs it

The office needs this repository, the realm keys made by `zk/authority.sh init` (in `~/nfcid-private/middle-earth/keys`), the `zk/` toolchain, and a Souspli checkout with its dependencies installed beside this repository (`../souspli`): it builds and reads letters with Souspli's own code.

```sh
office/office.sh init       # make the office's identity, print its address
office/office.sh publish    # post its name tag and the blank form, publicly, once
office/office.sh serve      # answer requests until stopped
office/office.sh once       # answer what is waiting, then stop
office/office.sh status     # what has been issued, and to whom
```

- **Where things are.** `~/nfcid-private/middle-earth/office/`: `identity.key` (the office's key; nothing else can sign as the office) and `ledger.json`, the record. Passports and readings are beside it in `passports/` and `readings/`, named `office-<number>`. `MIDDLE_EARTH_DIR` moves all of it; `OFFICE_RELAY` names another relay.
- **The ledger** has one entry for each request decided: who asked (their Souspli address), what they asked, the decision and reasons, the person made up for them, the passport's number and expiry, and what it renews. `status` prints it. Both limits are counted from it, so keep it.
- **Nothing is done twice.** Each step is recorded before the next. Stopped at any point, the office finishes on its next start: a decided request is not decided again, a passport is issued once, and an answer the relay did not take is sent again.
- **What it reads.** Every sealed letter on the relay, as every Souspli app does; it can open only those sealed to it. A letter that is not this form, or not sealed, is ignored.
- **The rules** are constants in [`rules.ts`](rules.ts).

To keep it running on a machine with systemd:

```ini
# ~/.config/systemd/user/middle-earth-office.service
[Unit]
Description=Middle-earth passport office (Souspli test passports)
After=network-online.target

[Service]
# node, nargo and bb must be on the path; a service does not read your shell's.
Environment=PATH=%h/.nvm/versions/node/v26.13.0/bin:%h/.local/bin:/usr/local/bin:/usr/bin:/bin
ExecStart=%h/nfcid/office/office.sh serve
Restart=on-failure
RestartSec=30

[Install]
WantedBy=default.target
```

`systemctl --user enable --now middle-earth-office`, and `loginctl enable-linger` for it to run while nobody is logged in. Its log is `journalctl --user -u middle-earth-office`.

### Tests

```sh
../souspli/node_modules/.bin/tsx --test office/test/*.test.ts
```

`rules.test.ts` covers the decisions; `flow.test.ts` runs the whole exchange on a relay started in the test, issuing real test passports into a scratch folder with this machine's realm keys.

`office/test/once-check.ts <scratch folder>` is a check by hand of the commands themselves (`init`, `publish`, `once`, `status`) against a relay it starts; the scratch folder needs a `keys` link to the realm keys.
