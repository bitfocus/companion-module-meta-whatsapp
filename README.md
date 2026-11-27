# companion-module-whatsapp-multidevice

Send WhatsApp messages from a Bitfocus Companion button.

> **Beta, version 0.1.0.** Working and buildable, but not yet proven in a show. Read
> [Risks](#risks) before you point it at a number you care about.

## What it does

The module logs in as a linked device on an ordinary WhatsApp account, the same way
WhatsApp Web does, and sends text messages when a button is pressed. It speaks the
multi-device protocol directly over a WebSocket — there is no browser, no Chromium and
no extra service to run beside Companion.

### Actions

| Action                            | Options              | Notes                                                          |
| --------------------------------- | -------------------- | -------------------------------------------------------------- |
| Send message                      | Recipient, Message   | Both fields accept Companion variables. An empty recipient falls back to the default recipient from the connection config. |
| Connect                           | —                    | Opens the connection. Only needed when *Connect automatically* is off. |
| Disconnect                        | —                    | Closes the connection but keeps the pairing.                   |
| Log out and unlink this device    | —                    | Unlinks from the account and discards the credentials. The next connect pairs again. |

### Feedbacks

| Feedback                 | Options | Notes                                              |
| ------------------------ | ------- | -------------------------------------------------- |
| Connection is in phase   | Phase   | Boolean. Matches one of `online`, `pairing`, `connecting`, `offline`. |

### Variables

| Variable            | Contents                                                       |
| ------------------- | -------------------------------------------------------------- |
| `connection_phase`  | `offline`, `connecting`, `pairing` or `online`                  |
| `connection_detail` | One line of context for the current phase                       |
| `pairing_code`      | The code to enter on the phone while pairing, otherwise empty   |
| `own_number`        | The JID of the logged-in account                                |
| `messages_sent`     | Messages handed to WhatsApp since the connection started        |
| `last_error`        | The most recent send failure                                    |

## Setting it up

1. Add a **WhatsApp** connection in Companion.
2. Enter the **own phone number** of the WhatsApp account that will send the messages,
   in international format (`+49 170 1234567`). Save.
3. The module connects and requests a pairing code. Read it from the connection log, or
   put the `pairing_code` variable on a button.
4. On the phone, open WhatsApp → **Settings → Linked devices → Link with phone number**
   and enter the code.
5. The connection phase turns `online`. The pairing survives restarts: the credentials
   are stored in the connection's secrets, so step 3 and 4 happen only once.

Recipients are written in international format as well. A full JID
(`4917012345678@s.whatsapp.net`, or a group's `…@g.us`) is accepted as is.

## Risks

**WhatsApp does not permit third-party clients.** This module uses
[Baileys](https://github.com/WhiskeySockets/Baileys), an unofficial implementation of
the multi-device protocol. The account can be banned, without warning and without
recourse. Use a number you can afford to lose, and do not make this the only path for
anything safety-relevant.

**The protocol moves.** WhatsApp changes the server side without notice. When that
breaks Baileys, the module stays broken until a new Baileys release *and* a new module
release are installed. Baileys 7 is pinned at `7.0.0-rc14`, a release candidate.

**Rate limits are real.** Sending many messages in a short time, or to recipients who
have never written to this number, is what spam looks like from the outside.

If none of that is acceptable, use Meta's official
[WhatsApp Cloud API](https://developers.facebook.com/docs/whatsapp/cloud-api) instead.
It costs money per conversation and requires pre-approved message templates, but it is
sanctioned, stable and has no ban risk.

## Licensing

The source in this repository is **MIT** — see [LICENSE](LICENSE).

The *packaged* module is distributed as **GPL-3.0-only**, which is what
`companion/manifest.json` declares. Baileys itself is MIT, but it depends on
[`libsignal`](https://github.com/WhiskeySockets/libsignal-node), which is GPL-3.0 with
no linking exception. Because a Companion module ships as one bundle containing its
dependencies, the bundle as a whole has to go out under GPL-3. Anyone reusing this
repository's source on its own still receives it under MIT.

Practically this means: if you distribute the built `.tgz` to anyone outside your own
organisation, the corresponding source has to be available to them. A public repository
satisfies that. Internal use is not distribution and triggers nothing.

## Development

Requires Node.js 26 and Yarn 4. Without a global Yarn, prefix the commands with
`corepack`, for example `corepack yarn install`.

```sh
yarn install      # install dependencies
yarn build        # compile TypeScript to dist/
yarn lint         # eslint and prettier
yarn package      # build and produce the installable .tgz
```

`yarn package` writes `whatsapp-multidevice-<version>.tgz`. Load it in Companion under
**Modules → Import module**.

### Layout

```
src/
  main.ts            Companion instance: lifecycle and wiring
  config.ts          connection settings and secrets
  actions.ts         action definitions
  feedbacks.ts       feedback definitions
  variables.ts       variable definitions and starting values
  presets.ts         ready-made buttons
  upgrades.ts        config migrations (none yet)
  whatsapp/
    client.ts        the only place that touches Baileys
    auth-state.ts    credentials, held in memory and serialised for Companion
    jid.ts           phone number to WhatsApp address
```

Everything WhatsApp-specific sits behind `whatsapp/client.ts`, which talks to the rest
of the module through a small event interface. Replacing the underlying library, or
moving it out into a separate service, would not reach into the Companion side.

### Notes for future work

- **Credential storage.** Credentials live in the connection's *secrets*, serialised by
  `auth-state.ts`, rather than on disk. That keeps them out of the Companion web UI and
  avoids needing the `filesystem` runtime permission. The trade-off is that a very busy
  account grows the stored blob, because every Signal session key is kept in it.
- **Pairing by code, not QR.** A code is eight characters and fits a Companion variable;
  a QR code would need image rendering. Baileys supplies a QR string as well, so a QR
  view could be added later through `handleHttpRequest`, which serves a page per
  connection under `/instance/<connection name>/`.
- **Text only.** Baileys can send media, but that pulls in `sharp` or `jimp` for
  thumbnails, both of which carry native binaries that a Companion bundle cannot ship
  for every platform. Text messages need neither.
