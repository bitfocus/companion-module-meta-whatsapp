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
