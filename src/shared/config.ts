export const SUPPORT_EMAIL =
  (typeof process !== 'undefined' && process.env && process.env.SUPPORT_EMAIL) ||
  'support@unlinear.me'

export const GITHUB_REPO = {
  owner: 'unlinear-me',
  repo: 'era'
} as const

export const APP_IDENTITY = {
  prodId: 'me.unlinear.era',
  devId: 'me.unlinear.era.dev',
  prodShortcut: 'era.lnk',
  devShortcut: 'era (dev).lnk'
} as const

export const GOOGLE_OAUTH = {
  clientId:
    (typeof process !== 'undefined' && process.env && process.env.GOOGLE_OAUTH_CLIENT_ID) ||
    undefined,
  clientSecret:
    (typeof process !== 'undefined' && process.env && process.env.GOOGLE_OAUTH_CLIENT_SECRET) ||
    undefined
} as const

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(GOOGLE_OAUTH.clientId)
}
