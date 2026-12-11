/**
 * Bridges Baileys' pino-shaped logger onto the Companion log. Rendering the
 * context object is the whole job: stringifying it yields `[object Object]`,
 * which is how the reason for a failed connection gets lost.
 */

import { inspect } from 'node:util'

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

export type LogSink = (level: LogLevel, message: string) => void

/**
 * The shape Baileys expects for its logger. Declared here rather than imported,
 * because Baileys does not re-export its `ILogger` type from the package root.
 */
export interface BaileysLogger {
	level: string
	child(bindings: Record<string, unknown>): BaileysLogger
	trace(obj: unknown, msg?: string): void
	debug(obj: unknown, msg?: string): void
	info(obj: unknown, msg?: string): void
	warn(obj: unknown, msg?: string): void
	error(obj: unknown, msg?: string): void
}

/**
 * Trace and debug carry per-frame protocol detail and are dropped. Nothing from
 * Baileys becomes a module error, because the module decides what is fatal.
 */
export function createBaileysLogger(sink: LogSink): BaileysLogger {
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
export function formatLogArgs(obj: unknown, msg: string | undefined): string {
	if (msg === undefined) return describeContext(obj)

	return typeof obj === 'string' ? obj + ' ' + msg : msg + ' ' + describeContext(obj)
}

export const MAX_LOG_CONTEXT = 1_000

/**
 * `inspect` keeps the content, follows nesting and survives a circular reference.
 * The cap matters because Baileys passes whole protocol nodes and stack traces.
 */
export function describeContext(value: unknown): string {
	if (typeof value === 'string') return value

	const rendered = inspect(value, { depth: 3, breakLength: Infinity, compact: true })

	return rendered.length > MAX_LOG_CONTEXT ? rendered.slice(0, MAX_LOG_CONTEXT) + ' …' : rendered
}
