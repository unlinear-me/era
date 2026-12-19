import type { GitHubAsset } from './updateTypes'

interface Semver {
  major: number
  minor: number
  patch: number
  prerelease?: string
}

function parseSemver(v: string): Semver | null {
  if (!v || typeof v !== 'string') return null
  const clean = v.trim().replace(/^v/i, '')
  const match = clean.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/)
  if (!match) return null
  return {
    major: parseInt(match[1], 10),
    minor: parseInt(match[2], 10),
    patch: parseInt(match[3], 10),
    prerelease: match[4]
  }
}

/** Semver precedence: numeric parts compare as numbers and rank below text, and more parts win. */
function comparePrerelease(a: string, b: string): number {
  const pa = a.split('.')
  const pb = b.split('.')
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if (pa[i] === undefined) return -1
    if (pb[i] === undefined) return 1
    const na = /^\d+$/.test(pa[i])
    const nb = /^\d+$/.test(pb[i])
    if (na && nb) {
      const diff = Number(pa[i]) - Number(pb[i])
      if (diff !== 0) return diff > 0 ? 1 : -1
    } else if (na !== nb) {
      return na ? -1 : 1
    } else if (pa[i] !== pb[i]) {
      return pa[i] < pb[i] ? -1 : 1
    }
  }
  return 0
}

export function compareSemver(v1: string, v2: string): number {
  const p1 = parseSemver(v1)
  const p2 = parseSemver(v2)
  if (!p1 && !p2) return 0
  if (!p1) return -1
  if (!p2) return 1

  if (p1.major !== p2.major) return p1.major > p2.major ? 1 : -1
  if (p1.minor !== p2.minor) return p1.minor > p2.minor ? 1 : -1
  if (p1.patch !== p2.patch) return p1.patch > p2.patch ? 1 : -1

  // Release without prerelease is higher than prerelease with identical major.minor.patch
  if (!p1.prerelease && p2.prerelease) return 1
  if (p1.prerelease && !p2.prerelease) return -1
  if (p1.prerelease && p2.prerelease) return comparePrerelease(p1.prerelease, p2.prerelease)

  return 0
}

/** The spellings of each CPU type that release file names use. */
const ARCH_NAMES: Record<string, string[]> = {
  x64: ['x64', 'amd64', 'x86_64'],
  arm64: ['arm64', 'aarch64'],
  ia32: ['ia32', 'i386', 'x86'],
  arm: ['armv7l', 'armhf'],
  universal: ['universal']
}

/** The CPU type a file name states, or null when it states none. */
function archInName(name: string): string | null {
  // Not split at "_", which belongs to "x86_64"
  const words = name.toLowerCase().split(/[-.\s]+/)
  for (const [arch, spellings] of Object.entries(ARCH_NAMES)) {
    if (spellings.some((s) => words.includes(s))) return arch
  }
  return null
}

export function findMatchingAsset(
  assets: GitHubAsset[],
  platform: NodeJS.Platform = process.platform,
  isPortable = false,
  arch: string = process.arch
): GitHubAsset | null {
  if (!assets || assets.length === 0) return null

  const fits = (a: GitHubAsset): boolean => {
    const stated = archInName(a.name)
    return stated === null || stated === arch || (stated === 'universal' && platform === 'darwin')
  }
  // Ignore signature, blockmap, yml, json, and txt metadata, and builds for another CPU. A file
  // made for this CPU comes before one that does not say
  const binaries = assets
    .filter(
      (a) =>
        !a.name.endsWith('.blockmap') &&
        !a.name.endsWith('.yml') &&
        !a.name.endsWith('.yaml') &&
        !a.name.endsWith('.txt') &&
        !a.name.endsWith('.json') &&
        !a.name.endsWith('.sig') &&
        fits(a)
    )
    .sort((a, b) => Number(archInName(b.name) !== null) - Number(archInName(a.name) !== null))

  if (platform === 'win32') {
    if (isPortable) {
      const portable = binaries.find(
        (a) => a.name.toLowerCase().includes('portable') && a.name.toLowerCase().endsWith('.exe')
      )
      // The installer must not take the place of the portable file
      return portable ?? null
    }
    // Match installer / setup
    const setup = binaries.find(
      (a) =>
        (a.name.toLowerCase().includes('setup') || a.name.toLowerCase().includes('installer')) &&
        a.name.toLowerCase().endsWith('.exe')
    )
    if (setup) return setup

    // Fallback to any .exe
    const anyExe = binaries.find((a) => a.name.toLowerCase().endsWith('.exe'))
    if (anyExe) return anyExe
  } else if (platform === 'darwin') {
    const dmg = binaries.find((a) => a.name.toLowerCase().endsWith('.dmg'))
    if (dmg) return dmg
    const zip = binaries.find((a) => a.name.toLowerCase().endsWith('.zip'))
    if (zip) return zip
  } else if (platform === 'linux') {
    const appImage = binaries.find((a) => a.name.toLowerCase().endsWith('.appimage'))
    if (appImage) return appImage
    const deb = binaries.find((a) => a.name.toLowerCase().endsWith('.deb'))
    if (deb) return deb
  }

  return null
}
