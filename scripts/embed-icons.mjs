/**
 * Re-embed icons/*.svg into the AGENT_GLYPH literal in client.js.
 *
 * The artwork is the source of truth; client.js carries a verbatim copy because
 * the Client half is a single module with no asset loading. Run this after
 * changing an SVG, then `npm test` — the client suite fails if the embedded
 * paths ever drift from icons/*.svg.
 *
 * Usage: npm run icons
 */
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]+$/, '')
const clientPath = join(REPO, 'client.js')
const files = { planner: 'planner.svg', architect: 'architect.svg', builder: 'builder.svg' }

const entries = []
for (const [role, file] of Object.entries(files)) {
  const text = await readFile(join(REPO, 'icons', file), 'utf8')
  const viewBox = /viewBox="([^"]+)"/.exec(text)
  if (!viewBox) throw new Error(`${file}: no viewBox`)
  const [, , width, height] = viewBox[1].split(/\s+/).map(Number)
  if (!Number.isFinite(width) || !Number.isFinite(height)) throw new Error(`${file}: bad viewBox "${viewBox[1]}"`)
  const tags = [...text.matchAll(/<([a-zA-Z]+)\b/g)].map((match) => match[1]).filter((tag) => tag !== 'svg')
  const unsupported = tags.find((tag) => tag !== 'path')
  if (unsupported) throw new Error(`${file}: <${unsupported}> is not supported, only filled <path> elements are`)
  if (/stroke="(?!none)[^"]*"/.test(text)) throw new Error(`${file}: strokes are not supported, convert them to filled paths`)
  const paths = [...text.matchAll(/<path\b[^>]*?\sd="([^"]+)"/g)].map((match) => match[1])
  if (paths.length === 0) throw new Error(`${file}: no path data`)
  entries.push({ role, viewBox: viewBox[1], width, height, paths })
}

const blockLines = [
  '    /**',
  '     * Agent glyphs, verbatim from `icons/*.svg` (regenerate with `npm run icons`).',
  '     * They are not square (86x67, 86x66, 85x66) and are filled with one flat',
  '     * colour, so each call site sets a height and `currentColor` supplies the',
  '     * role colour.',
  '     */',
  '    const AGENT_GLYPH = {',
]
for (const entry of entries) {
  blockLines.push(`      ${entry.role}: {`)
  blockLines.push(`        viewBox: '${entry.viewBox}',`)
  blockLines.push(`        width: ${entry.width},`)
  blockLines.push(`        height: ${entry.height},`)
  blockLines.push('        paths: [')
  for (const path of entry.paths) blockLines.push(`          '${path}',`)
  blockLines.push('        ],')
  blockLines.push('      },')
}
blockLines.push('    }', '')

const source = await readFile(clientPath, 'utf8')
const sourceLines = source.split('\n')

// Replace the doc comment together with the literal: leaving the comment out
// would stack a new copy on every run. Walking back over contiguous comment
// lines also collapses duplicates left by an earlier version of this script.
const glyphLine = sourceLines.findIndex((line) => line.trim() === 'const AGENT_GLYPH = {')
const endLine = sourceLines.findIndex((line) => line.trim().startsWith('const GROUP_ORDER ='))
if (glyphLine < 0 || endLine < 0 || endLine < glyphLine) {
  throw new Error(`client.js: could not find the AGENT_GLYPH block (literal=${glyphLine}, end=${endLine})`)
}
let firstLine = glyphLine
while (firstLine > 0) {
  const previous = sourceLines[firstLine - 1].trim()
  if (previous.startsWith('/**') || previous.startsWith('*')) firstLine -= 1
  else break
}

const next = [...sourceLines.slice(0, firstLine), ...blockLines, ...sourceLines.slice(endLine)].join('\n')
if (next === source) {
  console.log(`nothing to do: client.js already matches icons/ (${entries.map((entry) => `${entry.role}:${entry.paths.length}`).join(', ')})`)
  process.exit(0)
}
await writeFile(clientPath, next, 'utf8')
console.log(`embedded ${entries.map((entry) => `${entry.role}:${entry.paths.length} paths`).join(', ')} into client.js`)
