# companion-module-meta-whatsapp

Send WhatsApp messages, images and documents from a Bitfocus Companion button, to a
person or to a group.

The connection logs in as a linked device on an ordinary WhatsApp account, the same
way WhatsApp Web does. It speaks the multi-device protocol directly over a WebSocket
through [Baileys](https://github.com/WhiskeySockets/Baileys) — no browser, no Chromium
and no extra service beside Companion.

**[companion/HELP.md](companion/HELP.md) documents the actions, the configuration and
the setup.** That is the page Companion shows users, and it is the one to read first.

## Risks

**WhatsApp does not permit third-party clients.** Baileys is an unofficial
implementation of the multi-device protocol. The account can be banned, without
warning and without recourse. Use a number you can afford to lose, and do not make
this the only path for anything safety-relevant.

**The protocol moves.** WhatsApp changes the server side without notice, and a client
announcing a version it no longer accepts is refused outright. The module reads the
current WhatsApp Web version before every connect for that reason. When a change
breaks Baileys itself, the module stays broken until a new Baileys release _and_ a new
module release are installed.

**Rate limits are real.** Sending many messages in a short time, or to recipients who
have never written to this number, is what spam looks like from the outside.

If none of that is acceptable, use Meta's official
[WhatsApp Cloud API](https://developers.facebook.com/docs/whatsapp/cloud-api) instead.
It costs money per conversation and requires pre-approved message templates, but it is
sanctioned, stable and has no ban risk.

## Licensing

Two licences apply to two different things.

**The source in this repository is MIT** — see [LICENSE](LICENSE). Companion requires
module source to be MIT so that it stays portable.

**The built `.tgz` is GPL-3.0-only**, which is what `companion/manifest.json` declares.
Copyleft by inheritance, not by choice: a module ships as one bundle with its
dependencies compiled in, and Baileys depends on
[`libsignal`](https://github.com/WhiskeySockets/libsignal-node), which is GPL-3.0 with
no linking exception.

`companion-module-build` generates the `LICENSE` inside the `.tgz`: an inventory of
every bundled package's full licence text. The artefact therefore conveys what GPL-3
requires without anything being assembled by hand. What this repository supplies is the
corresponding source, and being public satisfies that.

Anyone reusing this repository's own source on its own still receives it under MIT.

## Development

Requires Node.js 26 and Yarn 4. Without a global Yarn, prefix the commands with
`corepack`.

```sh
yarn install
yarn build        # compile to dist/
yarn lint
yarn package      # build and produce the installable .tgz
```

Everything WhatsApp-specific sits behind `src/whatsapp/client.ts`, which talks to the
rest of the module through a small event interface.
