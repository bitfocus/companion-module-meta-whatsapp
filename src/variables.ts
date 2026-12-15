import type ModuleInstance from './main.js'

export type VariablesSchema = {
	/** `offline`, `connecting`, `pairing` or `online`. */
	connection_phase: string
	connection_detail: string
	pairing_code: string
	/** The JID of the logged-in account, empty until paired. */
	own_number: string
	messages_sent: number
	last_error: string
	/** Digits of whoever sent the message that arrived last. */
	last_message_from: string
	/** The name that sender set on their own WhatsApp profile, empty when none was sent. */
	last_message_from_name: string
	last_message_text: string
	/** The group it arrived in, empty for a direct message. */
	last_message_group: string
	/** That group's name, empty for a direct message or a group not in the list yet. */
	last_message_group_name: string
	/** `text`, `image`, `document`, `audio`, `video`, `sticker`, `contact` or `location`. */
	last_message_type: string
	/** Local time, as `2026-12-15 14:32:05`. */
	last_message_at: string
	messages_received: number
}

export function UpdateVariableDefinitions(self: ModuleInstance): void {
	self.setVariableDefinitions({
		connection_phase: { name: 'Connection phase' },
		connection_detail: { name: 'Connection detail' },
		pairing_code: { name: 'Pairing code' },
		own_number: { name: 'Own number' },
		messages_sent: { name: 'Messages sent' },
		last_error: { name: 'Last error' },
		last_message_from: { name: 'Last received: sender' },
		last_message_from_name: { name: 'Last received: sender name' },
		last_message_text: { name: 'Last received: text' },
		last_message_group: { name: 'Last received: group' },
		last_message_group_name: { name: 'Last received: group name' },
		last_message_type: { name: 'Last received: type' },
		last_message_at: { name: 'Last received: time' },
		messages_received: { name: 'Messages received' },
	})
}

/** The values every variable starts at, so none of them read as undefined. */
export function InitialVariableValues(): VariablesSchema {
	return {
		connection_phase: 'offline',
		connection_detail: 'Not started',
		pairing_code: '',
		own_number: '',
		messages_sent: 0,
		last_error: '',
		last_message_from: '',
		last_message_from_name: '',
		last_message_text: '',
		last_message_group: '',
		last_message_group_name: '',
		last_message_type: '',
		last_message_at: '',
		messages_received: 0,
	}
}
