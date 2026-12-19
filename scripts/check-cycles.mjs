import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const srcDir = path.join(rootDir, 'src')

const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']
const PATH_ALIASES = [
  { prefix: '@shared/', target: path.join(srcDir, 'shared') },
  { prefix: '@/', target: path.join(srcDir, 'renderer', 'src') }
]

function collectSourceFiles(dir) {
  const results = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(fullPath))
    } else if (
      entry.isFile() &&
      SOURCE_EXTENSIONS.some((ext) => entry.name.endsWith(ext)) &&
      !entry.name.endsWith('.d.ts')
    ) {
      results.push(fullPath)
    }
  }
  return results
}

function resolveImport(fromFile, specifier) {
  let candidateBase = null

  if (specifier.startsWith('.')) {
    candidateBase = path.resolve(path.dirname(fromFile), specifier)
  } else {
    for (const alias of PATH_ALIASES) {
      if (specifier.startsWith(alias.prefix)) {
        candidateBase = path.join(alias.target, specifier.slice(alias.prefix.length))
        break
      }
    }
  }

  if (!candidateBase) return null

  const candidates = [candidateBase]
  for (const ext of SOURCE_EXTENSIONS) {
    candidates.push(candidateBase + ext)
  }
  for (const ext of SOURCE_EXTENSIONS) {
    candidates.push(path.join(candidateBase, 'index' + ext))
  }

  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return path.normalize(candidate)
    }
  }
  return null
}

function isRuntimeImportClause(importClause) {
  if (!importClause) return true // side-effect import: `import './foo'`
  if (importClause.isTypeOnly) return false
  if (importClause.name) return true // default import
  const bindings = importClause.namedBindings
  if (!bindings) return false
  if (ts.isNamespaceImport(bindings)) return true
  if (ts.isNamedImports(bindings)) {
    return bindings.elements.some((el) => !el.isTypeOnly)
  }
  return true
}

function isRuntimeExportDeclaration(node) {
  if (node.isTypeOnly) return false
  if (!node.exportClause) return true // `export * from './foo'`
  if (ts.isNamespaceExport(node.exportClause)) return true
  if (ts.isNamedExports(node.exportClause)) {
    return node.exportClause.elements.some((el) => !el.isTypeOnly)
  }
  return true
}

function extractRuntimeSpecifiers(filePath) {
  const content = fs.readFileSync(filePath, 'utf8')
  const scriptKind =
    filePath.endsWith('.tsx') || filePath.endsWith('.jsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const sourceFile = ts.createSourceFile(
    filePath,
    content,
    ts.ScriptTarget.Latest,
    true,
    scriptKind
  )
  const specifiers = new Set()

  function visit(node) {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      isRuntimeImportClause(node.importClause)
    ) {
      specifiers.add(node.moduleSpecifier.text)
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      isRuntimeExportDeclaration(node)
    ) {
      specifiers.add(node.moduleSpecifier.text)
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      specifiers.add(node.arguments[0].text)
    }
    ts.forEachChild(node, visit)
  }

  visit(sourceFile)
  return [...specifiers]
}

function normalizeCycle(cycle) {
  let minIdx = 0
  for (let i = 1; i < cycle.length; i++) {
    if (cycle[i] < cycle[minIdx]) minIdx = i
  }
  return [...cycle.slice(minIdx), ...cycle.slice(0, minIdx)]
}

function findCycles(graph) {
  const state = new Map() // undefined = unvisited, 1 = visiting, 2 = done
  const stack = []
  const stackIndex = new Map()
  const seen = new Set()
  const cycles = []

  function dfs(node) {
    state.set(node, 1)
    stackIndex.set(node, stack.length)
    stack.push(node)

    for (const neighbor of graph.get(node) ?? []) {
      const neighborState = state.get(neighbor)
      if (neighborState === 1) {
        const start = stackIndex.get(neighbor)
        const rawCycle = stack.slice(start)
        const canonical = normalizeCycle(rawCycle)
        const key = canonical.join(' -> ')
        if (!seen.has(key)) {
          seen.add(key)
          cycles.push([...canonical, canonical[0]])
        }
      } else if (!neighborState) {
        dfs(neighbor)
      }
    }

    stack.pop()
    stackIndex.delete(node)
    state.set(node, 2)
  }

  for (const node of [...graph.keys()].sort()) {
    if (!state.get(node)) dfs(node)
  }

  return cycles
}

const files = collectSourceFiles(srcDir).map((f) => path.normalize(f))
const fileSet = new Set(files)
const graph = new Map()

for (const file of files) {
  const deps = new Set()
  for (const spec of extractRuntimeSpecifiers(file)) {
    const resolved = resolveImport(file, spec)
    if (resolved && fileSet.has(resolved) && resolved !== file) {
      deps.add(resolved)
    }
  }
  graph.set(file, [...deps].sort())
}

const cycles = findCycles(graph)
const rel = (p) => path.relative(rootDir, p).replace(/\\/g, '/')

if (cycles.length > 0) {
  console.error(`Found ${cycles.length} circular import(s) in src/:`)
  for (const cycle of cycles) {
    console.error(`  - ${cycle.map(rel).join(' -> ')}`)
  }
  process.exit(1)
}

console.log(`No circular imports found across ${files.length} files in src/.`)
