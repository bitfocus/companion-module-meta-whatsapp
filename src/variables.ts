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
