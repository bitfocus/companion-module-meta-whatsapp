const USER_SUFFIX = '@s.whatsapp.net'
const GROUP_SUFFIX = '@g.us'

/** Shortest and longest plausible E.164 subscriber number, excluding the `+`. */
const MIN_DIGITS = 8
const MAX_DIGITS = 15

/**
 * The first digit may not be zero: a country code never starts with one, so a
 * leading zero means a national number whose country cannot be derived. Guessing
 * one would send the message to a stranger.
 */
const INTERNATIONAL_NUMBER = new RegExp(`^[1-9]\\d{${MIN_DIGITS - 1},${MAX_DIGITS - 1}}$`)

/** A value that is already a user or group JID is passed through unchanged. */
export function toRecipientJid(input: string): string {
	const trimmed = input.trim()
	if (trimmed.endsWith(USER_SUFFIX) || trimmed.endsWith(GROUP_SUFFIX)) return trimmed

	return `${toInternationalDigits(trimmed)}${USER_SUFFIX}`
}

/** @throws Error if the value cannot be read as an international phone number. */
export function toInternationalDigits(input: string): string {
	const digits = stripCallingPrefix(input.trim())

	if (!INTERNATIONAL_NUMBER.test(digits)) {
		throw new Error(
			`"${input}" is not a usable phone number. Expected ${MIN_DIGITS}-${MAX_DIGITS} digits ` +
				`in international format, starting with the country code, for example +49 170 1234567.`,
		)
	}
	return digits
}

/** Strips the suffix and the device part of `491701234567:12@s.whatsapp.net`. */
export function jidToDigits(jid: string): string {
	const [user = ''] = jid.split('@')
	const [digits = ''] = user.split(':')

	return digits
}

/** Removes `+`, the `00` exit code and any separators. */
function stripCallingPrefix(value: string): string {
	const withoutSeparators = value.replace(/[\s()/.-]/g, '')
	const withoutPlus = withoutSeparators.startsWith('+') ? withoutSeparators.slice(1) : withoutSeparators

	return withoutPlus.startsWith('00') ? withoutPlus.slice(2) : withoutPlus
}
