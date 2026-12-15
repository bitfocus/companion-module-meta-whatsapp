# WhatsApp

Sends WhatsApp messages, images and documents from a button, to a person or to a group.
The connection logs in as a linked device on an ordinary WhatsApp account, the same way
WhatsApp Web does.

## Before you start

WhatsApp does not permit third-party clients. This module uses an unofficial
implementation of the multi-device protocol, and **the account you link here can be
banned**. Use a number you can afford to lose, and do not make this the only path for
anything safety-relevant. Meta's official WhatsApp Cloud API is the sanctioned
alternative; it costs money per conversation and needs pre-approved templates.

## Configuration

| Field                          | Meaning                                                                                                                                                                                                                                                    |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Own phone number               | The WhatsApp account that sends the messages, in international format, for example `+49 170 1234567`. Required.                                                                                                                                            |
| Default recipient              | Used whenever a Send action leaves its recipient field empty. Optional.                                                                                                                                                                                    |
| Connect automatically          | Open the connection when the module starts. Turn it off to connect from a button instead.                                                                                                                                                                  |
| Ignore an identical repeat for | Catches a button pressed twice by accident. The same content to the same recipient is skipped within this many seconds, and the skip is written to the log. Different content, or a different recipient, always goes out. `0` sends everything. Default 2. |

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

### The recipient

Every sending action starts with the same **Recipient** field. It is a list, and it
offers:

- **Default recipient** — the one from the connection configuration. This is the default,
  so a button that always writes to the same number needs nothing here.
- **Every group this account is in**, by name. The list is filled once the connection is
  `online`, so connect before you build the button. For a group created after that, run
  the **Refresh the group list** action once.
- **Anything you type**, for a person: a phone number in international format
  (`+49 170 1234567`), or a full address such as `4917012345678@s.whatsapp.net`.

To use a Companion variable here, switch the field to expression mode with the button
next to it.

### The sending actions

**Send message** — takes a recipient and a message text. The text accepts Companion
variables.

**Send image** — takes a recipient, an image and an optional caption. The image is
either an `https://` URL or the path to a file on the machine Companion runs on, for
example `C:\Images\alert.png` or `/home/companion/alert.png`. JPEG, PNG, GIF and
WebP are accepted, up to 16 MB.

**Send document** — takes a recipient, a document, an optional file name and an optional
caption. The source is an `https://` URL or a path, the same as for an image, but any
file type is allowed and there is no size limit from this module — the file is streamed,
not loaded into memory. Leave the file name empty to use the one from the URL or path;
fill it in to show the recipient something else, for example `Runplan.pdf` for a file
stored as `rp_final_v3.pdf`.

**Refresh the group list** — asks WhatsApp again which groups the account belongs to and
rebuilds the recipient lists. Needed only for a group created after the connection came
online; the list is read on every connect anyway. The connection has to be `online`. The
log says how many groups were found.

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

## Receiving messages

Every message the account receives updates this set of variables. Images, documents
and the rest are reported too, but only their caption is read; the file itself is not
downloaded.

| Variable                  | Contents                                                                        |
| ------------------------- | ------------------------------------------------------------------------------- |
| `last_message_from`       | The sender's number in international digits                                     |
| `last_message_from_name`  | That sender's name, falling back to the number when they set none               |
| `last_message_text`       | The text, or the caption of an image or document; empty when there is neither   |
| `last_message_group`      | The group it arrived in, empty for a direct message                             |
| `last_message_group_name` | That group's name, falling back to its id; empty for a direct message           |
| `last_message_type`       | `text`, `image`, `document`, `audio`, `video`, `sticker`, `contact`, `location` |
| `last_message_at`         | When it arrived, as `2026-12-15 14:32:05` in the Companion machine's time zone  |
| `messages_received`       | Messages received since the connection started                                  |

### Acting on a message

Companion does this with a trigger, under Triggers in the sidebar:

1. Add a trigger, give it a name and leave it disabled for now.
2. As its event, choose **On variable change** and point it at `messages_received`.
3. Add actions. The variables above can be used inside them, so an action can quote
   the text or reply to the sender.
4. Enable the trigger.

**Use `messages_received` as the event, not one of the others.** It counts up on every
message, while the rest keep their value when the same text arrives from the same
person twice — and a trigger does not fire on a variable that did not change.

To act on only some messages, add a condition to the trigger. A check on
`last_message_from` limits it to one sender, and one on `last_message_group` to a
single group, or to direct messages when it is empty.

### Names

`last_message_from_name` is the name the sender chose on their own profile, which is
what WhatsApp Web shows for anyone not in the address book. It is not the name you may
have saved for them.

`last_message_group_name` comes from the group list the connection reads on connect, so
a group created since then is not in it until the Refresh groups action has run.

Neither is ever blank when there is something to show: a sender who set no name is
reported by number, and a group whose name is not known yet by its id. So the name
variables are the ones to put on a button, while `last_message_from` and
`last_message_group` are the ones to feed back into a Send action as a recipient.

The account stays invisible while it listens: nothing is marked as read, so messages
still show as unread on the phone and the sender sees no read receipt.

## When something does not work

**The phase stays `connecting`.** The module retries on its own with a growing delay, up
to a minute between attempts. Check `connection_detail` for the reason.

**The connection keeps closing with status `405`, and no pairing code ever appears.**
WhatsApp is refusing the version the module announces. The module reads the current
WhatsApp Web version from `web.whatsapp.com` before every connect, so this means that
read is failing — check that the machine Companion runs on can reach
`https://web.whatsapp.com`. The log says which version was used and whether it was the
live one or a stale fallback.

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

**No groups in the recipient list.** They are fetched when the connection goes `online`,
so a connection that is still pairing or offline has none. Run **Refresh the group list**
once the phase is `online`; the connection log then says how many were found. Note that
this lists the groups the linked account is a member of — joining a group on the phone is
enough, but the account has to be in it.

**A message did not go out, and the log says it was skipped.** It was identical to the
one sent just before it, within the window set by _Ignore an identical repeat for_. This
is the double-press guard. To send the same thing twice on purpose, wait out the window,
change something about the message, or set the window to `0`.

**A document arrives with the wrong icon.** The icon comes from the file type, which is
read from the extension. An unknown extension gets a generic type and a plain icon; the
file itself is unaffected.

**Nothing happens at all.** Check that the own phone number is set. Without it, the
connection reports a configuration error and never starts.
