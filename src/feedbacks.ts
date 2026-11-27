import { combineRgb } from '@companion-module/base'
import type ModuleInstance from './main.js'
import type { ConnectionPhase } from './whatsapp/client.js'

/** The feedbacks this module offers, and the options each one takes. */
export type FeedbacksSchema = {
	connection_phase: {
		type: 'boolean'
		options: {
			phase: ConnectionPhase
		}
	}
}

export function UpdateFeedbacks(self: ModuleInstance): void {
	self.setFeedbackDefinitions({
		connection_phase: {
			name: 'Connection is in phase',
			type: 'boolean',
			defaultStyle: {
				bgcolor: combineRgb(0, 128, 0),
				color: combineRgb(255, 255, 255),
			},
			options: [
				{
					id: 'phase',
					type: 'dropdown',
					label: 'Phase',
					default: 'online',
					choices: [
						{ id: 'online', label: 'Online, ready to send' },
						{ id: 'pairing', label: 'Waiting for pairing code' },
						{ id: 'connecting', label: 'Connecting' },
						{ id: 'offline', label: 'Offline' },
					],
				},
			],
			callback: (feedback) => self.connectionPhase === feedback.options.phase,
		},
	})
}
