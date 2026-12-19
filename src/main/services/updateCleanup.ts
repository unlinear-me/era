import fs from 'fs'
import path from 'path'
import { logger } from '../platform/logger'
import { type CleanCacheResult } from '@shared/types/logging'
import type { SettingsRepository } from '../repositories/SettingsRepository'
import { compareSemver } from './updateReleaseUtils'

/**
 * Cleans old versions, orphaned partial downloads, and stale cache artifacts.
 */
export function cleanOldUpdateVersions(
  updatesDir: string,
  downloadedFilePath: string | null,
  activeTempFile: string | null
): CleanCacheResult {
  let freedBytes = 0
  const cleanedFiles: string[] = []

  try {
    if (fs.existsSync(updatesDir)) {
      const entries = fs.readdirSync(updatesDir)
      const currentPendingFile = downloadedFilePath ? path.basename(downloadedFilePath) : null

      for (const file of entries) {
        const filePath = path.join(updatesDir, file)
        try {
          if (filePath === activeTempFile) continue
          const stat = fs.statSync(filePath)
          // Remove .download or .tmp partial files
          if (file.endsWith('.download') || file.endsWith('.tmp') || file.endsWith('.partial')) {
            fs.unlinkSync(filePath)
            freedBytes += stat.size
            cleanedFiles.push(file)
            continue
          }

          // Remove previous installers that are not the currently pending install
          if (
            file !== currentPendingFile &&
            (file.endsWith('.exe') ||
              file.endsWith('.dmg') ||
              file.endsWith('.AppImage') ||
              file.endsWith('.deb') ||
              file.endsWith('.zip'))
          ) {
            fs.unlinkSync(filePath)
            freedBytes += stat.size
            cleanedFiles.push(file)
          }
        } catch (fileErr) {
          logger.debug('updater', `Failed to delete update file ${filePath}:`, fileErr)
        }
      }
    }
  } catch (err) {
    logger.warn('updater', 'Error cleaning updates directory:', err)
  }

  return {
    success: true,
    freedBytes,
    cleanedFiles
  }
}

/**
 * Handles post-update first-run cleanup.
 * If currentVersion is newer than lastRunVersion, era was upgraded!
 * Automatically clears all obsolete installer files from the updates cache and saves currentVersion.
 */
export function handlePostUpdateCleanup(
  settingsRepo: SettingsRepository,
  currentVersion: string,
  cleanOldVersions: () => CleanCacheResult
): void {
  try {
    const settings = settingsRepo.getSettings()
    const lastRun = settings.lastRunVersion

    if (lastRun && compareSemver(currentVersion, lastRun) > 0) {
      logger.info(
        'updater',
        `era successfully upgraded from v${lastRun} to v${currentVersion}. Purging previous installer artifacts...`
      )
      const res = cleanOldVersions()
      logger.info(
        'updater',
        `Post-update cleanup freed ${(res.freedBytes / (1024 * 1024)).toFixed(1)} MB.`
      )
    }

    settingsRepo.patchSettings({ lastRunVersion: currentVersion })
  } catch (err) {
    logger.warn('updater', 'Failed to run post-update cleanup:', err)
  }
}
