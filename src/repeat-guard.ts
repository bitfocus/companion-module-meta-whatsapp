/**
 * Recognises the same message sent twice in quick succession, which is what an
 * accidental double press on a button looks like. Only an identical send counts:
 * different content, or the same content to a different recipient, always goes out.
 */
export class RepeatGuard {
	#last: { key: string; at: number } | undefined

	/** `key` is what makes a send distinct: recipient and content. 0 or less disables the guard. */
	isRepeat(key: string, windowMs: number): boolean {
		if (windowMs <= 0 || !this.#last || this.#last.key !== key) return false

		return now() - this.#last.at < windowMs
	}

	/** Called before the send, so a second press during a slow send still counts as a repeat. */
	record(key: string): void {
		this.#last = { key, at: now() }
	}

	/** Forgets the last send, so a retry after a failed one is not a repeat. */
	forget(): void {
		this.#last = undefined
	}
}

/** Monotonic: a system clock corrected backwards would make every send look like a repeat. */
function now(): number {
	return performance.now()
}
