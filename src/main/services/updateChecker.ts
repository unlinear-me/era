import { logger } from '../platform/logger'
import { type UpdateReleaseInfo } from '@shared/types/updater'
import { isSafeAssetName, isTrustedDownloadUrl } from './updateVerification'
import type { GitHubAsset, GitHubRelease } from './updateTypes'
import { compareSemver, findMatchingAsset } from './updateReleaseUtils'

/** A check that gets no answer in this time fails instead of showing "checking" forever. */
const CHECK_TIMEOUT_MS = 30_000

export interface CheckReleaseOptions {
  owner: string
  repo: string
  currentVersion: string
  platform: NodeJS.Platform
  arch: string
  isPortable: boolean
  fetchFn: typeof fetch
}

export type CheckReleaseOutcome =
  | { kind: 'up-to-date' }
  | { kind: 'no-asset'; releaseInfo: UpdateReleaseInfo }
  | { kind: 'available'; releaseInfo: UpdateReleaseInfo; assets: GitHubAsset[] }
  | { kind: 'error'; error: string }

/** Queries GitHub Releases for the latest version and selects a compatible asset. */
export async function checkLatestRelease(
  options: CheckReleaseOptions
): Promise<CheckReleaseOutcome> {
  const { owner, repo, currentVersion, platform, arch, isPortable, fetchFn } = options
  try {
    const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/latest`
    const headers: Record<string, string> = {
      'User-Agent': `era-App/${currentVersion}`,
      Accept: 'application/vnd.github.v3+json'
    }

    logger.info('updater', `Checking for updates at ${url}...`)
    // Reading the answer counts too, so a stalled response cannot leave the check hanging
    const res = await fetchFn(url, { headers, signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) })

    if (!res.ok) {
      const errText = await res.text().catch(() => '')
      const errorMsg =
        res.status === 403
          ? 'GitHub API rate limit exceeded. Please try again later.'
          : res.status === 404
            ? 'No published release was found.'
            : `GitHub API error: ${res.status} ${res.statusText} ${errText.slice(0, 100)}`
      logger.warn('updater', errorMsg)
      return { kind: 'error', error: errorMsg }
    }

    const release = (await res.json()) as GitHubRelease
    const releaseVersion = release.tag_name?.trim() || ''

    if (compareSemver(releaseVersion, currentVersion) <= 0) {
      logger.info(
        'updater',
        `Current version (${currentVersion}) is up to date with release (${releaseVersion}).`
      )
      return { kind: 'up-to-date' }
    }

    const matchingAsset = findMatchingAsset(release.assets || [], platform, isPortable, arch)

    if (!matchingAsset) {
      logger.warn(
        'updater',
        `New release ${releaseVersion} found, but no compatible asset was published for ${platform}-${arch}.`
      )
      return {
        kind: 'no-asset',
        releaseInfo: {
          version: releaseVersion.replace(/^v/i, ''),
          releaseName: release.name || releaseVersion,
          releaseNotes: release.body || '',
          publishedAt: release.published_at,
          htmlUrl: release.html_url,
          isPrerelease: Boolean(release.prerelease),
          assetName: '',
          assetSize: 0,
          downloadUrl: ''
        }
      }
    }

    const { name, browser_download_url: downloadUrl } = matchingAsset
    if (!isSafeAssetName(name) || !isTrustedDownloadUrl(downloadUrl, owner, repo)) {
      throw new Error('The release contains an unexpected file name or download address.')
    }

    return {
      kind: 'available',
      assets: release.assets,
      releaseInfo: {
        version: releaseVersion.replace(/^v/i, ''),
        releaseName: release.name || releaseVersion,
        releaseNotes: release.body || '',
        publishedAt: release.published_at,
        htmlUrl: release.html_url,
        isPrerelease: Boolean(release.prerelease),
        assetName: matchingAsset.name,
        assetSize: matchingAsset.size,
        downloadUrl: matchingAsset.browser_download_url
      }
    }
  } catch (err: unknown) {
    const msg =
      err instanceof Error && err.name === 'TimeoutError'
        ? 'GitHub did not answer in time. Please try again later.'
        : err instanceof Error
          ? err.message
          : String(err)
    logger.error('updater', 'Failed to check for updates:', err)
    return { kind: 'error', error: msg }
  }
}
