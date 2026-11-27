import { BufferJSON, initAuthCreds, proto } from 'baileys'
import type { AuthenticationCreds, AuthenticationState, SignalDataSet, SignalDataTypeMap } from 'baileys'

/**
 * Keeps the WhatsApp pairing credentials in memory and hands them out as a string
 * the caller can persist wherever it likes.
 *
 * Baileys ships `useMultiFileAuthState`, which writes one file per Signal key. A
 * Companion module has no data directory of its own, so this store keeps the same
 * data in memory and serialises all of it at once. Companion then holds the result
 * in the connection's secrets, which keeps the credentials out of the web UI and
 * removes the need for the `filesystem` runtime permission.
 *
 * Buffers survive the round trip through `BufferJSON`, Baileys' own replacer and
 * reviver pair.
 */

/** A Signal key store flattened to `type -> id -> value`. */
type KeyStore = {
	[T in keyof SignalDataTypeMap]?: Record<string, SignalDataTypeMap[T]>
}

interface PersistedAuth {
	creds: AuthenticationCreds
	keys: KeyStore
}

export interface AuthStore {
	/** The state object to hand to `makeWASocket`. */
	readonly state: AuthenticationState
	/** The full state as a string, ready to be persisted. */
	serialize(): string
}

/**
 * Builds an auth store, either empty or restored from a previous `serialize()`.
 *
 * `onChange` fires whenever the Signal key store is written to. Credential changes
 * are not covered here — Baileys reports those through its own `creds.update` event.
 *
 * @throws Error if `serialized` is present but cannot be read.
 */
export function createAuthStore(serialized: string | undefined, onChange: () => void): AuthStore {
	const persisted: PersistedAuth = serialized ? parse(serialized) : { creds: initAuthCreds(), keys: {} }

	const state: AuthenticationState = {
		creds: persisted.creds,
		keys: {
			get: (type, ids) => readKeys(persisted.keys, type, ids),
			set: (data) => {
				writeKeys(persisted.keys, data)
				onChange()
			},
		},
	}

	return {
		state,
		serialize: () => JSON.stringify(persisted, BufferJSON.replacer),
	}
}

function parse(serialized: string): PersistedAuth {
	let parsed: unknown
	try {
		parsed = JSON.parse(serialized, BufferJSON.reviver)
	} catch (cause) {
		throw new Error('Stored WhatsApp credentials are not valid JSON', { cause })
	}

	if (!isPersistedAuth(parsed)) {
		throw new Error('Stored WhatsApp credentials are missing the expected fields')
	}
	return parsed
}

function isPersistedAuth(value: unknown): value is PersistedAuth {
	if (typeof value !== 'object' || value === null) return false

	const candidate = value as Partial<PersistedAuth>
	return typeof candidate.creds === 'object' && candidate.creds !== null && typeof candidate.keys === 'object'
}

function readKeys<T extends keyof SignalDataTypeMap>(
	keys: KeyStore,
	type: T,
	ids: string[],
): Record<string, SignalDataTypeMap[T]> {
	const bucket = (keys[type] ?? {}) as Record<string, SignalDataTypeMap[T] | undefined>
	const result: Record<string, SignalDataTypeMap[T]> = {}

	for (const id of ids) {
		const value = bucket[id]
		if (value === undefined) continue

		result[id] = type === 'app-state-sync-key' ? (reviveAppStateSyncKey(value) as SignalDataTypeMap[T]) : value
	}
	return result
}

/**
 * App state sync keys are protobuf messages. They serialise to plain objects, so
 * they have to be turned back into protobuf instances before Baileys uses them.
 * This mirrors what `useMultiFileAuthState` does on read.
 *
 * The return type is `unknown` because protobuf construction carries no type
 * information; the single cast back sits at the call site above.
 */
function reviveAppStateSyncKey(value: unknown): unknown {
	return proto.Message.AppStateSyncKeyData.fromObject(value as object)
}

function writeKeys(keys: KeyStore, data: SignalDataSet): void {
	for (const type of Object.keys(data) as (keyof SignalDataSet)[]) {
		const incoming = data[type]
		if (!incoming) continue

		const bucket = (keys[type] ??= {})
		for (const [id, value] of Object.entries(incoming)) {
			// Baileys signals a deletion by setting the value to null.
			if (value === null) {
				delete bucket[id]
			} else {
				bucket[id] = value as never
			}
		}
	}
}
