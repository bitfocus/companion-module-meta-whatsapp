/**
 * Recognising the same message sent twice in quick succession.
 *
 * A Companion button is easy to press twice, and the second press produces a
 * second identical message. This remembers the last send and reports a repeat
 * of it inside a window.
 *
 * Only an *identical* send counts. Different content, or the same content to a
 * different recipient, is a different message and always goes out: a guard that
 * swallowed those would be worse than the problem it solves.
 */
export class RepeatGuard {
	#last: { key: string; at: number } | undefined

	/**
	 * Whether this send repeats the one before it.
	 *
	 * @param key What makes the send distinct: recipient and content.
	 * @param windowMs How long a repeat is suppressed. Zero or less turns the
	 * guard off.
	 */
	isRepeat(key: string, windowMs: number): boolean {
		if (windowMs <= 0 || !this.#last || this.#last.key !== key) return false

		return this.#elapsedSince(this.#last.at) < windowMs
	}

	/**
	 * Records a send that is going ahead.
	 *
	 * Called before the send rather than after it, so that a second press during
	 * a slow send is still recognised as the repeat it is.
	 */
	record(key: string): void {
		this.#last = { key, at: this.#now() }
	}

	/** Forgets the last send, so a retry after a failed one is not a repeat. */
	forget(): void {
		this.#last = undefined
	}

	/**
	 * The monotonic clock, not the wall clock.
	 *
	 * A system clock corrected backwards mid-show would otherwise make every
	 * send look like a repeat of the last one.
	 */
	#now(): number {
		return performance.now()
	}

	#elapsedSince(at: number): number {
		return this.#now() - at
	}
}
