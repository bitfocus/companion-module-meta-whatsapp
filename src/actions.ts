import type { CompanionInputFieldDropdown } from '@companion-module/base'
import type ModuleInstance from './main.js'
import type { WhatsAppGroup } from './whatsapp/client.js'

/** The actions this module offers, and the options each one takes. */
export type ActionsSchema = {
	send_message: {
		options: {
			recipient: string
			message: string
		}
	}
	send_image: {
		options: {
			recipient: string
			source: string
			caption: string
		}
	}
	send_document: {
		options: {
			recipient: string
			source: string
			filename: string
			caption: string
		}
	}
	refresh_groups: { options: Record<string, never> }
	connect: { options: Record<string, never> }
	disconnect: { options: Record<string, never> }
	logout: { options: Record<string, never> }
}

export function UpdateActions(self: ModuleInstance): void {
	const recipient = recipientOption(self.groups)

	self.setActionDefinitions({
		send_message: {
			name: 'Send message',
			options: [
				recipient,
				{
					id: 'message',
					type: 'textinput',
					label: 'Message',
					default: '',
					useVariables: true,
					multiline: true,
				},
			],
			callback: async (event) => {
				await self.sendMessage(event.options.recipient, event.options.message)
			},
		},

		send_image: {
			name: 'Send image',
			options: [
				recipient,
				{
					id: 'source',
					type: 'textinput',
					label: 'Image',
					tooltip:
						'An https:// URL, or the path to a file on the machine Companion runs on. JPEG, PNG, GIF and WebP, up to 16 MB.',
					default: '',
					useVariables: true,
				},
				{
					id: 'caption',
					type: 'textinput',
					label: 'Caption',
					tooltip: 'Optional text shown underneath the image.',
					default: '',
					useVariables: true,
					multiline: true,
				},
			],
			callback: async (event) => {
				await self.sendImage(event.options.recipient, event.options.source, event.options.caption)
			},
		},

		send_document: {
			name: 'Send document',
			options: [
				recipient,
				{
					id: 'source',
					type: 'textinput',
					label: 'Document',
					tooltip: 'An https:// URL, or the path to a file on the machine Companion runs on. Any file type.',
					default: '',
					useVariables: true,
				},
				{
					id: 'filename',
					type: 'textinput',
					label: 'File name',
					tooltip: 'The name the recipient sees. Leave empty to use the name from the URL or path.',
					default: '',
					useVariables: true,
				},
				{
					id: 'caption',
					type: 'textinput',
					label: 'Caption',
					tooltip: 'Optional text shown with the document.',
					default: '',
					useVariables: true,
					multiline: true,
				},
			],
			callback: async (event) => {
				await self.sendDocument(
					event.options.recipient,
					event.options.source,
					event.options.filename,
					event.options.caption,
				)
			},
		},

		refresh_groups: {
			name: 'Refresh the group list',
			options: [],
			callback: async () => {
				await self.refreshGroups()
			},
		},

		connect: {
			name: 'Connect',
			options: [],
			callback: async () => {
				self.connect()
			},
		},

		disconnect: {
			name: 'Disconnect',
			options: [],
			callback: async () => {
				await self.disconnect()
			},
		},

		logout: {
			name: 'Log out and unlink this device',
			options: [],
			callback: async () => {
				await self.logout()
			},
		},
	})
}

/**
 * The recipient field, shared by every sending action.
 *
 * A group is addressed by an id nobody can type from memory, so the groups the
 * account belongs to are offered as a list. Everything else is typed: the field
 * accepts a custom value, which is where a phone number goes.
 *
 * The list is empty until a connection has reported it, which is why the field
 * still has to accept typed values even when groups are the usual case.
 */
function recipientOption(groups: readonly WhatsAppGroup[]): CompanionInputFieldDropdown<'recipient'> {
	return {
		id: 'recipient',
		type: 'dropdown',
		label: 'Recipient',
		tooltip:
			'A group, or a phone number in international format. Groups appear once the connection is online; ' +
			'for one created later, run the "Refresh the group list" action. ' +
			'Leave it on the default to use the recipient from the connection config.',
		default: '',
		choices: [
			{ id: '', label: 'Default recipient (from the connection config)' },
			...groups.map((group) => ({ id: group.id, label: group.subject })),
		],
		allowCustom: true,
		minChoicesForSearch: 5,
	}
}
