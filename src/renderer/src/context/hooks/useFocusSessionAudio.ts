import { useCallback } from 'react'
import { playFocusChime } from '@/lib/audio/chimes'

export interface FocusSessionAudioControls {
  playChime: (type: 'start' | 'break' | 'complete') => void
}

export function useFocusSessionAudio(): FocusSessionAudioControls {
  const playChime = useCallback((type: 'start' | 'break' | 'complete') => {
    try {
      playFocusChime(type)
    } catch (err) {
      console.warn('useFocusSessionAudio: playFocusChime failed:', err)
    }
  }, [])

  return {
    playChime
  }
}
