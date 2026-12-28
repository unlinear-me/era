import {
  getSharedAudioContext,
  getMasterLimiter,
  incrementActiveChimes,
  scheduleChimeSuspend,
  getActiveChimesCount
} from './audioContext'

interface ToneSpec {
  freq: number
  endFreq?: number
  delay?: number
  dur: number
  vol: number
  minVol?: number
  wave?: OscillatorType
}

function safeScheduleDisconnect(nodeA: AudioNode, nodeB?: AudioNode, delayMs = 500): void {
  setTimeout(() => {
    try {
      nodeA.disconnect()
      nodeB?.disconnect()
    } catch (err) {
      console.debug?.('safeScheduleDisconnect: audio node already disconnected:', err)
    }
  }, delayMs)
}

async function playToneSequence(
  tones: ToneSpec[],
  suspendDelayMs: number,
  label: string
): Promise<void> {
  let scheduled = false
  try {
    const ctx = getSharedAudioContext()
    if (!ctx) return
    incrementActiveChimes()
    if (ctx.state !== 'running') {
      try {
        await ctx.resume()
      } catch (err) {
        console.warn(`${label}: ctx.resume failed (autoplay policy):`, err)
      }
    }
    const limiter = getMasterLimiter(ctx)
    const now = ctx.currentTime

    for (const { freq, endFreq, delay = 0, dur, vol, minVol = 0.001, wave = 'sine' } of tones) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = wave
      if (endFreq !== undefined) {
        osc.frequency.setValueAtTime(freq, now + delay)
        osc.frequency.exponentialRampToValueAtTime(endFreq, now + delay + dur * 0.55)
      } else {
        osc.frequency.value = freq
      }
      gain.gain.setValueAtTime(vol, now + delay)
      gain.gain.exponentialRampToValueAtTime(minVol, now + delay + dur)
      osc.connect(gain)
      gain.connect(limiter)
      osc.start(now + delay)
      osc.stop(now + delay + dur)
      safeScheduleDisconnect(osc, gain, Math.round((delay + dur) * 1000 + 100))
    }
    scheduled = true
    scheduleChimeSuspend(suspendDelayMs)
  } catch (e) {
    console.warn(`${label}: audio playback omitted:`, e)
  } finally {
    if (!scheduled && getActiveChimesCount() > 0) {
      scheduleChimeSuspend(0)
    }
  }
}

export async function playFocusChime(
  type: 'start' | 'complete' | 'break' = 'complete'
): Promise<void> {
  if (type === 'start') {
    await playToneSequence(
      [{ freq: 349.23, endFreq: 523.25, dur: 0.35, vol: 0.08 }],
      450,
      'playFocusChime'
    )
  } else if (type === 'break') {
    await playToneSequence(
      [{ freq: 523.25, endFreq: 392.0, dur: 0.4, vol: 0.09 }],
      500,
      'playFocusChime'
    )
  } else {
    await playToneSequence(
      [
        { freq: 523.25, delay: 0, dur: 0.9, vol: 0.1, minVol: 0.0001 },
        { freq: 659.25, delay: 0.08, dur: 1.0, vol: 0.1, minVol: 0.0001 },
        { freq: 783.99, delay: 0.16, dur: 1.2, vol: 0.12, minVol: 0.0001 },
        { freq: 1046.5, delay: 0.24, dur: 1.4, vol: 0.09, minVol: 0.0001 }
      ],
      1800,
      'playFocusChime'
    )
  }
}

export async function playBreakAlarm(urgency = 1): Promise<void> {
  if (urgency >= 3) {
    await playToneSequence(
      [
        { freq: 880, delay: 0, dur: 0.15, vol: 0.12, wave: 'triangle' },
        { freq: 880, delay: 0.22, dur: 0.15, vol: 0.12, wave: 'triangle' },
        { freq: 1046.5, delay: 0.44, dur: 0.25, vol: 0.12, wave: 'triangle' }
      ],
      850,
      'playBreakAlarm'
    )
  } else if (urgency === 2) {
    await playToneSequence(
      [
        { freq: 659.25, delay: 0, dur: 0.18, vol: 0.1 },
        { freq: 523.25, delay: 0.25, dur: 0.28, vol: 0.1 }
      ],
      650,
      'playBreakAlarm'
    )
  } else {
    await playFocusChime('break')
  }
}
