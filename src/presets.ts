import { combineRgb } from '@companion-module/base'
import type { CompanionPresetDefinitions, CompanionPresetSection } from '@companion-module/base'
import type ModuleInstance from './main.js'
import type { ModuleSchema } from './main.js'

const WHITE = combineRgb(255, 255, 255)
const BLACK = combineRgb(0, 0, 0)
const GREEN = combineRgb(0, 128, 0)
const AMBER = combineRgb(180, 110, 0)

/**
 * Ready-made buttons.
 *
 * The send preset ships with empty fields on purpose: a recipient and a message
 * text are specific to each installation, so the preset supplies the layout and
 * the user fills in the two values.
 */
export function UpdatePresets(self: ModuleInstance): void {
	const structure: CompanionPresetSection[] = [
		{
			id: 'messaging',
			name: 'Messaging',
			definitions: [
				{
					id: 'messaging_basics',
					type: 'simple',
					name: 'Send',
					description: 'Send a message, an image or a document. Fill in the fields after placing the button.',
					presets: ['send_message', 'send_image', 'send_document'],
				},
			],
		},
		{
			id: 'connection',
			name: 'Connection',
			definitions: [
				{
					id: 'connection_basics',
					type: 'simple',
					name: 'Status and control',
					description: 'Show the connection phase, and connect on demand.',
					presets: ['status', 'connect'],
				},
			],
		},
	]

	const presets: CompanionPresetDefinitions<ModuleSchema> = {
		send_message: {
			type: 'simple',
			name: 'Send message',
			notes: 'Open the action on this button and enter the recipient and the message text.',
			style: {
				text: 'Send\nWhatsApp',
				size: '14',
				color: WHITE,
				bgcolor: BLACK,
			},
			steps: [
				{
					down: [{ actionId: 'send_message', options: { recipient: '', message: '' } }],
					up: [],
				},
			],
			feedbacks: [],
		},

		send_image: {
			type: 'simple',
			name: 'Send image',
			notes: 'Open the action on this button and enter the recipient and the image URL or file path.',
			style: {
				text: 'Send\nImage',
				size: '14',
				color: WHITE,
				bgcolor: BLACK,
			},
			steps: [
				{
					down: [{ actionId: 'send_image', options: { recipient: '', source: '', caption: '' } }],
					up: [],
				},
			],
			feedbacks: [],
		},

		send_document: {
			type: 'simple',
			name: 'Send document',
			notes: 'Open the action on this button and enter the recipient and the document URL or file path.',
			style: {
				text: 'Send\nFile',
				size: '14',
				color: WHITE,
				bgcolor: BLACK,
			},
			steps: [
				{
					down: [{ actionId: 'send_document', options: { recipient: '', source: '', filename: '', caption: '' } }],
					up: [],
				},
			],
			feedbacks: [],
		},

		status: {
			type: 'simple',
			name: 'Connection status',
			style: {
				text: 'WA\n$(whatsapp-multidevice:connection_phase)',
				size: '14',
				color: WHITE,
				bgcolor: BLACK,
			},
			steps: [{ down: [], up: [] }],
			feedbacks: [
				{
					feedbackId: 'connection_phase',
					options: { phase: 'online' },
					style: { bgcolor: GREEN, color: WHITE },
				},
				{
					feedbackId: 'connection_phase',
					options: { phase: 'pairing' },
					style: { bgcolor: AMBER, color: WHITE },
				},
			],
		},

		connect: {
			type: 'simple',
			name: 'Connect',
			style: {
				text: 'WA\nConnect',
				size: '14',
				color: WHITE,
				bgcolor: BLACK,
			},
			steps: [
				{
					down: [{ actionId: 'connect', options: {} }],
					up: [],
				},
			],
			feedbacks: [
				{
					feedbackId: 'connection_phase',
					options: { phase: 'online' },
					style: { bgcolor: GREEN, color: WHITE },
				},
			],
		},
	}

	self.setPresetDefinitions(structure, presets)
}
