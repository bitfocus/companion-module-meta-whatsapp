/**
 * Bridging Baileys' logger onto the Companion log.
 *
 * Baileys logs through a pino-shaped interface, which takes either a message or
 * a context object and a message. Rendering that context is the whole job here,
 * and it is the job this module got wrong for five releases: a plain object
 * stringifies to the literal text `[object Object]`, so every reason Baileys
 * gave for a failed connection reached the operator as that and nothing else.
 */

import { inspect } from 'node:util'

/** The Companion log levels this module uses. */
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
 * Builds the logger handed to Baileys.
 *
 * Trace and debug are dropped: they carry per-frame protocol detail and would
 * bury everything else. Info and warn are forwarded to the Companion debug log,
 * because that is where the account of a failed pairing lives, and only errors
 * are raised to a warning. Nothing from Baileys is reported as a module error,
 * since the module decides for itself what is fatal.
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

/** How much of one log context is kept, so a protocol dump cannot bury the log. */
export const MAX_LOG_CONTEXT = 1_000

/**
 * Renders the context object pino passes alongside a message.
 *
 * Anything that is not already a string goes through `inspect`, which keeps the
 * content of an object, follows nesting a few levels and survives a circular
 * reference. The result is capped: Baileys passes whole protocol nodes and
 * stack traces, and an uncapped one would push everything else out of view.
 */
export function describeContext(value: unknown): string {
	if (typeof value === 'string') return value

	const rendered = inspect(value, { depth: 3, breakLength: Infinity, compact: true })

	return rendered.length > MAX_LOG_CONTEXT ? rendered.slice(0, MAX_LOG_CONTEXT) + ' …' : rendered
}
