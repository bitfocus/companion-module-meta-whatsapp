import type ModuleInstance from './main.js'

/** The actions this module offers, and the options each one takes. */
export type ActionsSchema = {
	send_message: {
		options: {
			recipient: string
			message: string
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
