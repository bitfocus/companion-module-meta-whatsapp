import makeWASocket, { Browsers, DisconnectReason, fetchLatestWaWebVersion } from 'baileys'
import type { WABrowserDescription, WASocket, WAVersion } from 'baileys'
import { createAuthStore, type AuthStore } from './auth-state.js'
import { prepareDocument } from './document.js'
import { describeImage, loadImage, type ImageDescription } from './image.js'
import { describeIncoming, type IncomingMessage } from './incoming.js'
import { jidToDigits, toRecipientJid } from './jid.js'
import { createBaileysLogger, type LogLevel } from './log.js'

export type { IncomingMessage, LogLevel }

// WhatsApp refuses browser descriptors it does not recognise, so this uses one
// Baileys ships rather than an invented name.
const LINKED_DEVICE: WABrowserDescription = Browsers.ubuntu('Chrome')

// Credential writes are frequent; collect them before handing them to Companion.
const PERSIST_DELAY_MS = 1_000

const RECONNECT_BASE_DELAY_MS = 2_000
const RECONNECT_MAX_DELAY_MS = 60_000
const VERSION_FETCH_TIMEOUT_MS = 10_000

export type ConnectionPhase = 'offline' | 'connecting' | 'pairing' | 'online'

export interface WhatsAppGroup {
	id: string
	subject: string
}

export interface WhatsAppClientEvents {
	onPhaseChange(phase: ConnectionPhase, detail: string): void
	onGroupsChanged(groups: WhatsAppGroup[]): void
	onPairingCode(code: string): void
	onMessageReceived(message: IncomingMessage): void
	onCredentialsChanged(serialized: string): void
	/** The session ended for good; stored credentials are now worthless. */
	onSessionReset(): void
	onLog(level: LogLevel, message: string): void
}

export interface WhatsAppClientOptions {
	/** Bare international digits, no `+` and no separators: see `toInternationalDigits`. */
	phoneNumber: string
	serializedAuth: string | undefined
	events: WhatsAppClientEvents
}

/** Wraps Baileys so that the rest of the module never touches it directly. */
export class WhatsAppClient {
	readonly #events: WhatsAppClientEvents
	readonly #phoneNumber: string

	#auth: AuthStore
	#socket: WASocket | undefined
	#phase: ConnectionPhase = 'offline'

	/** Set while shutting down, so the close handler does not reconnect. */
	#stopping = false
	/** Set while opening, because opening awaits a network read. */
	#opening = false
	#reconnectAttempt = 0
	#reconnectTimer: NodeJS.Timeout | undefined
	#persistTimer: NodeJS.Timeout | undefined
	/** A code is requested once per socket, not once per QR refresh. */
	#pairingRequested = false
	#pairingCodeIssued = false

	constructor(options: WhatsAppClientOptions) {
		this.#events = options.events
		this.#phoneNumber = options.phoneNumber
		this.#auth = this.#createAuthStore(options.serializedAuth)
		this.#discardForeignSession()
	}

