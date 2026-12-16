/**
 * WhatsApp wants a small JPEG preview and the dimensions alongside the image.
 * Baileys would derive them through an optional image library, but fails to
 * detect the one this module bundles, so they are prepared here instead.
 */

import { createReadStream } from 'node:fs'
import { Jimp } from 'jimp'

/** Guards against pulling an arbitrarily large file into Companion's memory. */
const MAX_BYTES = 16 * 1024 * 1024

/** Covers the whole download, so a server that stalls halfway is given up on too. */
const DOWNLOAD_TIMEOUT_MS = 30_000

/** Width of the preview. WhatsApp's own clients use a thumbnail of this order. */
const THUMBNAIL_WIDTH = 72

const JPEG_QUALITY = 50

export type LoadedImage = {
	bytes: Buffer
	mimetype: string
}

export type ImageDescription = {
	/** Base64, because that is how it travels in the message. */
	jpegThumbnail: string
	width: number
	height: number
}

/** @throws Error if the source cannot be read, is too large, or is not a supported image. */
export async function loadImage(source: string): Promise<LoadedImage> {
	const trimmed = source.trim()
	if (!trimmed) throw new Error('No image given')

	const stream = isHttpUrl(trimmed) ? await download(trimmed) : createReadStream(trimmed)
	const bytes = await readLimited(stream, trimmed)

	const mimetype = detectMimetype(bytes)
	if (!mimetype) throw new Error(`"${trimmed}" is not a JPEG, PNG, GIF or WebP image`)

	return { bytes, mimetype }
}

/**
 * @throws Error if the format cannot be decoded — WebP, for one. Callers should
 * treat that as a missing preview rather than a failed send.
 */
export async function describeImage(bytes: Buffer): Promise<ImageDescription> {
	const image = await Jimp.read(bytes)
	const { width, height } = image

	// resize() modifies the image in place, so the dimensions are read first.
	const thumbnail = await image
		.resize({ w: Math.min(THUMBNAIL_WIDTH, width) })
		.getBuffer('image/jpeg', { quality: JPEG_QUALITY })

	return { jpegThumbnail: Buffer.from(thumbnail).toString('base64'), width, height }
}

function isHttpUrl(source: string): boolean {
	return source.startsWith('http://') || source.startsWith('https://')
}

async function download(url: string): Promise<AsyncIterable<Uint8Array>> {
	const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) })
	if (!response.ok) throw new Error(`${url} answered ${response.status} ${response.statusText}`)
	if (!response.body) throw new Error(`${url} sent no content`)

	// Spares the download when the server already says the file is too large.
	if (Number(response.headers.get('content-length')) > MAX_BYTES) throw tooLarge(url)

	return response.body
}

/** Counts while reading, because a server does not have to announce the size. */
async function readLimited(stream: AsyncIterable<Uint8Array>, source: string): Promise<Buffer> {
	const chunks: Uint8Array[] = []
	let size = 0

	for await (const chunk of stream) {
		size += chunk.byteLength
		if (size > MAX_BYTES) throw tooLarge(source)
		chunks.push(chunk)
	}

	return Buffer.concat(chunks)
}

function tooLarge(source: string): Error {
	return new Error(`"${source}" is larger than the ${MAX_BYTES / 1024 / 1024} MB limit`)
}

// Detected here because Baileys would otherwise label every image `image/jpeg`.
const SIGNATURES = [
	{ mimetype: 'image/jpeg', offset: 0, magic: [0xff, 0xd8, 0xff] },
	{ mimetype: 'image/png', offset: 0, magic: [0x89, 0x50, 0x4e, 0x47] },
	{ mimetype: 'image/gif', offset: 0, magic: [0x47, 0x49, 0x46, 0x38] },
	// RIFF container: bytes 0-3 are "RIFF", bytes 8-11 name the format.
	{ mimetype: 'image/webp', offset: 8, magic: [0x57, 0x45, 0x42, 0x50] },
] as const

function detectMimetype(bytes: Buffer): string | undefined {
	const match = SIGNATURES.find(({ offset, magic }) => magic.every((byte, index) => bytes[offset + index] === byte))

	return match?.mimetype
}
