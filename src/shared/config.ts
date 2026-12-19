export const SUPPORT_EMAIL =
  (typeof process !== 'undefined' && process.env && process.env.SUPPORT_EMAIL) ||
  'support@unlinear.me'

export const DEFAULT_OAUTH_REDIRECT_URI = 'era://oauth2callback'

export const GOOGLE_OAUTH = {
  clientId:
    (typeof process !== 'undefined' && process.env && process.env.GOOGLE_OAUTH_CLIENT_ID) ||
    undefined,
  clientSecret:
    (typeof process !== 'undefined' && process.env && process.env.GOOGLE_OAUTH_CLIENT_SECRET) ||
    undefined,
  redirectUri:
    (typeof process !== 'undefined' && process.env && process.env.GOOGLE_OAUTH_REDIRECT_URI) ||
    DEFAULT_OAUTH_REDIRECT_URI
} as const

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(GOOGLE_OAUTH.clientId && GOOGLE_OAUTH.redirectUri)
}
