// Publishes the just-built dist/ as a live update for the native app (see
// src/liveUpdate.ts). Run after `vite build` on the Cloudflare build:
//
//   dist/updates/bundle-<build id>.zip   the web app, index.html at the zip root
//   dist/updates/version.json            { version, url, checksum, minNative }
//
// checksum is the zip's SHA-256 (lowercase hex): the updater plugin refuses to
// install an unencrypted bundle without one, and verifies the download with it.
//
// Skipped (with a note) when VITE_UPDATE_URL isn't set: a bundle built without
// it couldn't check for later updates, so it must never be published.
import { readFileSync, readdirSync, writeFileSync, mkdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { createHash } from 'node:crypto'
import { zipSync } from 'fflate'

const DIST = 'dist'
const OUT = join(DIST, 'updates')
// Website-only files that don't belong in the app bundle.
const EXCLUDE = new Set(['updates', '_headers', 'build-id.txt'])

const manifestUrl = process.env.VITE_UPDATE_URL
if (!manifestUrl) {
    console.log('make-update-bundle: VITE_UPDATE_URL not set, skipping live update bundle.')
    process.exit(0)
}

const version = readFileSync(join(DIST, 'build-id.txt'), 'utf8').trim()
const { liveUpdate } = JSON.parse(readFileSync('package.json', 'utf8'))

const files = {}
function add(dir) {
    for (const name of readdirSync(dir)) {
        const path = join(dir, name)
        const rel = relative(DIST, path)
        if (EXCLUDE.has(rel.split(sep)[0])) continue
        if (statSync(path).isDirectory()) add(path)
        else files[rel.split(sep).join('/')] = readFileSync(path)
    }
}
add(DIST)
if (!files['index.html']) throw new Error('make-update-bundle: dist/index.html missing')

const zipName = `bundle-${version}.zip`
mkdirSync(OUT, { recursive: true })
const zip = zipSync(files, { level: 9 })
const checksum = createHash('sha256').update(zip).digest('hex')
writeFileSync(join(OUT, zipName), zip)
writeFileSync(
    join(OUT, 'version.json'),
    JSON.stringify({ version, url: new URL(zipName, manifestUrl).href, checksum, minNative: liveUpdate.minNative }, null, 2),
)
console.log(`make-update-bundle: ${zipName} (${Object.keys(files).length} files), minNative ${liveUpdate.minNative}`)
