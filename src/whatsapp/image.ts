/**
 * Loading images for sending, and building the preview WhatsApp expects.
 *
 * WhatsApp shows a small JPEG preview and reserves space using the image
 * dimensions before the full file is downloaded. Both are sent alongside the
 * image, so both are prepared here.
 *
 * Baileys would derive them itself, but only through an optional image library
 * it fails to detect in the version this module pins, so the module prepares
 * them and hands them over ready-made. That also keeps Baileys from writing a
 * second temporary copy of the file while it tries.
 */

import { readFile } from 'node:fs/promises'
import { Jimp } from 'jimp'

/** Guards against pulling an arbitrarily large file into Companion's memory. */
const MAX_BYTES = 16 * 1024 * 1024

/** Width of the preview. WhatsApp's own clients use a thumbnail of this order. */
const THUMBNAIL_WIDTH = 72

const JPEG_QUALITY = 50

export type LoadedImage = {
	bytes: Buffer
	mimetype: string
}

export type ImageDescription = {
	/**
	 * A small JPEG preview, shown until the full image has been downloaded.
	 * Base64, because that is how it travels in the message.
	 */
	jpegThumbnail: string
	width: number
	height: number
}

/**
 * Reads an image from a URL or a path on the Companion machine.
 *
 * @throws Error if the source cannot be read, is too large, or is not an image
 * in a format WhatsApp accepts.
 */
export async function loadImage(source: string): Promise<LoadedImage> {
	const trimmed = source.trim()
	if (!trimmed) throw new Error('No image given')

	const bytes = isHttpUrl(trimmed) ? await download(trimmed) : await readFile(trimmed)
	assertSize(bytes, trimmed)

	const mimetype = detectMimetype(bytes)
	if (!mimetype) throw new Error(`"${trimmed}" is not a JPEG, PNG, GIF or WebP image`)

	return { bytes, mimetype }
}

/**
 * Derives the preview and the dimensions from the image bytes.
 *
 * @throws Error if the format cannot be decoded. WebP, for example, is a format
 * WhatsApp accepts but this module cannot decode. Callers are expected to treat
 * that as a missing preview rather than a failed send.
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

async function download(url: string): Promise<Buffer> {
	const response = await fetch(url)
	if (!response.ok) throw new Error(`${url} answered ${response.status} ${response.statusText}`)

	// Checked before reading the body, so an oversized file is never held in memory.
	const announced = Number(response.headers.get('content-length'))
	if (announced > MAX_BYTES) throw tooLarge(url, announced)

	return Buffer.from(await response.arrayBuffer())
}

function assertSize(bytes: Buffer, source: string): void {
	if (bytes.byteLength > MAX_BYTES) throw tooLarge(source, bytes.byteLength)
}

function tooLarge(source: string, bytes: number): Error {
	return new Error(`"${source}" is ${toMegabytes(bytes)} MB, more than the ${toMegabytes(MAX_BYTES)} MB limit`)
}

function toMegabytes(bytes: number): string {
	return (bytes / 1024 / 1024).toFixed(1)
}

/**
 * The formats WhatsApp accepts as an image, by their leading bytes.
 *
 * The mimetype is sent with the message. Baileys would otherwise label every
 * image `image/jpeg`, which is wrong for the other three.
 */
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
