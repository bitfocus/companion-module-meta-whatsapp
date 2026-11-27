import type { SomeCompanionConfigField } from '@companion-module/base'

/** User facing settings of a connection. */
export type ModuleConfig = {
	/** The phone number of the WhatsApp account this connection logs in as. */
	phoneNumber: string
	/** Recipient used by actions that leave their recipient field empty. */
	defaultRecipient: string
	/** Whether to open the connection as soon as the module starts. */
	autoConnect: boolean
	/**
	 * How long an identical send is treated as an accidental repeat, in seconds.
	 * Zero turns the guard off.
	 */
	repeatWindowSeconds: number
}

/**
 * Used when the stored config has no usable window.
 *
 * A connection saved by an earlier version has no value for this field at all,
 * and Companion passes the config through as it was stored. Reading it
 * defensively keeps that case on the intended behaviour instead of on `NaN`.
 */
export const DEFAULT_REPEAT_WINDOW_SECONDS = 2

/** The configured window in milliseconds, or the default when none is stored. */
export function repeatWindowMs(config: ModuleConfig): number {
	const seconds = Number(config.repeatWindowSeconds)

	return (Number.isFinite(seconds) && seconds >= 0 ? seconds : DEFAULT_REPEAT_WINDOW_SECONDS) * 1000
}

/**
 * Values Companion stores but never shows.
 *
 * The pairing credentials live here rather than in the config, because Companion
 * reports the whole config object to the web UI but only the key names of the
 * secrets. Anyone who can read these credentials can send messages as the account.
 */
export type ModuleSecrets = {
	/** The serialized WhatsApp session, as produced by the auth store. */
	authState?: string
}

export function GetConfigFields(): SomeCompanionConfigField[] {
	return [
		{
			id: 'intro',
			type: 'static-text',
			label: 'Before you start',
			width: 12,
			value:
				'This module talks to WhatsApp through the unofficial multi-device protocol. ' +
				'WhatsApp does not permit third-party clients, and the account used here can be banned. ' +
				'Do not use a number you cannot afford to lose. ' +
				'Linking happens with a pairing code: enter the number below, save, then read the code from ' +
				'the connection log or the pairing_code variable and type it into WhatsApp under ' +
				'Settings, Linked devices, Link with phone number.',
		},
		{
			id: 'phoneNumber',
			type: 'textinput',
			label: 'Own phone number',
			tooltip: 'The WhatsApp account that sends the messages, in international format, for example +49 170 1234567.',
			width: 6,
			default: '',
		},
		{
			id: 'defaultRecipient',
			type: 'textinput',
			label: 'Default recipient',
			tooltip: 'Used whenever an action leaves its recipient empty. Optional.',
			width: 6,
			default: '',
		},
		{
			id: 'autoConnect',
			type: 'checkbox',
			label: 'Connect automatically',
			tooltip: 'Open the connection when the module starts. Turn this off to connect from a button instead.',
			width: 6,
			default: true,
		},
		{
			id: 'repeatWindowSeconds',
			type: 'number',
			label: 'Ignore an identical repeat for',
			tooltip:
				'Catches a button pressed twice by accident: the same content to the same recipient is skipped ' +
				'within this many seconds, and the skip is written to the log. A different recipient or different ' +
				'content always goes out. Set it to 0 to send everything.',
			width: 6,
			default: DEFAULT_REPEAT_WINDOW_SECONDS,
			min: 0,
			max: 60,
			step: 1,
		},
	]
}
