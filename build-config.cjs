// baileys-core resolves its WASM relative to the entry point, as
// new URL('./wasm/simd.wasm', import.meta.url). esbuild bundles the JavaScript
// but leaves the asset behind, so the packaged module throws on import. The
// directory is copied whole, which puts it next to main.js where that URL points.
module.exports = {
	extraFiles: ['node_modules/baileys-core/dist/wasm'],
}
