import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const errors = []

const DOC_FILES = [
  'AGENTS.md',
  'docs/architecture.md',
  'docs/specs/OVERVIEW.md',
  'docs/adr/README.md',
  'docs/agents/README.md',
  'docs/issues/TRACKER.md'
]

const PATH_REFERENCE_PREFIXES = ['src/', 'tests/', 'docs/', 'scripts/', '.github/']

function readDoc(relPath) {
  const fullPath = path.join(rootDir, relPath)
  if (!fs.existsSync(fullPath)) {
    errors.push(`Missing required documentation file: ${relPath}`)
    return null
  }
  return fs.readFileSync(fullPath, 'utf8')
}

function checkRelativeLinks(relPath, content) {
  const docDir = path.dirname(path.join(rootDir, relPath))
  // Strip fenced code blocks so example snippets are not treated as live links.
  const withoutCodeBlocks = content.replace(/```[\s\S]*?```/g, '')
  const linkRegex = /\[[^\]]*\]\(([^)#\s]+)(?:#[^)]*)?\)/g
  let match
  while ((match = linkRegex.exec(withoutCodeBlocks)) !== null) {
    const target = match[1]
    if (/^(https?:|mailto:|file:|data:)/i.test(target)) continue
    if (target.includes('<') || target.includes('*')) continue
    const resolved = path.resolve(docDir, target)
    if (!fs.existsSync(resolved)) {
      errors.push(`${relPath}: broken relative link -> ${target}`)
    }
  }
}

function checkBacktickPaths(relPath, content) {
  const withoutCodeBlocks = content.replace(/```[\s\S]*?```/g, '')
  const codeSpanRegex = /`([^`\r\n]+)`/g
  let match
  while ((match = codeSpanRegex.exec(withoutCodeBlocks)) !== null) {
    const token = match[1].trim()
    if (!PATH_REFERENCE_PREFIXES.some((prefix) => token.startsWith(prefix))) continue
    if (
      token.includes('<') ||
      token.includes('*') ||
      token.includes('…') ||
      token.includes('...') ||
      /\bX{3,}\b/.test(token) ||
      /XXXX-/.test(token)
    ) {
      continue
    }
    const cleanToken = token.replace(/[.,;:]+$/, '')
    const resolved = path.join(rootDir, cleanToken)
    if (!fs.existsSync(resolved)) {
      errors.push(`${relPath}: referenced path does not exist -> ${cleanToken}`)
    }
  }
}

function checkArchitectureCoverage(archContent) {
  const ipcDir = path.join(rootDir, 'src/main/ipc')
  if (fs.existsSync(ipcDir)) {
    const controllers = fs
      .readdirSync(ipcDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('Controller.ts'))
      .map((entry) => entry.name)
      .sort()
    for (const controller of controllers) {
      if (!archContent.includes(controller)) {
        errors.push(`docs/architecture.md: missing IPC controller -> ${controller}`)
      }
    }
  }

  const featuresDir = path.join(rootDir, 'src/renderer/src/features')
  if (fs.existsSync(featuresDir)) {
    const features = fs
      .readdirSync(featuresDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
    for (const feature of features) {
      const featureRef = `src/renderer/src/features/${feature}`
      if (!archContent.includes(featureRef)) {
        errors.push(`docs/architecture.md: missing renderer feature directory -> ${featureRef}/`)
      }
    }
  }
}

function checkAdrIndex(adrReadmeContent) {
  const adrDir = path.join(rootDir, 'docs/adr')
  if (!fs.existsSync(adrDir)) return
  const adrFiles = fs
    .readdirSync(adrDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /^\d{4}-.+\.md$/.test(entry.name))
    .map((entry) => entry.name)
    .sort()
  for (const adrFile of adrFiles) {
    if (!adrReadmeContent.includes(adrFile)) {
      errors.push(`docs/adr/README.md: missing index entry for -> ${adrFile}`)
    }
  }
}

const contents = new Map()
for (const relPath of DOC_FILES) {
  const content = readDoc(relPath)
  if (content === null) continue
  contents.set(relPath, content)
  checkRelativeLinks(relPath, content)
  checkBacktickPaths(relPath, content)
}

const archContent = contents.get('docs/architecture.md')
if (archContent) {
  checkArchitectureCoverage(archContent)
}

const adrReadmeContent = contents.get('docs/adr/README.md')
if (adrReadmeContent) {
  checkAdrIndex(adrReadmeContent)
}

if (errors.length > 0) {
  console.error(`Doc integrity check failed with ${errors.length} issue(s):`)
  for (const err of errors) {
    console.error(`  - ${err}`)
  }
  process.exit(1)
}

console.log(`Doc integrity check passed across ${DOC_FILES.length} files.`)
