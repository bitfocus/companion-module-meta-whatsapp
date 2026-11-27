import { InstanceBase, InstanceStatus, type SomeCompanionConfigField } from '@companion-module/base'
import { UpdateActions, type ActionsSchema } from './actions.js'
import { GetConfigFields, type ModuleConfig, type ModuleSecrets } from './config.js'
import { UpdateFeedbacks, type FeedbacksSchema } from './feedbacks.js'
import { UpdatePresets } from './presets.js'
import { UpgradeScripts } from './upgrades.js'
import { InitialVariableValues, UpdateVariableDefinitions, type VariablesSchema } from './variables.js'
import { WhatsAppClient, type ConnectionPhase, type LogLevel, type WhatsAppGroup } from './whatsapp/client.js'
import { toInternationalDigits } from './whatsapp/jid.js'

export { UpgradeScripts }

export type ModuleSchema = {
	config: ModuleConfig
	secrets: ModuleSecrets
	actions: ActionsSchema
	feedbacks: FeedbacksSchema
	variables: VariablesSchema
}

/** How each connection phase is reported in the Companion connections list. */
const PHASE_STATUS: Record<ConnectionPhase, InstanceStatus> = {
	offline: InstanceStatus.Disconnected,
	connecting: InstanceStatus.Connecting,
	// Pairing is not a misconfiguration: the connection is simply not authenticated yet.
	pairing: InstanceStatus.AuthenticationFailure,
	online: InstanceStatus.Ok,
}

export default class ModuleInstance extends InstanceBase<ModuleSchema> {
	#config: ModuleConfig = { phoneNumber: '', defaultRecipient: '', autoConnect: false }
	#client: WhatsAppClient | undefined
	#messagesSent = 0
	#groups: WhatsAppGroup[] = []

	constructor(internal: unknown) {
		super(internal)
	}

	get connectionPhase(): ConnectionPhase {
		return this.#client?.phase ?? 'offline'
	}

	/** The groups offered as recipients. Empty until a connection reports them. */
	get groups(): readonly WhatsAppGroup[] {
		return this.#groups
	}

	// --- Companion lifecycle ------------------------------------------------

	async init(config: ModuleConfig, _isFirstInit: boolean, secrets: ModuleSecrets): Promise<void> {
		this.#config = config

		UpdateActions(this)
		UpdateFeedbacks(this)
		UpdatePresets(this)
		UpdateVariableDefinitions(this)
		this.setVariableValues(InitialVariableValues())

		this.#startClient(secrets.authState)
	}

	async destroy(): Promise<void> {
		await this.#stopClient()
	}

	/**
	 * Rebuilds the client, because the phone number it was created with may have
	 * changed. Credentials are left alone: they belong to the account, not to the
	 * other settings.
	 */
	async configUpdated(config: ModuleConfig, secrets: ModuleSecrets): Promise<void> {
		this.#config = config

		await this.#stopClient()
		// The groups belonged to the connection that was just dropped.
		this.#setGroups([])
		this.#startClient(secrets.authState)
	}

	getConfigFields(): SomeCompanionConfigField[] {
		return GetConfigFields()
	}

	// --- actions ------------------------------------------------------------

	connect(): void {
		const client = this.#requireClient()
		if (client) client.connect()
	}

	async disconnect(): Promise<void> {
		await this.#client?.disconnect()
	}

	async logout(): Promise<void> {
		await this.#client?.logout()
	}

	/**
	 * Re-reads the groups offered as recipients.
	 *
	 * A failure is logged rather than thrown: a button press that cannot reach
	 * WhatsApp should leave a trace the operator can read.
	 */
	async refreshGroups(): Promise<void> {
		const client = this.#requireClient()
		if (!client) return

		try {
			await client.refreshGroups()
		} catch (error) {
			const reason = error instanceof Error ? error.message : String(error)
			this.log('error', `Could not refresh the group list: ${reason}`)
		}
	}

