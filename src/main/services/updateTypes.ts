export interface GitHubAsset {
  name: string
  browser_download_url: string
  size: number
  /** e.g. `sha256:<hex>`, computed by GitHub on upload. */
  digest?: string | null
}

export interface GitHubRelease {
  tag_name: string
  name?: string
  body?: string
  published_at: string
  html_url: string
  prerelease?: boolean
  assets: GitHubAsset[]
}
