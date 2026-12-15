import type { proto, WAMessage } from 'baileys'
import { jidToDigits } from './jid.js'

const GROUP_SUFFIX = '@g.us'

/** How deep the wrappers below can nest before this gives up. */
const MAX_UNWRAP_DEPTH = 4

/** The message kinds worth reporting, keyed by the field Baileys puts them in. */
const KINDS: Partial<Record<keyof proto.IMessage, string>> = {
	conversation: 'text',
	extendedTextMessage: 'text',
	imageMessage: 'image',
	videoMessage: 'video',
	audioMessage: 'audio',
	documentMessage: 'document',
	stickerMessage: 'sticker',
	contactMessage: 'contact',
	locationMessage: 'location',
}

export interface IncomingMessage {
	/** Bare digits of whoever wrote it. */
	from: string
	/**
	 * The name the sender set on their own WhatsApp profile, which is what WhatsApp
	 * Web shows for anyone not in the address book. Empty when none was sent.
	 */
	fromName: string
	/** The group this arrived in, or undefined for a direct message. */
	group: string | undefined
	/** The text or caption; empty for media that carries neither. */
	text: string
	kind: string
	at: Date
}

/**
 * Returns undefined for anything that is not a message a person sent us. The same
 * event carries our own echoes and WhatsApp's protocol traffic, neither of which
 * has a sender or a body worth reporting.
 */
export function describeIncoming(message: WAMessage): IncomingMessage | undefined {
	const chat = message.key.remoteJid
	if (!chat || message.key.fromMe) return undefined

	const content = unwrap(message.message)
	const kind = content && classify(content)
	if (!content || !kind) return undefined

	const isGroup = chat.endsWith(GROUP_SUFFIX)
	// In a group the chat is the group, so the author is carried separately.
	const author = isGroup ? message.key.participant : chat

	return {
		from: author ? jidToDigits(author) : '',
		fromName: message.pushName ?? '',
		group: isGroup ? chat : undefined,
		text: readText(content),
		kind,
		at: toDate(message.messageTimestamp),
	}
}

/** Disappearing and view-once messages carry the real content one level down. */
function unwrap(content: proto.IMessage | null | undefined): proto.IMessage | undefined {
	let current = content ?? undefined

	for (let depth = 0; current && depth < MAX_UNWRAP_DEPTH; depth += 1) {
		const inner =
			current.ephemeralMessage?.message ??
			current.viewOnceMessage?.message ??
			current.viewOnceMessageV2?.message ??
			current.documentWithCaptionMessage?.message
		if (!inner) break

		current = inner
	}
	return current
}

/** undefined for traffic with no body: receipts, reactions, key distribution. */
function classify(content: proto.IMessage): string | undefined {
	for (const [field, kind] of Object.entries(KINDS)) {
		if (content[field as keyof proto.IMessage]) return kind
	}
	return undefined
}

function readText(content: proto.IMessage): string {
	return (
		content.conversation ||
		content.extendedTextMessage?.text ||
		content.imageMessage?.caption ||
		content.videoMessage?.caption ||
		content.documentMessage?.caption ||
		''
	)
}

/** WhatsApp counts in seconds, and Baileys may hand them over as a Long. */
function toDate(timestamp: WAMessage['messageTimestamp']): Date {
	const seconds = typeof timestamp === 'number' ? timestamp : Number(timestamp ?? 0)

	return seconds > 0 ? new Date(seconds * 1000) : new Date()
}
