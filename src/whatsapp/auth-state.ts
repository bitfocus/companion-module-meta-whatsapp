import { BufferJSON, initAuthCreds, proto } from 'baileys'
import type { AuthenticationCreds, AuthenticationState, SignalDataSet, SignalDataTypeMap } from 'baileys'

/**
 * Baileys ships `useMultiFileAuthState`, which writes one file per Signal key. A
 * Companion module has no data directory of its own, so this keeps the same data
 * in memory and serialises it in one go for the connection's secrets. Buffers
 * survive the round trip through `BufferJSON`, Baileys' own replacer and reviver.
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
	readonly state: AuthenticationState
	serialize(): string
}

/**
 * `onChange` fires on writes to the Signal key store only; Baileys reports
 * credential changes through its own `creds.update` event.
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
 * App state sync keys are protobuf messages that serialise to plain objects, so
 * they have to be rebuilt before Baileys uses them, as `useMultiFileAuthState` does.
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