	async sendMessage(recipient: string, message: string): Promise<void> {
		await this.#send(recipient, async (client, target) => {
			await client.sendText(target, message)
		})
	}

	/** Sends an image from a URL or a path on the Companion machine. */
	async sendImage(recipient: string, source: string, caption: string): Promise<void> {
		await this.#send(recipient, async (client, target) => {
			await client.sendImage(target, source, caption)
		})
	}

	/** Sends a document from a URL or a path on the Companion machine. */
	async sendDocument(recipient: string, source: string, fileName: string, caption: string): Promise<void> {
		await this.#send(recipient, async (client, target) => {
			await client.sendDocument(target, source, fileName, caption)
		})
	}

	/**
	 * Resolves the recipient, performs a send and reports the outcome through the
	 * log and the variables.
	 *
	 * Failures are not re-thrown: a button press that cannot be delivered should
	 * leave a trace the operator can read, not an unhandled rejection.
	 */
	async #send(recipient: string, send: (client: WhatsAppClient, target: string) => Promise<void>): Promise<void> {
		const client = this.#requireClient()
		if (!client) return

		const target = recipient.trim() || this.#config.defaultRecipient.trim()
		if (!target) {
			this.#reportSendFailure('No recipient given, and no default recipient configured')
			return
		}

		try {
			await send(client, target)
			this.#messagesSent += 1
			this.setVariableValues({ messages_sent: this.#messagesSent, last_error: '' })
		} catch (error) {
			this.#reportSendFailure(error instanceof Error ? error.message : String(error))
		}
	}

	// --- client wiring ------------------------------------------------------

	#startClient(serializedAuth: string | undefined): void {
		const phoneNumber = this.#readOwnNumber()
		if (!phoneNumber) return

		this.#client = new WhatsAppClient({
			phoneNumber,
			serializedAuth,
			events: {
				onPhaseChange: (phase, detail) => this.#handlePhaseChange(phase, detail),
				onGroupsChanged: (groups) => this.#setGroups(groups),
				onPairingCode: (code) => this.#handlePairingCode(code),
				onCredentialsChanged: (serialized) => this.saveConfig(undefined, { authState: serialized }),
				onSessionReset: () => this.saveConfig(undefined, {}),
				onLog: (level: LogLevel, message: string) => this.log(level, message),
			},
		})

		if (this.#config.autoConnect) this.#client.connect()
		else this.updateStatus(InstanceStatus.Disconnected, 'Waiting for a Connect action')
	}

	/**
	 * Validates the configured phone number and reduces it to the digits WhatsApp
	 * expects, or reports a configuration error and returns undefined.
	 *
	 * Pairing sends this number to WhatsApp as an address. A number that still has
	 * its `+` or its spaces produces a malformed address, which WhatsApp answers by
	 * closing the connection — so it has to be rejected here, where the user can see
	 * why, rather than becoming an endless reconnect.
	 */
	#readOwnNumber(): string | undefined {
		if (!this.#config.phoneNumber.trim()) {
			this.updateStatus(InstanceStatus.BadConfig, 'Enter the phone number of the WhatsApp account')
			return undefined
		}

		try {
			return toInternationalDigits(this.#config.phoneNumber)
		} catch (error) {
			const reason = error instanceof Error ? error.message : String(error)
			this.updateStatus(InstanceStatus.BadConfig, reason)
			this.log('error', reason)
			return undefined
		}
	}

	async #stopClient(): Promise<void> {
		const client = this.#client
		this.#client = undefined
		await client?.disconnect()
	}

	#handlePhaseChange(phase: ConnectionPhase, detail: string): void {
		this.updateStatus(PHASE_STATUS[phase], detail)
		this.setVariableValues({
			connection_phase: phase,
			connection_detail: detail,
			own_number: this.#client?.ownJid ?? '',
			// The code is only meaningful while pairing is in progress.
			...(phase === 'pairing' ? {} : { pairing_code: '' }),
		})
		this.checkFeedbacks('connection_phase')
	}

	/**
	 * Replaces the groups offered as recipients.
	 *
	 * The actions are rebuilt, because the group list is part of their option
	 * definitions and Companion reads those once per registration.
	 */
	#setGroups(groups: WhatsAppGroup[]): void {
		this.#groups = groups
		UpdateActions(this)
	}

	#handlePairingCode(code: string): void {
		this.setVariableValues({ pairing_code: code })
		this.log(
			'info',
			`Pairing code: ${code} — enter it in WhatsApp under Settings, Linked devices, Link with phone number`,
		)
	}

	/** Reports a client that was never built, which only happens on a bad config. */
	#requireClient(): WhatsAppClient | undefined {
		if (!this.#client) {
			this.log('error', 'No WhatsApp connection configured. Set the phone number in the connection config.')
		}
		return this.#client
	}

	#reportSendFailure(reason: string): void {
		this.log('error', `Send failed: ${reason}`)
		this.setVariableValues({ last_error: reason })
	}
}
