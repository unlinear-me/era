import { nativeImage } from 'electron'
import iconPng from '../../../build/icon.png?asset'
import iconIco from '../../../build/icon.ico?asset'
import { logger } from '../platform/logger'

function loadAppIcon(): Electron.NativeImage {
  const image = nativeImage.createFromPath(process.platform === 'win32' ? iconIco : iconPng)
  if (image.isEmpty()) logger.warn('main:window', 'Failed to load the app icon')
  return image
}

export const appIcon = loadAppIcon()
