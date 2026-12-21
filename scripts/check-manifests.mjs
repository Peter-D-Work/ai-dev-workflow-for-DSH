/**
 * Guard the files DSH parses at install and load time.
 *
 * A JSON or YAML manifest saved as "UTF-8 with BOM" (what Windows PowerShell's
 * `Set-Content -Encoding UTF8` writes) makes the plugin manager report
 * `Unexpected token '﻿'`, so the bundle shows up as unavailable. The same BOM
 * in a locale file breaks the locale loader.
 *
 * Run through `npm run check`.
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]+$/, '')
const jsonFiles = ['package.json', 'locale/en.json', 'locale/zh.json']
const yamlFiles = ['cordis.patch.yml']
const scriptFiles = ['index.js', 'client.js']
const checked = [...jsonFiles, ...yamlFiles, ...scriptFiles]

let failed = 0

for (const file of checked) {
  const buffer = await readFile(join(REPO, file))
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    console.error(`FAIL ${file}: starts with a UTF-8 BOM (EF BB BF); save it as UTF-8 without BOM`)
    failed += 1
  }
  if (buffer.includes(0x0d) && file.endsWith('.json')) {
    // JSON tolerates CRLF, but the repository pins LF for a stable diff.
    console.error(`WARN ${file}: contains CR bytes (expected LF)`)
  }
}

for (const file of jsonFiles) {
  const text = await readFile(join(REPO, file), 'utf8')
  try {
    JSON.parse(text)
  } catch (error) {
    console.error(`FAIL ${file}: not valid JSON — ${error.message}`)
    failed += 1
  }
}

// DSH 0.3 removed this package: a preset that still declares it fails to mount
// with `agent-preset/invalid: ... never started`.
const patch = await readFile(join(REPO, 'cordis.patch.yml'), 'utf8')
if (patch.includes('@deepseek-ai/dsh-tool-working-directory')) {
  console.error('FAIL cordis.patch.yml names @deepseek-ai/dsh-tool-working-directory, which DSH 0.3 no longer ships')
  failed += 1
}

if (failed > 0) {
  console.error(`\n${failed} manifest problem(s); DSH would refuse to load the bundle`)
  process.exit(1)
}
console.log(`manifests ok: ${jsonFiles.length} JSON parsed, ${checked.length} files without BOM`)
