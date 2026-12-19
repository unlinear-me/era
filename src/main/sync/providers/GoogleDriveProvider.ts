import type { drive_v3 } from '../driveClient'
import { withRetry } from '../syncUtils'
import { isGoogleOAuthConfigured } from '@shared/config'
import { logger } from '../../platform/logger'
import type { SyncStorageProvider, RemoteFileInfo, RemoteWriteResult } from '../SyncStorageProvider'

export interface GoogleDriveProviderOptions {
  getDriveClient: () => drive_v3.Drive | null
  isConnected: () => boolean
}

function toWriteResult(file?: drive_v3.Schema$File): RemoteWriteResult {
  return {
    fileId: file?.id || undefined,
    modifiedTime: file?.modifiedTime || undefined,
    md5Checksum: file?.md5Checksum || undefined
  }
}

export class GoogleDriveProvider implements SyncStorageProvider {
  public readonly providerId = 'google-drive'
  public readonly name = 'Google Drive'
  private getDrive: () => drive_v3.Drive | null
  private checkConnected: () => boolean
  /**
   * Older copies of a file name that the last listing found next to the newest one (two devices
   * created it at once). Removed once this device has written that file, which then holds its
   * merge; the device that wrote a removed copy sees the file change and uploads its entries again.
   */
  private duplicateIds = new Map<string, string[]>()

  constructor(options: GoogleDriveProviderOptions) {
    this.getDrive = options.getDriveClient
    this.checkConnected = options.isConnected
  }

  public isConfigured(): boolean {
    return isGoogleOAuthConfigured()
  }

  public isConnected(): boolean {
    return Boolean(this.checkConnected() && this.getDrive())
  }

  public async connect(): Promise<{ success: boolean; error?: string }> {
    return { success: this.isConnected() }
  }

  public async disconnect(): Promise<void> {
    // No-op for the provider itself
  }

  public async getAccountId(): Promise<string> {
    const drive = this.getDrive()
    if (!drive) throw new Error('Google Drive client is not initialized')
    return withRetry(() => drive.about.getPermissionId())
  }

  public async listRemoteFiles(): Promise<RemoteFileInfo[]> {
    const drive = this.getDrive()
    // An empty listing would look like an empty cloud
    if (!drive) throw new Error('Google Drive client is not initialized')

    const allFiles: drive_v3.Schema$File[] = []
    let pageToken: string | undefined

    do {
      const res = await withRetry(() =>
        drive.files.list({
          q: `'appDataFolder' in parents and trashed=false`,
          spaces: 'appDataFolder',
          fields: 'nextPageToken, files(id, name, modifiedTime, md5Checksum, size)',
          pageSize: 1000,
          pageToken
        })
      )
      if (res.data.files) allFiles.push(...res.data.files)
      pageToken = res.data.nextPageToken ?? undefined
    } while (pageToken)

    this.duplicateIds.clear()
    const filesByName = new Map<string, drive_v3.Schema$File[]>()
    const unnamedFiles: drive_v3.Schema$File[] = []

    for (const f of allFiles) {
      if (f.name) {
        const list = filesByName.get(f.name) || []
        list.push(f)
        filesByName.set(f.name, list)
      } else {
        unnamedFiles.push(f)
      }
    }

    const deduplicated: RemoteFileInfo[] = unnamedFiles.map((f) => {
      const rawSize = (f as { size?: string | number }).size
      return {
        name: f.name || '',
        id: f.id || undefined,
        modifiedTime: f.modifiedTime || undefined,
        md5Checksum: f.md5Checksum || undefined,
        size:
          typeof rawSize === 'string'
            ? Number(rawSize)
            : typeof rawSize === 'number'
              ? rawSize
              : undefined
      }
    })

    for (const [name, files] of filesByName.entries()) {
      if (files.length === 1) {
        const f = files[0]
        const rawSize = (f as { size?: string | number }).size
        deduplicated.push({
          name: f.name || name,
          id: f.id || undefined,
          modifiedTime: f.modifiedTime || undefined,
          md5Checksum: f.md5Checksum || undefined,
          size:
            typeof rawSize === 'string'
              ? Number(rawSize)
              : typeof rawSize === 'number'
                ? rawSize
                : undefined
        })
      } else {
        files.sort((a, b) => {
          const tA = a.modifiedTime ? new Date(a.modifiedTime).getTime() : 0
          const tB = b.modifiedTime ? new Date(b.modifiedTime).getTime() : 0
          return tB - tA
        })
        const newest = files[0]
        const duplicateIds = files.slice(1).flatMap((f) => (f.id ? [f.id] : []))
        if (duplicateIds.length > 0) this.duplicateIds.set(name, duplicateIds)
        const rawSize = (newest as { size?: string | number }).size
        deduplicated.push({
          name: newest.name || name,
          id: newest.id || undefined,
          modifiedTime: newest.modifiedTime || undefined,
          md5Checksum: newest.md5Checksum || undefined,
          size:
            typeof rawSize === 'string'
              ? Number(rawSize)
              : typeof rawSize === 'number'
                ? rawSize
                : undefined
        })
      }
    }

    return deduplicated
  }

  public async readRemoteFile(
    _filename: string,
    fileId?: string,
    _syncId?: number,
    signal?: AbortSignal
  ): Promise<string | null> {
    const drive = this.getDrive()
    if (!drive || !fileId) return null

    // A cancelled sync stops waiting, and stops the download itself
    const res = await withRetry(() => {
      signal?.throwIfAborted()
      return drive.files.get({ fileId, alt: 'media' }, { signal })
    })
    return res.data
  }

  public async writeRemoteFile(
    filename: string,
    content: string,
    fileId?: string
  ): Promise<RemoteWriteResult> {
    const drive = this.getDrive()
    if (!drive) throw new Error('Google Drive client is not initialized')

    if (fileId) {
      const res = await withRetry(() =>
        drive.files.update({
          fileId,
          media: { mimeType: 'application/json', body: content },
          fields: 'id, modifiedTime, md5Checksum'
        })
      )
      await this.removeDuplicates(drive, filename)
      return { ...toWriteResult(res?.data), fileId: res?.data?.id || fileId }
    } else {
      const res = await withRetry(() =>
        drive.files.create({
          requestBody: { name: filename, parents: ['appDataFolder'] },
          media: { mimeType: 'application/json', body: content },
          fields: 'id, modifiedTime, md5Checksum'
        })
      )
      return toWriteResult(res?.data)
    }
  }

  private async removeDuplicates(drive: drive_v3.Drive, filename: string): Promise<void> {
    const ids = this.duplicateIds.get(filename)
    if (!ids) return
    this.duplicateIds.delete(filename)
    for (const id of ids) {
      try {
        await withRetry(() => drive.files.delete({ fileId: id }))
      } catch (err) {
        logger.warn('sync:google-drive', `Failed to delete duplicate file ${id}:`, err)
      }
    }
  }

  public async deleteRemoteFile(_filename: string, fileId?: string): Promise<void> {
    const drive = this.getDrive()
    if (!drive || !fileId) return
    await withRetry(() => drive.files.delete({ fileId }))
  }
}
