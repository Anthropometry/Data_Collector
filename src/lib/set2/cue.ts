/**
 * F9: a short beep and vibration on each "3, 2, 1" and on the photo, so the collector can watch the
 * person instead of the screen. Phones without sound or vibration simply stay quiet; nothing throws.
 */
export type Cue = (kind: 'tick' | 'shot') => void

let audio: AudioContext | null = null

export const browserCue: Cue = (kind) => {
  try {
    navigator.vibrate?.(kind === 'shot' ? 150 : 60)
  } catch {
    // no vibration on this phone
  }
  try {
    const Ctx = (globalThis as { AudioContext?: typeof AudioContext }).AudioContext
    if (!Ctx) return
    audio ??= new Ctx()
    const osc = audio.createOscillator()
    const gain = audio.createGain()
    osc.frequency.value = kind === 'shot' ? 1320 : 880
    gain.gain.value = 0.08
    osc.connect(gain)
    gain.connect(audio.destination)
    const t = audio.currentTime
    osc.start(t)
    osc.stop(t + (kind === 'shot' ? 0.18 : 0.08))
  } catch {
    // no sound on this phone
  }
}
