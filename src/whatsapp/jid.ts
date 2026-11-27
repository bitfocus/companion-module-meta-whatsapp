/**
 * Conversion of user supplied phone numbers into WhatsApp JIDs.
 *
 * WhatsApp addresses individual chats as `<country code><number>@s.whatsapp.net`,
 * without a leading `+` and without any separators. Groups use a different suffix
 * and a group id that we cannot derive from a phone number, so callers may pass a
 * full group JID straight through.
 */

const USER_SUFFIX = '@s.whatsapp.net'
const GROUP_SUFFIX = '@g.us'

/** Shortest and longest plausible E.164 subscriber number, excluding the `+`. */
const MIN_DIGITS = 8
const MAX_DIGITS = 15

/**
 * Turns a phone number into a WhatsApp user JID.
 *
 * Accepts the shapes humans actually type: `+49 170 1234567`, `0049-170-1234567`,
 * `(0170) 1234567`. A value that is already a JID is returned unchanged.
 *
 * @throws Error if the value cannot be read as an international phone number.
 */
export function toRecipientJid(input: string): string {
	const trimmed = input.trim()
	if (trimmed.endsWith(USER_SUFFIX) || trimmed.endsWith(GROUP_SUFFIX)) return trimmed

	return `${toInternationalDigits(trimmed)}${USER_SUFFIX}`
}

/**
 * Reduces a phone number to the bare international digits WhatsApp expects.
 *
 * @throws Error if the value cannot be read as an international phone number.
 */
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

/**
 * What a number has to look like once the prefix and separators are gone.
 *
 * The first digit may not be zero. A country code never starts with one, so a
 * leading zero means a national number such as `0170 1234567`. Its country cannot
 * be derived, and guessing one would send the message to a stranger, so these are
 * rejected rather than repaired.
 */
const INTERNATIONAL_NUMBER = new RegExp(`^[1-9]\\d{${MIN_DIGITS - 1},${MAX_DIGITS - 1}}$`)

/**
 * The bare number out of a JID, without the suffix and without the device part.
 *
 * WhatsApp addresses a specific linked device as `491701234567:12@s.whatsapp.net`,
 * so both separators have to go before the number can be compared.
 */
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
