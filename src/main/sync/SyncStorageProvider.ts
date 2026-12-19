export interface RemoteFileInfo {
  name: string
  id?: string
  modifiedTime?: string
  md5Checksum?: string
  size?: number
}

/** What the store reports about a file that was just written. */
export interface RemoteWriteResult {
  fileId?: string
  modifiedTime?: string
  md5Checksum?: string
}

export interface SyncStorageProvider {
  readonly providerId: 'google-drive' | string
  readonly name: string

  isConfigured(): boolean
  isConnected(): boolean

  connect(credentialsOrPath?: string): Promise<{ success: boolean; error?: string } | boolean>
  disconnect(): Promise<unknown>

  /** Identifies the account behind the store: the same for every device signed in to it. */
  getAccountId(syncId?: number): Promise<string>
  listRemoteFiles(syncId?: number): Promise<RemoteFileInfo[]>
  readRemoteFile(
    filename: string,
    fileId?: string,
    syncId?: number,
    signal?: AbortSignal
  ): Promise<string | null>
  writeRemoteFile(
    filename: string,
    content: string,
    fileId?: string,
    syncId?: number
  ): Promise<RemoteWriteResult>
  deleteRemoteFile?(filename: string, fileId?: string, syncId?: number): Promise<void>
}
