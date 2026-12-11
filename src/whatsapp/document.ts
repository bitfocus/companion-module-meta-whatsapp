/**
 * A document is not read into memory: Baileys streams from the URL or path. What
 * it cannot derive on its own is the name WhatsApp shows and the mimetype that
 * picks the icon, so both are prepared here.
 */

import { stat } from 'node:fs/promises'

/** `url` is passed to Baileys unchanged: `http(s)://` is fetched, anything else is a path. */
export type PreparedDocument = {
	url: string
	mimetype: string
	fileName: string
}

/** @throws Error if no source was given, or if a local path cannot be read. */
export async function prepareDocument(source: string, fileName: string): Promise<PreparedDocument> {
	const url = source.trim()
	if (!url) throw new Error('No document given')

	// Checked here, because the alternative is a bare ENOENT from inside the upload.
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

/** Both separators are accepted on every platform; a query string belongs to the request. */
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

// Baileys requires a mimetype and derives none itself. An unknown extension gets
// the generic type rather than a wrong guess, and still sends.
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
