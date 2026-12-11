import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..', '..')
const ENGINE = path.join(ROOT, 'frontend', 'src', 'engine')
const TARGETS = [path.join(ENGINE, 'listing'), path.join(ENGINE, 'floorplan')]
const FORBIDDEN = [
  { pattern: /from\s+['"]vue['"]/, label: 'vue' },
  { pattern: /from\s+['"]pinia['"]/, label: 'pinia' },
  { pattern: /from\s+['"]@\/stores/, label: '@/stores' },
  { pattern: /from\s+['"]@\/components/, label: '@/components' },
  { pattern: /from\s+['"]three['"]/, label: 'three' },
  { pattern: /\bwindow\.(setTimeout|clearTimeout|addEventListener|removeEventListener|localStorage|location|open|fetch|matchMedia|requestAnimationFrame|cancelAnimationFrame|dispatchEvent|scrollTo|history)\b/, label: 'browser window' },
  { pattern: /\bdocument\.(createElement|querySelector|body|documentElement|addEventListener)\b/, label: 'browser document' },
]

async function filesUnder(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    const full = path.join(directory, entry.name)
    if (entry.isDirectory()) files.push(...(await filesUnder(full)))
    else if (/\.(ts|mts)$/.test(entry.name)) files.push(full)
  }
  return files
}

const violations = []
let scanned = 0
for (const target of TARGETS) {
  for (const file of await filesUnder(target)) {
    scanned += 1
    const source = await readFile(file, 'utf8')
    for (const rule of FORBIDDEN) {
      if (rule.pattern.test(source)) {
        violations.push(`${path.relative(ROOT, file)} → ${rule.label}`)
      }
    }
  }
}

for (const schema of ['floorplan.v5.schema.json', 'probe-export.v1.schema.json']) {
  JSON.parse(await readFile(path.join(HERE, schema), 'utf8'))
}
const fixture = JSON.parse(
  await readFile(path.join(HERE, 'fixtures', 'floorplan.v5.min.json'), 'utf8'),
)
if (fixture.schemaVersion !== 5) violations.push('fixture schemaVersion != 5')

if (violations.length) {
  console.error('CORE BOUNDARY FAILED')
  for (const violation of violations) console.error(`- ${violation}`)
  process.exit(1)
}
console.log(`CORE BOUNDARY OK · ${scanned} files · 2 schemas · fixture v${fixture.schemaVersion}`)
