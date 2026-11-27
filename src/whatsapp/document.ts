/**
 * Preparing a document for sending.
 *
 * Unlike an image, a document is not read into memory here: Baileys accepts a
 * URL or a path and streams from it, so a large file never has to fit in
 * Companion's heap. What this module adds is the two things WhatsApp shows the
 * recipient and Baileys cannot derive on its own: the file name under the icon,
 * and the mimetype that picks the icon.
 */

import { stat } from 'node:fs/promises'

/**
 * What Baileys needs to send the document.
 *
 * `url` is passed through unchanged: Baileys reads an `http://` or `https://`
 * value over the network and anything else as a path on this machine.
 */
export type PreparedDocument = {
	url: string
	mimetype: string
	fileName: string
}

/**
 * Checks the source and derives the name and mimetype.
 *
 * @param source An `https://` URL, or a path on the machine Companion runs on.
 * @param fileName The name to show, or empty to use the one from the source.
 * @throws Error if no source was given, or if a local path cannot be read.
 */
export async function prepareDocument(source: string, fileName: string): Promise<PreparedDocument> {
	const url = source.trim()
	if (!url) throw new Error('No document given')

	// A URL is left to Baileys, which reports what the server answered. A local
	// path is checked here, because the alternative is a bare ENOENT from deep
	// inside the upload.
	if (!isHttpUrl(url)) await assertReadableFile(url)

	const nameFromSource = fileNameOf(url)

	return {
		url,
		mimetype: mimetypeFor(nameFromSource),
		fileName: fileName.trim() || nameFromSource,
	}
}

function isHttpUrl(source: string): boolean {
	return source.startsWith('http://') || source.startsWith('https://')
}

async function assertReadableFile(path: string): Promise<void> {
	let info
	try {
		info = await stat(path)
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error)
		throw new Error(`Cannot read "${path}": ${reason}`, { cause: error })
	}

	if (!info.isFile()) throw new Error(`"${path}" is not a file`)
}

/**
 * The last segment of a path or URL, which is what WhatsApp shows as the name.
 *
 * Both separators are accepted regardless of the platform, so a Windows path
 * still yields a name when the module runs elsewhere. A query string is dropped:
 * it belongs to the request, not to the file.
 */
function fileNameOf(source: string): string {
	const [withoutQuery = ''] = source.split(/[?#]/)
	const segments = withoutQuery.split(/[/\\]/)
	const last = segments[segments.length - 1] ?? ''

	return decodeSafely(last) || 'file'
}

/** A URL segment is percent-encoded; a path is not, and may not decode at all. */
function decodeSafely(value: string): string {
	try {
		return decodeURIComponent(value)
	} catch {
		return value
	}
}

/**
 * The mimetype WhatsApp uses to choose the icon and the preview it offers.
 *
 * Baileys requires one for a document and derives nothing from the file, so an
 * unknown extension becomes the generic type rather than a wrong guess. The list
 * covers what gets sent from a control surface; anything else still sends, just
 * with a plain icon.
 */
const MIMETYPES: Record<string, string> = {
	pdf: 'application/pdf',
	txt: 'text/plain',
	log: 'text/plain',
	csv: 'text/csv',
	json: 'application/json',
	xml: 'application/xml',
	zip: 'application/zip',
	rtf: 'application/rtf',
	doc: 'application/msword',
	docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
	xls: 'application/vnd.ms-excel',
	xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
	ppt: 'application/vnd.ms-powerpoint',
	pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
	odt: 'application/vnd.oasis.opendocument.text',
	ods: 'application/vnd.oasis.opendocument.spreadsheet',
	odp: 'application/vnd.oasis.opendocument.presentation',
	jpg: 'image/jpeg',
	jpeg: 'image/jpeg',
	png: 'image/png',
	gif: 'image/gif',
	webp: 'image/webp',
	mp3: 'audio/mpeg',
	wav: 'audio/wav',
	mp4: 'video/mp4',
}

const FALLBACK_MIMETYPE = 'application/octet-stream'

function mimetypeFor(fileName: string): string {
	const dot = fileName.lastIndexOf('.')
	if (dot < 0) return FALLBACK_MIMETYPE

	return MIMETYPES[fileName.slice(dot + 1).toLowerCase()] ?? FALLBACK_MIMETYPE
}
