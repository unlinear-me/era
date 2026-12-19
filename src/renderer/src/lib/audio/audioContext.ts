let sharedAudioCtx: AudioContext | null = null
let sharedLimiter: DynamicsCompressorNode | null = null
let activeChimesCount = 0
const activeChimeTimers = new Set<ReturnType<typeof setTimeout>>()

export function getSharedAudioContext(): AudioContext | null {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return null
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioCtx({ sampleRate: 44100 })
      sharedLimiter = null
      sharedAudioCtx.onstatechange = () => {
        if (sharedAudioCtx?.state === 'closed') {
          sharedAudioCtx = null
          sharedLimiter = null
        }
      }
    }
    return sharedAudioCtx
  } catch (err) {
    console.warn('getSharedAudioContext: failed to instantiate AudioContext:', err)
    return null
  }
}

export function getMasterLimiter(ctx: AudioContext): AudioNode {
  if (sharedLimiter && sharedLimiter.context === ctx) {
    return sharedLimiter
  }
  try {
    const compressor = ctx.createDynamicsCompressor()
    const now = ctx.currentTime
    if (compressor.threshold?.setValueAtTime) {
      compressor.threshold.setValueAtTime(-1.0, now)
      compressor.knee.setValueAtTime(0, now)
      compressor.ratio.setValueAtTime(20.0, now)
      compressor.attack.setValueAtTime(0.003, now)
      compressor.release.setValueAtTime(0.1, now)
    }
    compressor.connect(ctx.destination)
    sharedLimiter = compressor
    return compressor
  } catch (err) {
    console.warn('getMasterLimiter: failed to create dynamics compressor:', err)
  }
  return ctx.destination
}

export function getActiveChimesCount(): number {
  return activeChimesCount
}

export function incrementActiveChimes(): void {
  activeChimesCount++
}

function decrementActiveChimes(): void {
  activeChimesCount = Math.max(0, activeChimesCount - 1)
}

export function scheduleChimeSuspend(delayMs: number): void {
  const timer = setTimeout(() => {
    activeChimeTimers.delete(timer)
    decrementActiveChimes()
    const ctx = getSharedAudioContext()
    if (ctx && ctx.state === 'running' && activeChimesCount === 0) {
      ctx.suspend().catch((err) => console.warn('scheduleChimeSuspend: ctx.suspend failed:', err))
    }
  }, delayMs)
  activeChimeTimers.add(timer)
}
