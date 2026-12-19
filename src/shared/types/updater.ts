export interface UpdateReleaseInfo {
  version: string
  releaseName: string
  releaseNotes: string
  publishedAt: string
  htmlUrl: string
  isPrerelease: boolean
  assetName: string
  assetSize: number
  downloadUrl: string
}

export interface UpdateDownloadProgress {
  bytesDownloaded: number
  totalBytes: number
  percent: number
  bytesPerSecond: number
  remainingSeconds: number
}

export interface UpdateState {
  status:
    | 'idle'
    | 'checking'
    | 'available'
    | 'not-available'
    | 'downloading'
    | 'downloaded'
    | 'installing'
    | 'error'
  currentVersion: string
  availableUpdate?: UpdateReleaseInfo | null
  progress?: UpdateDownloadProgress | null
  error?: string | null
  lastCheckedAt?: number | null
  downloadedFilePath?: string | null
}

export interface InstallUpdateOptions {
  silent?: boolean
}
