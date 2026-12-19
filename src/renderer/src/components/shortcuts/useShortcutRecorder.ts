import { useState, useEffect, useCallback, useRef } from 'react'
import { useToast } from '@/lib/useToast'
import {
  formatAcceleratorForDisplay,
  keyboardEventToAccelerator,
  checkShortcutConflict
} from '@shared/shortcuts'

export interface UseShortcutRecorderResult {
  customShortcuts: Record<string, string>
  editingId: string | null
  heldModifiers: string[]
  needsModifier: boolean
  conflictInfo: { hasConflict: boolean; conflictingLabel?: string } | null
  startEdit: (id: string) => void
  cancelEdit: () => void
  saveShortcut: (id: string, newAccelerator: string) => Promise<void>
  resetShortcut: (id: string) => Promise<void>
  resetAllShortcuts: () => Promise<void>
}

export function useShortcutRecorder(isOpen: boolean, isMac: boolean): UseShortcutRecorderResult {
  const toast = useToast()
  const [customShortcuts, setCustomShortcuts] = useState<Record<string, string>>({})
  const [editingId, setEditingId] = useState<string | null>(null)
  const [heldModifiers, setHeldModifiers] = useState<string[]>([])
  const [needsModifier, setNeedsModifier] = useState(false)
  const [conflictInfo, setConflictInfo] = useState<{
    hasConflict: boolean
    conflictingLabel?: string
  } | null>(null)

  const hasLoadedSettingsRef = useRef(false)

  useEffect(() => {
    if (isOpen && !hasLoadedSettingsRef.current) {
      hasLoadedSettingsRef.current = true
      window.api.settings
        .get()
        .then((settings) => {
          if (settings?.customShortcuts && Object.keys(settings.customShortcuts).length > 0) {
            setCustomShortcuts((prev) => ({
              ...settings.customShortcuts,
              ...prev
            }))
          }
        })
        .catch((err) => {
          console.warn('Failed to load settings customShortcuts:', err)
        })
    }
  }, [isOpen])

  const cancelEdit = useCallback((): void => {
    setEditingId(null)
    setHeldModifiers([])
    setConflictInfo(null)
  }, [])

  const startEdit = useCallback((id: string): void => {
    setEditingId(id)
    setNeedsModifier(false)
    setHeldModifiers([])
    setConflictInfo(null)
  }, [])

  const saveShortcut = useCallback(
    async (id: string, newAccelerator: string): Promise<void> => {
      const updated = { ...customShortcuts, [id]: newAccelerator }
      setCustomShortcuts(updated)
      cancelEdit()

      try {
        await window.api.settings.patch({ customShortcuts: updated })
        toast.success(
          newAccelerator === 'none'
            ? 'Shortcut disabled'
            : `Saved as ${formatAcceleratorForDisplay(newAccelerator, isMac).join('+')}`
        )
      } catch (err) {
        console.error('Failed to patch shortcut setting:', err)
        toast.error('Failed to save shortcut')
      }
    },
    [customShortcuts, isMac, toast, cancelEdit]
  )

  const resetShortcut = useCallback(
    async (id: string): Promise<void> => {
      const updated = { ...customShortcuts }
      delete updated[id]
      setCustomShortcuts(updated)
      if (editingId === id) {
        cancelEdit()
      }

      try {
        await window.api.settings.patch({ customShortcuts: updated })
        toast.success('Shortcut restored to default')
      } catch (err) {
        console.error('Failed to reset shortcut:', err)
        toast.error('Failed to reset shortcut')
      }
    },
    [customShortcuts, editingId, cancelEdit, toast]
  )

  const resetAllShortcuts = useCallback(async (): Promise<void> => {
    setCustomShortcuts({})
    cancelEdit()

    try {
      await window.api.settings.patch({ customShortcuts: {} })
      toast.success('All shortcuts restored to defaults')
    } catch (err) {
      console.error('Failed to reset all shortcuts:', err)
      toast.error('Failed to reset shortcuts')
    }
  }, [cancelEdit, toast])

  useEffect(() => {
    if (!editingId) return

    const readModifiers = (e: KeyboardEvent): string[] => {
      const mods: string[] = []
      if (e.ctrlKey || e.metaKey) mods.push(isMac ? '⌘' : 'Ctrl')
      if (e.altKey) mods.push(isMac ? '⌥' : 'Alt')
      if (e.shiftKey) mods.push(isMac ? '⇧' : 'Shift')
      return mods
    }

    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        cancelEdit()
        return
      }

      if (
        (e.key === 'Backspace' || e.key === 'Delete') &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.shiftKey &&
        !e.metaKey
      ) {
        e.preventDefault()
        e.stopPropagation()
        void saveShortcut(editingId, 'none')
        return
      }

      const mods = readModifiers(e)
      setHeldModifiers(mods)

      const acc = keyboardEventToAccelerator(e)
      setNeedsModifier(!acc && mods.length === 0)
      if (acc) {
        e.preventDefault()
        e.stopPropagation()

        const conflict = checkShortcutConflict(acc, editingId, customShortcuts, isMac)
        if (conflict.hasConflict) {
          setConflictInfo(conflict)
          return
        }

        void saveShortcut(editingId, acc)
      }
    }

    const handleKeyUp = (e: KeyboardEvent): void => {
      setHeldModifiers(readModifiers(e))
    }

    window.addEventListener('keydown', handleKeyDown, true)
    window.addEventListener('keyup', handleKeyUp, true)
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true)
      window.removeEventListener('keyup', handleKeyUp, true)
    }
  }, [editingId, isMac, customShortcuts, saveShortcut, cancelEdit])

  return {
    customShortcuts,
    editingId,
    heldModifiers,
    needsModifier,
    conflictInfo,
    startEdit,
    cancelEdit,
    saveShortcut,
    resetShortcut,
    resetAllShortcuts
  }
}
