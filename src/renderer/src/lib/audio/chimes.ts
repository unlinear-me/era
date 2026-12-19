import {
  getSharedAudioContext,
  getMasterLimiter,
  incrementActiveChimes,
  scheduleChimeSuspend,
  getActiveChimesCount
} from './audioContext'

const pendingAudioTimeouts = new Set<ReturnType<typeof setTimeout>>()

function safeScheduleDisconnect(nodeA: AudioNode, nodeB?: AudioNode, delayMs: number = 500): void {
  const timer = setTimeout(() => {
    pendingAudioTimeouts.delete(timer)
    try {
      nodeA.disconnect()
      nodeB?.disconnect()
    } catch (err) {
      console.debug?.('safeScheduleDisconnect: audio node already disconnected:', err)
    }
  }, delayMs)
  pendingAudioTimeouts.add(timer)
}

export async function playFocusChime(
  type: 'start' | 'complete' | 'break' = 'complete'
): Promise<void> {
  let chimeScheduled = false
  try {
    const ctx = getSharedAudioContext()
    if (!ctx) return
    incrementActiveChimes()
    if (ctx.state !== 'running') {
      try {
        await ctx.resume()
      } catch (err) {
        console.warn('playFocusChime: ctx.resume failed (autoplay policy):', err)
      }
    }
    const limiter = getMasterLimiter(ctx)
    const now = ctx.currentTime

    if (type === 'start') {
      // Warm rising tone: F4 (349Hz) -> A4 (440Hz)
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(349.23, now)
      osc.frequency.exponentialRampToValueAtTime(523.25, now + 0.18)
      gain.gain.setValueAtTime(0.08, now)
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35)
      osc.connect(gain)
      gain.connect(limiter)
      osc.start(now)
      osc.stop(now + 0.35)
      safeScheduleDisconnect(osc, gain, 400)
      chimeScheduled = true
      scheduleChimeSuspend(450)
    } else if (type === 'break') {
      // Gentle soft two-tone descend
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(523.25, now)
      osc.frequency.exponentialRampToValueAtTime(392.0, now + 0.22)
      gain.gain.setValueAtTime(0.09, now)
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4)
      osc.connect(gain)
      gain.connect(limiter)
      osc.start(now)
      osc.stop(now + 0.4)
      safeScheduleDisconnect(osc, gain, 450)
      chimeScheduled = true
      scheduleChimeSuspend(500)
    } else {
      // Celebratory harmonic chord: C5 (523Hz), E5 (659Hz), G5 (784Hz), C6 (1046Hz)
      const notes = [
        { freq: 523.25, delay: 0, dur: 0.9, vol: 0.1 },
        { freq: 659.25, delay: 0.08, dur: 1.0, vol: 0.1 },
        { freq: 783.99, delay: 0.16, dur: 1.2, vol: 0.12 },
        { freq: 1046.5, delay: 0.24, dur: 1.4, vol: 0.09 }
      ]
      notes.forEach(({ freq, delay, dur, vol }) => {
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.type = 'sine'
        osc.frequency.value = freq
        gain.gain.setValueAtTime(vol, now + delay)
        gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur)
        osc.connect(gain)
        gain.connect(limiter)
        osc.start(now + delay)
        osc.stop(now + delay + dur)
        safeScheduleDisconnect(osc, gain, Math.round((delay + dur) * 1000 + 100))
      })
      chimeScheduled = true
      scheduleChimeSuspend(1800)
    }
  } catch (e) {
    console.warn('Audio chime playback omitted:', e)
  } finally {
    if (!chimeScheduled && getActiveChimesCount() > 0) {
      scheduleChimeSuspend(0)
    }
  }
}

export async function playBreakAlarm(urgency: number = 1): Promise<void> {
  let alarmScheduled = false
  try {
    const ctx = getSharedAudioContext()
    if (!ctx) return
    incrementActiveChimes()
    if (ctx.state !== 'running') {
      try {
        await ctx.resume()
      } catch (err) {
        console.warn('playBreakAlarm: ctx.resume failed (autoplay policy):', err)
      }
    }
    const limiter = getMasterLimiter(ctx)
    const now = ctx.currentTime

    if (urgency >= 3) {
      // High urgency: triple pulsing warning tone (880Hz, 880Hz, 1046.5Hz)
      const beeps = [
        { freq: 880, delay: 0, dur: 0.15 },
        { freq: 880, delay: 0.22, dur: 0.15 },
        { freq: 1046.5, delay: 0.44, dur: 0.25 }
      ]
      beeps.forEach(({ freq, delay, dur }) => {
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.type = 'triangle'
        osc.frequency.value = freq
        gain.gain.setValueAtTime(0.12, now + delay)
        gain.gain.exponentialRampToValueAtTime(0.001, now + delay + dur)
        osc.connect(gain)
        gain.connect(limiter)
        osc.start(now + delay)
        osc.stop(now + delay + dur)
        safeScheduleDisconnect(osc, gain, Math.round((delay + dur) * 1000 + 100))
      })
      alarmScheduled = true
      scheduleChimeSuspend(850)
    } else if (urgency === 2) {
      // Moderate urgency: double descending pulse (659Hz -> 523Hz)
      const beeps = [
        { freq: 659.25, delay: 0, dur: 0.18 },
        { freq: 523.25, delay: 0.25, dur: 0.28 }
      ]
      beeps.forEach(({ freq, delay, dur }) => {
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.type = 'sine'
        osc.frequency.value = freq
        gain.gain.setValueAtTime(0.1, now + delay)
        gain.gain.exponentialRampToValueAtTime(0.001, now + delay + dur)
        osc.connect(gain)
        gain.connect(limiter)
        osc.start(now + delay)
        osc.stop(now + delay + dur)
        safeScheduleDisconnect(osc, gain, Math.round((delay + dur) * 1000 + 100))
      })
      alarmScheduled = true
      scheduleChimeSuspend(650)
    } else {
      // Low urgency: gentle break chime
      await playFocusChime('break')
    }
  } catch (e) {
    console.warn('Break alarm audio omitted:', e)
  } finally {
    if (!alarmScheduled && getActiveChimesCount() > 0) {
      scheduleChimeSuspend(0)
    }
  }
}
