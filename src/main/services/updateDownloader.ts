import fs from 'fs'
import path from 'path'
import { once } from 'events'
import { logger } from '../platform/logger'
import { type UpdateDownloadProgress, type UpdateReleaseInfo } from '@shared/types/updater'
import {
  UPDATE_PUBLIC_KEY,
  assertUpdateMatches,
  hashFile,
  isTrustedDownloadUrl,
  loadExpectedUpdate,
  type ExpectedUpdate
} from './updateVerification'
import type { GitHubAsset } from './updateTypes'

export interface VerifiedDownload {
  path: string
  version: string
  assetName: string
  expected: ExpectedUpdate
}

export interface LoadExpectedOptions {
  owner: string
  repo: string
  releaseAssets: GitHubAsset[]
  platform: NodeJS.Platform
  fetchFn: typeof fetch
  signal: AbortSignal
}

export async function loadExpectedForUpdate(
  update: UpdateReleaseInfo,
  options: LoadExpectedOptions
): Promise<ExpectedUpdate> {
  const asset = options.releaseAssets.find((a) => a.name === update.assetName)
  if (!asset) throw new Error('Release information is missing. Check for updates again.')
  return loadExpectedUpdate(asset, options.releaseAssets, options.platform, async (file) => {
    if (!isTrustedDownloadUrl(file.browser_download_url, options.owner, options.repo)) {
      throw new Error(`Unexpected download address for ${file.name}.`)
    }
    const res = await options.fetchFn(file.browser_download_url, {
      redirect: 'follow',
      signal: options.signal
    })
    if (!res.ok) throw new Error(`Failed to load ${file.name}: HTTP ${res.status}`)
    return res.text()
  })
}

export async function verifyUpdateFile(
  filePath: string,
  version: string,
  assetName: string,
  expected: ExpectedUpdate,
  publicKey?: string
): Promise<void> {
  assertUpdateMatches(
    await hashFile(filePath),
    expected,
    version,
    assetName,
    publicKey ?? UPDATE_PUBLIC_KEY
  )
}

export interface StreamDownloadOptions {
  update: UpdateReleaseInfo
  targetFile: string
  tempFile: string
  currentVersion: string
  owner: string
  repo: string
  releaseAssets: GitHubAsset[]
  platform: NodeJS.Platform
  publicKey?: string
  fetchFn: typeof fetch
  signal: AbortSignal
  onProgress: (progress: UpdateDownloadProgress) => void
}

/**
 * Streams the release asset to `tempFile`, verifies its hash/signature, and
 * atomically moves it to `targetFile`. Cleans up `tempFile` on failure.
 */
export async function streamAndVerifyUpdate(
  options: StreamDownloadOptions
): Promise<VerifiedDownload> {
  const { update, targetFile, tempFile, fetchFn, signal } = options
  const startTime = Date.now()
  let lastProgressTime = startTime
  let lastBytes = 0
  let fileStream: fs.WriteStream | null = null

  try {
    // Before downloading: a release that cannot be verified is not worth fetching
    const expected = await loadExpectedForUpdate(update, {
      owner: options.owner,
      repo: options.repo,
      releaseAssets: options.releaseAssets,
      platform: options.platform,
      fetchFn,
      signal
    })

    const res = await fetchFn(update.downloadUrl, {
      headers: {
        'User-Agent': `era-App/${options.currentVersion}`,
        Accept: 'application/octet-stream'
      },
      redirect: 'follow',
      signal
    })

    if (!res.ok) {
      throw new Error(`Failed to download update: HTTP ${res.status} ${res.statusText}`)
    }

    const contentLengthHeader = res.headers.get('content-length')
    const totalBytes =
      contentLengthHeader && parseInt(contentLengthHeader, 10) > 0
        ? parseInt(contentLengthHeader, 10)
        : update.assetSize || 0

    if (!res.body) {
      throw new Error('Download response body is empty.')
    }

    fileStream = fs.createWriteStream(tempFile)
    fileStream.on('error', (err) => {
      logger.warn('updater', 'Download file stream error:', err)
    })
    let bytesDownloaded = 0

    const reader = res.body.getReader()
    const throttleIntervalMs = 150

    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      if (value) {
        bytesDownloaded += value.length
        if (bytesDownloaded > expected.size) {
          throw new Error('The download is larger than the published file.')
        }
        // Lets the disk catch up, so a fast connection does not pile the installer up in memory
        if (!fileStream.write(Buffer.from(value))) await once(fileStream, 'drain', { signal })

        const now = Date.now()
        if (now - lastProgressTime >= throttleIntervalMs || bytesDownloaded === totalBytes) {
          const timeDelta = (now - lastProgressTime) / 1000
          const bytesDelta = bytesDownloaded - lastBytes
          const currentSpeed = timeDelta > 0 ? Math.round(bytesDelta / timeDelta) : 0
          const percent =
            totalBytes > 0 ? Math.min(100, Math.round((bytesDownloaded / totalBytes) * 100)) : 0
          const remainingBytes = Math.max(0, totalBytes - bytesDownloaded)
          const remainingSeconds = currentSpeed > 0 ? Math.round(remainingBytes / currentSpeed) : 0

          options.onProgress({
            bytesDownloaded,
            totalBytes,
            percent,
            bytesPerSecond: currentSpeed,
            remainingSeconds
          })

          lastProgressTime = now
          lastBytes = bytesDownloaded
        }
      }
    }

    await new Promise<void>((resolve, reject) => {
      fileStream!.end((err?: Error | null) => {
        if (err) reject(err)
        else resolve()
      })
    })

    // Verify what was actually written to disk
    await verifyUpdateFile(tempFile, update.version, update.assetName, expected, options.publicKey)
    signal.throwIfAborted()

    // Atomically move temp file to destination
    try {
      if (fs.existsSync(targetFile)) {
        fs.unlinkSync(targetFile)
      }
    } catch (err) {
      logger.debug('updater', 'Failed to unlink targetFile before rename:', err)
    }
    fs.renameSync(tempFile, targetFile)

    return {
      path: targetFile,
      version: update.version,
      assetName: update.assetName,
      expected
    }
  } catch (err) {
    if (fileStream) {
      try {
        fileStream.destroy()
      } catch (streamErr) {
        logger.debug('updater', 'Failed destroying fileStream on error:', streamErr)
      }
    }
    // Cleanup partial temp file
    try {
      if (fs.existsSync(tempFile)) {
        fs.unlinkSync(tempFile)
      }
    } catch (cleanupErr) {
      logger.debug('updater', 'Failed to clean up download temp file after error:', cleanupErr)
    }
    throw err
  }
}

export function buildUpdateTargetPath(updatesDir: string, assetName: string): string {
  return path.join(updatesDir, assetName)
}
