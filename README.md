# companion-module-meta-whatsapp

Send WhatsApp messages from a Bitfocus Companion button.

> **Version 1.0.0.** Feature-complete and in use, but not yet proven over a long run.
> Read [Risks](#risks) before you point it at a number you care about.

## What it does

The module logs in as a linked device on an ordinary WhatsApp account, the same way
WhatsApp Web does, and sends text messages, images and documents when a button is
pressed, to a person or to a group. It speaks the multi-device protocol directly over
a WebSocket — there is no browser, no Chromium and no extra service to run beside
Companion.

### Actions

| Action                         | Options                                 | Notes                                                                                                                                                                                                |
| ------------------------------ | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Send message                   | Recipient, Message                      | The message field accepts Companion variables. The recipient is picked from the group list or typed as a phone number; left on the default it uses the default recipient from the connection config. |
| Send image                     | Recipient, Image, Caption               | The image is an `https://` URL or a path on the machine Companion runs on. JPEG, PNG, GIF and WebP, up to 16 MB. The caption is optional.                                                            |
| Send document                  | Recipient, Document, File name, Caption | Any file type. The document is an `https://` URL or a path on the machine Companion runs on, and is streamed rather than held in memory. The file name and the caption are optional.                 |
| Refresh the group list         | —                                       | Re-reads the groups this account belongs to. Only needed for a group created after the connection came online.                                                                                       |
| Connect                        | —                                       | Opens the connection. Only needed when _Connect automatically_ is off.                                                                                                                               |
| Disconnect                     | —                                       | Closes the connection but keeps the pairing.                                                                                                                                                         |
| Log out and unlink this device | —                                       | Unlinks from the account and discards the credentials. The next connect pairs again.                                                                                                                 |

### Feedbacks

| Feedback               | Options | Notes                                                                 |
| ---------------------- | ------- | --------------------------------------------------------------------- |
| Connection is in phase | Phase   | Boolean. Matches one of `online`, `pairing`, `connecting`, `offline`. |

### Variables

| Variable            | Contents                                                      |
| ------------------- | ------------------------------------------------------------- |
| `connection_phase`  | `offline`, `connecting`, `pairing` or `online`                |
| `connection_detail` | One line of context for the current phase                     |
| `pairing_code`      | The code to enter on the phone while pairing, otherwise empty |
| `own_number`        | The JID of the logged-in account                              |
| `messages_sent`     | Messages handed to WhatsApp since the connection started      |
| `last_error`        | The most recent send failure                                  |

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
breaks Baileys, the module stays broken until a new Baileys release _and_ a new module
release are installed. Baileys is pinned at `7.0.0`.

**Rate limits are real.** Sending many messages in a short time, or to recipients who
have never written to this number, is what spam looks like from the outside.

If none of that is acceptable, use Meta's official
[WhatsApp Cloud API](https://developers.facebook.com/docs/whatsapp/cloud-api) instead.
It costs money per conversation and requires pre-approved message templates, but it is
sanctioned, stable and has no ban risk.

## Licensing

Two licences apply to two different things, and both are deliberate.

**The source in this repository is MIT** — see [LICENSE](LICENSE). This is not a
preference but a Companion rule: `companion-module-check` rejects a module whose
`package.json` declares anything else, so that module source stays portable.

**The built `.tgz` is GPL-3.0-only**, which is what `companion/manifest.json` declares.
Copyleft by inheritance, not by choice: a Companion module ships as one bundle with its
dependencies compiled in, and Baileys depends on
[`libsignal`](https://github.com/WhiskeySockets/libsignal-node), which is GPL-3.0 with
no linking exception. Its code really is in the bundle — `SessionCipher` and
`doDecryptWhisperMessage` are in the shipped `main.js`. A combined work containing
GPL-3 code goes out under GPL-3.

Anyone reusing this repository's own source on its own still receives it under MIT.

### What the package carries

`companion-module-build` generates the `LICENSE` inside the `.tgz` rather than copying
this repository's one. It is an inventory: a header naming the module and its
distributed licence, then the full licence text of every package in the bundle,
including the GPL-3 and libsignal's copyright notice. So the artefact conveys what
GPL-3 requires without anything being assembled by hand here.

What the repository has to supply is the corresponding source, and being public
satisfies that. If you hand someone the `.tgz`, point them here.

## Development

Requires Node.js 26 and Yarn 4. Without a global Yarn, prefix the commands with
`corepack`, for example `corepack yarn install`.

```sh
yarn install      # install dependencies
yarn build        # compile TypeScript to dist/
yarn lint         # eslint and prettier
yarn package      # build and produce the installable .tgz
```

`yarn package` writes `meta-whatsapp-<version>.tgz`. Load it in Companion under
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
  repeat-guard.ts    recognising an accidental second button press
  upgrades.ts        config migrations (none yet)
  whatsapp/
    client.ts        the only place that touches Baileys
    auth-state.ts    credentials, held in memory and serialised for Companion
    image.ts         reading images and building their preview
    document.ts      checking a document and naming it
    jid.ts           phone number to WhatsApp address
    log.ts           bridging Baileys' logger onto the Companion log
```

Everything WhatsApp-specific sits behind `whatsapp/client.ts`, which talks to the rest
of the module through a small event interface. Replacing the underlying library, or
moving it out into a separate service, would not reach into the Companion side.

### Notes for future work

- **Credential storage.** Credentials live in the connection's _secrets_, serialised by
  `auth-state.ts`, rather than on disk. That keeps them out of the Companion web UI and
  out of any backup of the Companion data directory. The trade-off is that a very busy
  account grows the stored blob, because every Signal session key is kept in it.
- **Pairing by code, not QR.** A code is eight characters and fits a Companion variable;
  a QR code would need image rendering. Baileys supplies a QR string as well, so a QR
  view could be added later through `handleHttpRequest`, which serves a page per
  connection under `/instance/<connection name>/`.
- **Images, and why the preview is built here.** Baileys can derive the preview and the
  dimensions itself, through an optional `sharp` or `jimp`. `sharp` carries native
  binaries a Companion bundle cannot ship for every platform. `jimp` is pure JavaScript
  and bundles fine, but the thumbnail path in Baileys 7.0.0 still tests for it with
  `typeof lib.jimp?.Jimp === 'object'` while jimp 1.7 exports a class, so it is never
  detected there. (The dimension path next to it was fixed to `=== 'function'`; the
  thumbnail one was not.) `image.ts` therefore uses jimp directly and hands Baileys a
  finished `jpegThumbnail`, `width` and `height`. That also stops Baileys writing a
  second temporary copy of the file. If the remaining check is fixed upstream, this
  code can go.
- **Documents are streamed, images are not.** `document.ts` hands Baileys the URL or
  the path and lets it read from there, so a large file never has to fit in Companion's
  heap and no size limit is imposed beyond WhatsApp's own. An image cannot work that
  way, because its preview has to be decoded from the bytes.
- **Groups.** A group is addressed by an id that cannot be derived from anything the
  user knows, so `client.ts` asks WhatsApp for the account's groups when the connection
  opens and the recipient field offers them by name. Companion reads option
  definitions once per registration, so a new list means re-registering the actions;
  that is what `#setGroups` does. **Refresh the group list** exists for the group
  created after the connection came online.
- **The repeat guard is not a rate limit.** `repeat-guard.ts` suppresses an identical
  send to the same recipient inside a window, which is the shape of an accidental
  double press. It deliberately does not throttle sending in general: there is no
  published figure for what WhatsApp treats as abuse, and a guessed limit that delays a
  show-critical message is worse than the problem. Only the immediately previous send is
  remembered, because a double press is always consecutive. The guard sits in `#send`,
  so every sending action gets it without knowing about it.
- **Other media.** Video and audio need `ffmpeg` as a system binary, which a module
  cannot assume is present, so neither is offered. Sending a video file through
  **Send document** works and skips the thumbnail.
- **The announced WhatsApp Web version is read live.** WhatsApp refuses a client that
  claims an outdated version: the handshake completes, the registration is read, and
  the connection is then closed with status `405` before any pairing code is issued.
  The version Baileys ships is a constant in its own source, so it goes stale within
  weeks of a release — rc14's `2.3000.1043857760` was refused outright, which is what
  made this module reconnect forever, and 7.0.0's `2.3000.1056491763` already trails
  the live revision on the day it shipped. `client.ts`
  therefore calls `fetchLatestWaWebVersion()` before every connect, which reads the
  live revision from `web.whatsapp.com/sw.js`. If that read fails, Baileys' constant
  is used and the log says so, because a connection made with it will most likely be
  refused. This is the one piece of the module that depends on a second host being
  reachable, which is why the read has its own timeout.
- **The `filesystem` permission.** Declared because Baileys writes the encrypted media
  to a temporary file while uploading it, and because a local image path has to be read.
  Text-only sending needs neither.