	/**
	 * Drops credentials belonging to another number, either because the configured
	 * number changed or because an older version stored it unnormalised. Both leave
	 * an address WhatsApp refuses, so a fresh pairing is the only way forward.
	 */
	#discardForeignSession(): void {
		const storedJid = this.#auth.state.creds.me?.id
		if (!storedJid || jidToDigits(storedJid) === this.#phoneNumber) return

		this.#events.onLog(
			'warn',
			`Stored credentials belong to ${storedJid}, not to ${this.#phoneNumber}. Discarding them; the device has to be paired again.`,
		)
		this.#auth = this.#createAuthStore(undefined)
	}

	get phase(): ConnectionPhase {
		return this.#phase
	}

	/** The account's own JID once logged in, otherwise undefined. */
	get ownJid(): string | undefined {
		return this.#auth.state.creds.me?.id
	}

	connect(): void {
		// Reset even while opening, which takes back a disconnect() made in the meantime.
		this.#stopping = false
		if (this.#socket) return

		this.#clearReconnectTimer()
		if (this.#opening) this.#setPhase('connecting', 'Connecting')
		else void this.#openSocket()
	}

	/** Closes the connection but keeps the credentials, so `connect()` can resume. */
	async disconnect(): Promise<void> {
		this.#stopping = true
		this.#clearReconnectTimer()
		this.#flushCredentials()

		const socket = this.#socket
		this.#socket = undefined
		// Before the await, so it cannot overwrite the phase of a connect() made meanwhile.
		this.#setPhase('offline', 'Disconnected')
		if (socket) await endQuietly(socket)
	}

	/** Unlinks the device and discards the credentials; the next connect pairs again. */
	async logout(): Promise<void> {
		this.#stopping = true
		this.#clearReconnectTimer()
		this.#clearPersistTimer()

		const socket = this.#socket
		this.#socket = undefined
		if (socket) {
			try {
				await socket.logout()
			} catch (error) {
				this.#events.onLog('warn', 'Logout request failed, dropping the session anyway: ' + describe(error))
			}
		}

		this.#resetSession('Logged out')
	}

	async sendText(recipient: string, text: string): Promise<void> {
		if (!text.trim()) throw new Error('Refusing to send an empty message')

		await this.#requireOnlineSocket().sendMessage(toRecipientJid(recipient), { text })
	}

	async sendImage(recipient: string, source: string, caption: string): Promise<void> {
		const socket = this.#requireOnlineSocket()
		const { bytes, mimetype } = await loadImage(source)

		await socket.sendMessage(toRecipientJid(recipient), {
			image: bytes,
			mimetype,
			...(caption.trim() ? { caption } : {}),
			...(await this.#describeImageOrWarn(bytes, source)),
		})
	}

	/** The file is streamed, so its size is limited by WhatsApp rather than by Companion. */
	async sendDocument(recipient: string, source: string, fileName: string, caption: string): Promise<void> {
		const socket = this.#requireOnlineSocket()
		const document = await prepareDocument(source, fileName)

		await socket.sendMessage(toRecipientJid(recipient), {
			document: { url: document.url },
			mimetype: document.mimetype,
			fileName: document.fileName,
			...(caption.trim() ? { caption } : {}),
		})
	}

	/** For a group created after the connection opened; the list is read on every connect. */
	async refreshGroups(): Promise<void> {
		this.#requireOnlineSocket()
		await this.#loadGroups()
	}

	#requireOnlineSocket(): WASocket {
		if (!this.#socket || this.#phase !== 'online') {
			throw new Error('Not connected to WhatsApp (currently ' + this.#phase + ')')
		}
		return this.#socket
	}

	/** A missing preview only costs the recipient a placeholder, so it must not fail the send. */
	async #describeImageOrWarn(bytes: Buffer, source: string): Promise<Partial<ImageDescription>> {
		try {
			return await describeImage(bytes)
		} catch (error) {
			this.#events.onLog(
				'warn',
				`Could not build a preview for "${source}": ${describe(error)}. Sending the image without one.`,
			)
			return {}
		}
	}

	// --- socket lifecycle ---------------------------------------------------

	async #openSocket(): Promise<void> {
		this.#pairingRequested = false
		this.#opening = true
		this.#setPhase('connecting', 'Connecting')

		try {
			const version = await this.#webVersion()
			// disconnect() can be called while the version is being read.
			if (this.#stopping) return

			const socket = makeWASocket({
				auth: this.#auth.state,
				browser: LINKED_DEVICE,
				logger: createBaileysLogger((level, message) => this.#events.onLog(level, message)),
				markOnlineOnConnect: false,
				syncFullHistory: false,
				version,
			})
			this.#socket = socket

			socket.ev.on('creds.update', () => this.#schedulePersist())
			socket.ev.on('connection.update', (update) => {
				// A socket reports its close late, when a new one may already be in place.
				if (this.#socket !== socket) return

				if (update.qr) this.#requestPairingCode()
				if (update.connection === 'open') this.#handleOpened()
				if (update.connection === 'close') this.#handleClosed(update.lastDisconnect?.error)
			})
			socket.ev.on('messages.upsert', ({ messages, type }) => {
				// `append` is the history being filled in, not something that just arrived.
				if (type !== 'notify') return

				for (const message of messages) {
					const incoming = describeIncoming(message)
					if (incoming) this.#events.onMessageReceived(incoming)
				}
			})
		} finally {
			this.#opening = false
		}
	}

	/**
	 * WhatsApp closes the connection with status 405, before any pairing code, if
	 * the announced version is outdated. The constant Baileys ships goes stale
	 * within weeks of a release, so the live version is read on every connect.
	 * The read cannot throw; Baileys falls back to its own constant.
	 */
	async #webVersion(): Promise<WAVersion> {
		const { version, isLatest, error } = await fetchLatestWaWebVersion({
			signal: AbortSignal.timeout(VERSION_FETCH_TIMEOUT_MS),
		})

		if (isLatest) {
			this.#events.onLog('debug', `Announcing WhatsApp Web version ${version.join('.')}`)
		} else {
			this.#events.onLog(
				'warn',
				`Could not read the current WhatsApp Web version (${describe(error)}). Falling back to ` +
					`${version.join('.')}, which WhatsApp is likely to refuse with status 405.`,
			)
		}

		return version
	}

	#handleOpened(): void {
		this.#reconnectAttempt = 0
		this.#schedulePersist()
		this.#setPhase('online', 'Connected as ' + (this.ownJid ?? 'unknown'))
		void this.#loadGroups()
	}

	/** Groups are addressed by an id only WhatsApp knows, so the list has to be fetched. */
	async #loadGroups(): Promise<void> {
		const socket = this.#socket
		if (!socket) return

		try {
			const groups = Object.values(await socket.groupFetchAllParticipating())
				.map((group) => ({ id: group.id, subject: group.subject || group.id }))
				.sort((left, right) => left.subject.localeCompare(right.subject))

			this.#events.onLog('info', `${groups.length} group(s) available as recipients`)
			this.#events.onGroupsChanged(groups)
		} catch (error) {
			this.#events.onLog('warn', 'Could not list the groups: ' + describe(error))
		}
	}

	#handleClosed(error: unknown): void {
		this.#socket = undefined
		if (this.#stopping) return

		const status = disconnectStatusCode(error)

		// In the log as well as the status line, which the next reconnect overwrites.
		this.#events.onLog('warn', `Connection closed${describeStatus(status)}: ${describe(error)}`)

		if (status === DisconnectReason.loggedOut) {
			this.#resetSession('WhatsApp ended the session. Pair the device again.')
			return
		}

		this.#scheduleReconnect(describe(error))
	}

	#scheduleReconnect(reason: string): void {
		const delay = Math.min(RECONNECT_BASE_DELAY_MS * 2 ** this.#reconnectAttempt, RECONNECT_MAX_DELAY_MS)
		this.#reconnectAttempt += 1

		this.#setPhase('connecting', 'Reconnecting in ' + Math.round(delay / 1000) + 's: ' + reason)
		this.#clearReconnectTimer()
		this.#reconnectTimer = setTimeout(() => {
			this.#reconnectTimer = undefined
			if (!this.#stopping) void this.#openSocket()
		}, delay)
	}

	/** A code rather than a QR, because eight characters fit a Companion variable. */
	#requestPairingCode(): void {
		if (this.#pairingRequested || this.#auth.state.creds.registered) return

		const socket = this.#socket
		if (!socket) return

		this.#pairingRequested = true
		socket
			.requestPairingCode(this.#phoneNumber)
			.then((code) => {
				// Each socket gets its own code and the previous one stops working.
				if (this.#pairingCodeIssued) {
					this.#events.onLog('warn', 'The connection restarted, so the earlier pairing code is void. Use the new one.')
				}
				this.#pairingCodeIssued = true

				this.#setPhase('pairing', 'Waiting for the pairing code to be entered')
				this.#events.onPairingCode(code)
			})
			.catch((error: unknown) => {
				this.#pairingRequested = false
				this.#events.onLog('error', 'Could not request a pairing code: ' + describe(error))
			})
	}

	// --- credentials --------------------------------------------------------

	#createAuthStore(serialized: string | undefined): AuthStore {
		try {
			return createAuthStore(serialized, () => this.#schedulePersist())
		} catch (error) {
			this.#events.onLog('warn', describe(error) + '. Starting a new session.')
			return createAuthStore(undefined, () => this.#schedulePersist())
		}
	}

	#schedulePersist(): void {
		if (this.#persistTimer) return

		this.#persistTimer = setTimeout(() => {
			this.#persistTimer = undefined
			this.#events.onCredentialsChanged(this.#auth.serialize())
		}, PERSIST_DELAY_MS)
	}

	#flushCredentials(): void {
		if (!this.#persistTimer) return

		this.#clearPersistTimer()
		this.#events.onCredentialsChanged(this.#auth.serialize())
	}

	#resetSession(reason: string): void {
		this.#auth = this.#createAuthStore(undefined)
		this.#pairingRequested = false
		this.#pairingCodeIssued = false
		this.#setPhase('offline', reason)
		this.#events.onSessionReset()
	}

	// --- helpers ------------------------------------------------------------

	#setPhase(phase: ConnectionPhase, detail: string): void {
		this.#phase = phase
		this.#events.onPhaseChange(phase, detail)
	}

	#clearReconnectTimer(): void {
		if (this.#reconnectTimer) clearTimeout(this.#reconnectTimer)
		this.#reconnectTimer = undefined
	}

	#clearPersistTimer(): void {
		if (this.#persistTimer) clearTimeout(this.#persistTimer)
		this.#persistTimer = undefined
	}
}

/** Closing a socket that is already gone throws; that is not worth reporting. */
async function endQuietly(socket: WASocket): Promise<void> {
	try {
		await socket.end(undefined)
	} catch {
		// Already closed.
	}
}

/** Read structurally, which keeps `@hapi/boom` out of this module's dependencies. */
function disconnectStatusCode(error: unknown): number | undefined {
	const output = (error as { output?: { statusCode?: unknown } } | undefined)?.output
	return typeof output?.statusCode === 'number' ? output.statusCode : undefined
}

function describe(error: unknown): string {
	return error instanceof Error ? error.message : String(error)
}

/** The code and the name Baileys gives it, as ` (515 restartRequired)`. */
function describeStatus(status: number | undefined): string {
	if (status === undefined) return ''

	const name: string | undefined = DisconnectReason[status as DisconnectReason]

	return name ? ` (${status} ${name})` : ` (${status})`
}
