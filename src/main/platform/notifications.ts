import { Notification, nativeImage } from 'electron'
import icon from '../../../build/icon.png?asset'
import { logger } from './logger'

/** What a notification is about. A new one replaces only an older one of the same kind. */
export type NotificationKind = 'check-in' | 'break-reminder' | 'shortcut' | 'drive' | 'crash'

interface FallbackNotificationOptions {
  kind: NotificationKind
  title?: string
  body?: string
  onClick?: () => void
}

/** Also keeps each one referenced, so its click handler is not garbage collected. */
const activeNotifications = new Map<NotificationKind, Notification>()

export function showNativeNotification(options: FallbackNotificationOptions): boolean {
  try {
    if (!Notification.isSupported()) {
      return false
    }

    closeNativeNotification(options.kind)

    const title = options.title || 'era Check-in'
    const body = options.body || 'Time to review your progress or take a quick break.'

    let notifIcon: Electron.NativeImage | undefined
    try {
      const img = nativeImage.createFromPath(icon)
      if (!img.isEmpty()) {
        notifIcon = img
      }
    } catch (err) {
      logger.debug('notification', 'Failed to resolve notification icon:', err)
    }

    const notification = new Notification({
      title,
      body,
      icon: notifIcon,
      silent: false
    })

    if (options.onClick) {
      notification.on('click', () => {
        options.onClick?.()
      })
    }

    notification.on('close', () => {
      if (activeNotifications.get(options.kind) === notification) {
        activeNotifications.delete(options.kind)
      }
    })
    notification.show()
    activeNotifications.set(options.kind, notification)
    return true
  } catch (err) {
    logger.warn('notification', 'Failed to display native OS notification:', err)
    return false
  }
}

export function closeNativeNotification(kind: NotificationKind): void {
  const notification = activeNotifications.get(kind)
  if (!notification) return
  activeNotifications.delete(kind)
  try {
    notification.close()
  } catch (err) {
    logger.debug('notification', 'Error closing native notification:', err)
  }
}
