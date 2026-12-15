import { InstanceBase, InstanceStatus, type SomeCompanionConfigField } from '@companion-module/base'
import { UpdateActions, type ActionsSchema } from './actions.js'
import {
	DEFAULT_REPEAT_WINDOW_SECONDS,
	GetConfigFields,
	repeatWindowMs,
	type ModuleConfig,
	type ModuleSecrets,
} from './config.js'
import { UpdateFeedbacks, type FeedbacksSchema } from './feedbacks.js'
import { UpdatePresets } from './presets.js'
import { RepeatGuard } from './repeat-guard.js'
import { UpgradeScripts } from './upgrades.js'
import { InitialVariableValues, UpdateVariableDefinitions, type VariablesSchema } from './variables.js'
import {
	WhatsAppClient,
	type ConnectionPhase,
	type IncomingMessage,
	type LogLevel,
	type WhatsAppGroup,
} from './whatsapp/client.js'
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
	#config: ModuleConfig = {
		phoneNumber: '',
		defaultRecipient: '',
		autoConnect: false,
		repeatWindowSeconds: DEFAULT_REPEAT_WINDOW_SECONDS,
	}
	#client: WhatsAppClient | undefined
	#messagesSent = 0
	#messagesReceived = 0
	#groups: WhatsAppGroup[] = []
	readonly #repeats = new RepeatGuard()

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
		await this.#send(recipient, ['text', message], async (client, target) => {
			await client.sendText(target, message)
		})
	}

	async sendImage(recipient: string, source: string, caption: string): Promise<void> {
		await this.#send(recipient, ['image', source, caption], async (client, target) => {
			await client.sendImage(target, source, caption)
		})
	}

	async sendDocument(recipient: string, source: string, fileName: string, caption: string): Promise<void> {
		await this.#send(recipient, ['document', source, fileName, caption], async (client, target) => {
			await client.sendDocument(target, source, fileName, caption)
		})
	}

	/**
	 * Failures are logged rather than re-thrown, so a button press that cannot be
	 * delivered leaves a trace instead of an unhandled rejection. `content` is the
	 * parts that make a send distinct, which is how a double press is recognised.
	 */
	async #send(
		recipient: string,
		content: string[],
		send: (client: WhatsAppClient, target: string) => Promise<void>,
	): Promise<void> {
		const client = this.#requireClient()
		if (!client) return

		const target = recipient.trim() || this.#config.defaultRecipient.trim()
		if (!target) {
			this.#reportSendFailure('No recipient given, and no default recipient configured')
			return
		}

		// A separator that cannot occur in any part, so two sends cannot collide.
		const key = [target, ...content].join('\u0000')
		if (this.#repeats.isRepeat(key, repeatWindowMs(this.#config))) {
			this.log('warn', 'Skipped an identical message sent moments ago. Change the repeat window in the config.')
			return
		}
		this.#repeats.record(key)

		try {
			await send(client, target)
			this.#messagesSent += 1
			this.setVariableValues({ messages_sent: this.#messagesSent, last_error: '' })
		} catch (error) {
			// Nothing was delivered, so an immediate retry is not a repeat.
			this.#repeats.forget()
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
				onMessageReceived: (message) => this.#handleIncoming(message),
				onCredentialsChanged: (serialized) => this.saveConfig(undefined, { authState: serialized }),
				onSessionReset: () => this.saveConfig(undefined, {}),
				onLog: (level: LogLevel, message: string) => this.log(level, message),
			},
		})

		if (this.#config.autoConnect) this.#client.connect()
		else this.updateStatus(InstanceStatus.Disconnected, 'Waiting for a Connect action')
	}

	/**
	 * Pairing sends this number to WhatsApp as an address, so a `+` or a space in it
	 * means a closed connection. Rejected here, where the user can see why, rather
	 * than becoming an endless reconnect.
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

	/** The actions are rebuilt because the group list is part of their options. */
	#setGroups(groups: WhatsAppGroup[]): void {
		this.#groups = groups
		UpdateActions(this)
	}

	/**
	 * Every variable is written on every message, so `messages_received` is the one
	 * to build a trigger on: the others keep their value when the same text arrives
	 * twice, and a trigger on an unchanged variable does not fire.
	 */
	#handleIncoming(message: IncomingMessage): void {
		this.#messagesReceived += 1
		this.setVariableValues({
			last_message_from: message.from,
			// Senders do not always set a name, and a group created since the last group
			// list has none here either. The number and the id are always known, so they
			// stand in rather than leaving a button blank.
			last_message_from_name: message.fromName || message.from,
			last_message_text: message.text,
			last_message_group: message.group ?? '',
			last_message_group_name: this.#groupName(message.group) || message.group || '',
			last_message_type: message.kind,
			last_message_at: formatTimestamp(message.at),
			messages_received: this.#messagesReceived,
		})
	}

	/**
	 * The list is read on every connect, so this only comes up empty for a group
	 * created since then. The Refresh groups action fetches it again.
	 */
	#groupName(id: string | undefined): string {
		if (!id) return ''

		return this.#groups.find((group) => group.id === id)?.subject ?? ''
	}

	#handlePairingCode(code: string): void {
		this.setVariableValues({ pairing_code: code })
		this.log(
			'info',
			`Pairing code: ${code} — enter it in WhatsApp under Settings, Linked devices, Link with phone number`,
		)
	}

	/** A missing client only happens on a bad config. */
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

/** Local time as `2026-12-15 14:32:05`, which stays readable on a button. */
function formatTimestamp(at: Date): string {
	const pad = (value: number): string => String(value).padStart(2, '0')

	return (
		`${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ` +
		`${pad(at.getHours())}:${pad(at.getMinutes())}:${pad(at.getSeconds())}`
	)
}
