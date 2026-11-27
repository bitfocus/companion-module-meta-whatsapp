import makeWASocket, { Browsers, DisconnectReason } from 'baileys'
import type { WABrowserDescription, WASocket } from 'baileys'
import { createAuthStore, type AuthStore } from './auth-state.js'
import { prepareDocument } from './document.js'
import { describeImage, loadImage, type ImageDescription } from './image.js'
import { jidToDigits, toRecipientJid } from './jid.js'

/**
 * Wraps Baileys so that the rest of the module never touches it directly.
 *
 * Everything specific to the WhatsApp protocol lives here: the socket lifecycle,
 * reconnection, pairing and credential persistence. The module talks to this class
 * through {@link WhatsAppClientEvents}, so swapping the underlying library would
 * not reach into the Companion side of the code.
 */

/**
 * How the connection identifies itself while linking.
 *
 * WhatsApp derives the client type from the second entry and shows the pair as
 * "<browser> (<platform>)" during pairing. It refuses descriptors it does not
 * recognise, so this uses a combination Baileys ships itself rather than a
 * custom one — an invented platform name is a plausible cause of the phone
 * reporting that the device could not be added.
 */
const LINKED_DEVICE: WABrowserDescription = Browsers.ubuntu('Chrome')

/** Credential writes are frequent; collect them before handing them to Companion. */
const PERSIST_DELAY_MS = 1_000

const RECONNECT_BASE_DELAY_MS = 2_000
const RECONNECT_MAX_DELAY_MS = 60_000

export type ConnectionPhase =
	/** No socket. Either never started, or stopped on purpose. */
	| 'offline'
	/** A socket is being established. */
	| 'connecting'
	/** Waiting for the pairing code to be entered on the phone. */
	| 'pairing'
	/** Logged in and able to send. */
	| 'online'

/**
 * A group this account is a member of, as a recipient can be offered.
 *
 * The id cannot be derived from anything the user knows, so it has to come from
 * WhatsApp; the subject is what the user recognises the group by.
 */
export interface WhatsAppGroup {
	id: string
	subject: string
}

export interface WhatsAppClientEvents {
	/** The connection moved to a new phase. `detail` carries a short reason. */
	onPhaseChange(phase: ConnectionPhase, detail: string): void
	/** The groups this account can post to became known, or changed. */
	onGroupsChanged(groups: WhatsAppGroup[]): void
	/** A pairing code was issued and has to be typed into WhatsApp on the phone. */
	onPairingCode(code: string): void
	/** Credentials changed and should be persisted. */
	onCredentialsChanged(serialized: string): void
	/** The session ended for good. Stored credentials are now worthless. */
	onSessionReset(): void
	/** A message worth putting in the Companion log. */
	onLog(level: LogLevel, message: string): void
}

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

export interface WhatsAppClientOptions {
	/**
	 * The WhatsApp account's own number, as bare international digits with no `+`
	 * and no separators. Pairing sends it to WhatsApp as an address, so anything
	 * else produces a malformed address and a closed connection. Run it through
	 * `toInternationalDigits` before it gets here.
	 */
	phoneNumber: string
	/** Credentials from a previous session, if any. */
	serializedAuth: string | undefined
	events: WhatsAppClientEvents
}

export class WhatsAppClient {
	readonly #events: WhatsAppClientEvents
	readonly #phoneNumber: string

	#auth: AuthStore
	#socket: WASocket | undefined
	#phase: ConnectionPhase = 'offline'

	/** Set while a shutdown is in progress, so the close handler does not reconnect. */
	#stopping = false
	#reconnectAttempt = 0
	#reconnectTimer: NodeJS.Timeout | undefined
	#persistTimer: NodeJS.Timeout | undefined
	/** A pairing code is requested once per socket, not once per QR refresh. */
	#pairingRequested = false
	/** Whether any code has been issued yet, so a replacement can be announced. */
	#pairingCodeIssued = false

