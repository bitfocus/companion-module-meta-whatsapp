import type ModuleInstance from './main.js'

/** The variables this module publishes, and the type of each value. */
export type VariablesSchema = {
	/** Machine readable phase: offline, connecting, pairing or online. */
	connection_phase: string
	/** One line of context for the current phase, suitable for a button. */
	connection_detail: string
	/** The code to type into WhatsApp while pairing. Empty once paired. */
	pairing_code: string
	/** The JID of the logged in account, empty while offline. */
	own_number: string
	/** Messages successfully handed to WhatsApp since the connection started. */
	messages_sent: number
	/** The most recent send failure, empty if nothing has failed yet. */
	last_error: string
}

export function UpdateVariableDefinitions(self: ModuleInstance): void {
	self.setVariableDefinitions({
		connection_phase: { name: 'Connection phase' },
		connection_detail: { name: 'Connection detail' },
		pairing_code: { name: 'Pairing code' },
		own_number: { name: 'Own number' },
		messages_sent: { name: 'Messages sent' },
		last_error: { name: 'Last error' },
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
	}
}
