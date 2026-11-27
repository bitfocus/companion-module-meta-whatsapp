# WhatsApp

Sends WhatsApp messages and images from a button. The connection logs in as a linked
device on an ordinary WhatsApp account, the same way WhatsApp Web does.

## Before you start

WhatsApp does not permit third-party clients. This module uses an unofficial
implementation of the multi-device protocol, and **the account you link here can be
banned**. Use a number you can afford to lose, and do not make this the only path for
anything safety-relevant. Meta's official WhatsApp Cloud API is the sanctioned
alternative; it costs money per conversation and needs pre-approved templates.

## Configuration

| Field                 | Meaning                                                                                                         |
| --------------------- | --------------------------------------------------------------------------------------------------------------- |
| Own phone number      | The WhatsApp account that sends the messages, in international format, for example `+49 170 1234567`. Required. |
| Default recipient     | Used whenever a Send action leaves its recipient field empty. Optional.                                         |
| Connect automatically | Open the connection when the module starts. Turn it off to connect from a button instead.                       |

## Linking the device

1. Enter the own phone number and save.
2. The connection goes to the `pairing` phase and a pairing code appears in the
   connection log. It is also available as the `pairing_code` variable, so you can put
   it on a button.
3. On the phone: **WhatsApp → Settings → Linked devices → Link with phone number**, then
   enter the code.
4. The phase turns `online`.

The pairing is stored with the connection and survives restarts. You only need to repeat
this if you use the _Log out_ action, or if the device is unlinked from the phone.

## Actions

**Send message** — takes a recipient and a message text. Both accept Companion
variables. Leave the recipient empty to use the default recipient from the configuration.
Recipients are phone numbers in international format; a full address
(`4917012345678@s.whatsapp.net`, or a group's `…@g.us`) also works.

**Send image** — takes a recipient, an image and an optional caption. The image is
either an `https://` URL or the path to a file on the machine Companion runs on, for
example `C:\Images\alert.png` or `/home/companion/alert.png`. JPEG, PNG, GIF and
WebP are accepted, up to 16 MB. All three fields accept Companion variables.

**Connect** / **Disconnect** — open and close the connection. Disconnecting keeps the
pairing.

**Log out and unlink this device** — unlinks from the WhatsApp account and discards the
stored credentials. The next connect starts a fresh pairing.

## Feedbacks

**Connection is in phase** — a boolean feedback that matches one of `online`, `pairing`,
`connecting` or `offline`. Use it to colour a status button.

## Variables

| Variable            | Contents                                                 |
| ------------------- | -------------------------------------------------------- |
| `connection_phase`  | `offline`, `connecting`, `pairing` or `online`           |
| `connection_detail` | One line of context for the current phase                |
| `pairing_code`      | The code to enter on the phone, empty once paired        |
| `own_number`        | The address of the logged-in account                     |
| `messages_sent`     | Messages handed to WhatsApp since the connection started |
| `last_error`        | The most recent send failure                             |

## When something does not work

**The phase stays `connecting`.** The module retries on its own with a growing delay, up
to a minute between attempts. Check `connection_detail` for the reason.

**The phase drops back to `offline` and asks for pairing.** WhatsApp ended the session,
usually because the device was removed from the phone's linked devices list. Pair again.

**A send fails.** The reason is in the connection log and in `last_error`. The most
common causes are a recipient that is not a WhatsApp user, a number missing its country
code, and sending while the phase is not `online`.

**An image fails to send.** The log names the reason. A file path is read on the machine
Companion runs on, not on the machine your browser is on, so a path from your own desktop
will not be found. A URL has to be reachable from that same machine and has to answer
with the image itself, not with a web page showing it.

**An image arrives without a preview.** The recipient sees a placeholder until the image
has downloaded. This happens with WebP, which WhatsApp accepts but this module cannot
decode for the preview. The image itself is unaffected. Converting it to PNG or JPEG
restores the preview.

**Nothing happens at all.** Check that the own phone number is set. Without it, the
connection reports a configuration error and never starts.