	constructor(options: WhatsAppClientOptions) {
		this.#events = options.events
		this.#phoneNumber = options.phoneNumber
		this.#auth = this.#createAuthStore(options.serializedAuth)
		this.#discardForeignSession()
	}

	/**
	 * Throws away stored credentials that do not belong to the configured number.
	 *
	 * This covers two cases. The configured number was changed, so the old session
	 * is for a different account. Or the credentials were written by a version of
	 * this module that stored the number unnormalised, which left an address
	 * WhatsApp refuses and a connection that could only ever fail. Either way the
	 * stored session is unusable and a fresh pairing is the only way forward.
	 *
	 * Nothing is persisted here: the replacement credentials are saved as soon as
	 * pairing produces them, which overwrites the stale ones.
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

	/** Opens the connection. Does nothing when a socket already exists. */
	connect(): void {
		if (this.#socket) return

		this.#stopping = false
		this.#openSocket()
	}

	/** Closes the connection but keeps the credentials, so `connect()` can resume. */
	async disconnect(): Promise<void> {
		this.#stopping = true
		this.#clearReconnectTimer()
		this.#flushCredentials()

		const socket = this.#socket
		this.#socket = undefined
		if (socket) await endQuietly(socket)

		this.#setPhase('offline', 'Disconnected')
	}

	/**
	 * Unlinks this device from the WhatsApp account and discards the credentials.
	 * The next `connect()` starts a fresh pairing.
	 */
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

	/**
	 * Sends a text message.
	 *
	 * @param recipient Phone number in international format, or a full JID.
	 * @throws Error if not connected, if the recipient is unusable, or if WhatsApp rejects the message.
	 */
	async sendText(recipient: string, text: string): Promise<void> {
		if (!text.trim()) throw new Error('Refusing to send an empty message')

		await this.#requireOnlineSocket().sendMessage(toRecipientJid(recipient), { text })
	}

	/**
	 * Sends an image, read from a URL or from a path on the Companion machine.
	 *
	 * A caption is optional. An image that cannot be read, or is not in a format
	 * WhatsApp accepts, fails the send; an image that merely cannot be decoded for
	 * its preview is still sent.
	 */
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

	/**
	 * Sends a document, read from a URL or from a path on the Companion machine.
	 *
	 * The file is streamed rather than held in memory, so its size is limited by
	 * what WhatsApp accepts rather than by Companion.
	 *
	 * @param fileName The name to show the recipient, or empty to use the one
	 * from the source.
	 */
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

	/**
	 * Re-reads the group list.
	 *
	 * The list is read whenever a connection opens, which covers the ordinary
	 * case. This exists for the group that was created after that, so the user
	 * does not have to drop a working connection to see it.
	 *
	 * @throws Error if not connected.
	 */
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

	/**
	 * The preview and dimensions, or nothing if the format cannot be decoded.
	 *
	 * A missing preview costs the recipient a placeholder until the image has
	 * downloaded. That is not worth failing a send over, so it is reported in the
	 * log and the image goes out without one.
	 */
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

	#openSocket(): void {
		this.#pairingRequested = false
		this.#setPhase('connecting', 'Connecting')

		const socket = makeWASocket({
			auth: this.#auth.state,
			browser: LINKED_DEVICE,
			logger: createBaileysLogger((level, message) => this.#events.onLog(level, message)),
			markOnlineOnConnect: false,
			syncFullHistory: false,
		})
		this.#socket = socket

		socket.ev.on('creds.update', () => this.#schedulePersist())
		socket.ev.on('connection.update', (update) => {
			if (update.qr) this.#requestPairingCode()
			if (update.connection === 'open') this.#handleOpened()
			if (update.connection === 'close') this.#handleClosed(update.lastDisconnect?.error)
		})
	}

	#handleOpened(): void {
		this.#reconnectAttempt = 0
		this.#schedulePersist()
		this.#setPhase('online', 'Connected as ' + (this.ownJid ?? 'unknown'))
		void this.#loadGroups()
	}

	/**
	 * Asks WhatsApp which groups this account belongs to.
	 *
	 * A group is addressed by an id that cannot be derived from anything the user
	 * knows, so this list is the only practical way to offer groups as recipients.
	 * It is not needed for sending, so a failure is reported and otherwise ignored.
	 */
	async #loadGroups(): Promise<void> {
		const socket = this.#socket
		if (!socket) return

		try {
			const groups = Object.values(await socket.groupFetchAllParticipating())
				// A group without a subject is shown by its id, which is at least
				// selectable. Dropping it would hide a chat the user may need.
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

		if (disconnectStatusCode(error) === DisconnectReason.loggedOut) {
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
			if (!this.#stopping) this.#openSocket()
		}, delay)
	}

	/**
	 * Asks WhatsApp for a pairing code.
	 *
	 * Baileys offers a QR code and a pairing code for linking a device. This module
	 * uses the pairing code, because an eight character string fits a Companion
	 * variable and a button, while a QR code would need an image pipeline.
	 */
	#requestPairingCode(): void {
		if (this.#pairingRequested || this.#auth.state.creds.registered) return

		const socket = this.#socket
		if (!socket) return

		this.#pairingRequested = true
		socket
			.requestPairingCode(this.#phoneNumber)
			.then((code) => {
				// Each socket gets its own code and the previous one stops working. If the
				// user is halfway through typing the old one, the phone will refuse it, so
				// say plainly that the code has moved on.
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
		// The socket was already closed.
	}
}

/**
 * Reads the HTTP-like status code Baileys attaches to disconnect errors.
 *
 * Baileys uses Boom errors, which carry `output.statusCode`. Reading it structurally
 * keeps the `@hapi/boom` package out of this module's dependencies.
 */
function disconnectStatusCode(error: unknown): number | undefined {
	const output = (error as { output?: { statusCode?: unknown } } | undefined)?.output
	return typeof output?.statusCode === 'number' ? output.statusCode : undefined
}

function describe(error: unknown): string {
	return error instanceof Error ? error.message : String(error)
}

type LogSink = (level: LogLevel, message: string) => void

/**
 * The shape Baileys expects for its logger. Declared here rather than imported,
 * because Baileys does not re-export its `ILogger` type from the package root.
 */
interface BaileysLogger {
	level: string
	child(bindings: Record<string, unknown>): BaileysLogger
	trace(obj: unknown, msg?: string): void
	debug(obj: unknown, msg?: string): void
	info(obj: unknown, msg?: string): void
	warn(obj: unknown, msg?: string): void
	error(obj: unknown, msg?: string): void
}

/**
 * Bridges the pino-style logger Baileys expects onto the Companion log.
 *
 * Trace and debug are dropped: they carry per-frame protocol detail and would
 * bury everything else. Info and warn are forwarded to the Companion debug log,
 * because that is where the account of a failed pairing lives, and only errors
 * are raised to a warning. Nothing from Baileys is reported as a module error,
 * since the module decides for itself what is fatal.
 */
function createBaileysLogger(sink: LogSink): BaileysLogger {
	const ignore = (): void => {}

	const logger: BaileysLogger = {
		level: 'info',
		child: () => logger,
		trace: ignore,
		debug: ignore,
		info: (obj, msg) => sink('debug', formatLogArgs(obj, msg)),
		warn: (obj, msg) => sink('debug', formatLogArgs(obj, msg)),
		error: (obj, msg) => sink('warn', formatLogArgs(obj, msg)),
	}
	return logger
}

/** Pino takes either `(message)` or `(context, message)`; both have to read well. */
function formatLogArgs(obj: unknown, msg: string | undefined): string {
	if (msg === undefined) return typeof obj === 'string' ? obj : describe(obj)

	return typeof obj === 'string' ? obj + ' ' + msg : msg + ' ' + describe(obj)
}
