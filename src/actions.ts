import type ModuleInstance from './main.js'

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
	connect: { options: Record<string, never> }
	disconnect: { options: Record<string, never> }
	logout: { options: Record<string, never> }
}

export function UpdateActions(self: ModuleInstance): void {
	self.setActionDefinitions({
		send_message: {
			name: 'Send message',
			options: [
				{
					id: 'recipient',
					type: 'textinput',
					label: 'Recipient',
					tooltip:
						'Phone number in international format. Leave empty to use the default recipient from the connection config.',
					default: '',
					useVariables: true,
				},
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
				{
					id: 'recipient',
					type: 'textinput',
					label: 'Recipient',
					tooltip:
						'Phone number in international format. Leave empty to use the default recipient from the connection config.',
					default: '',
					useVariables: true,
				},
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
