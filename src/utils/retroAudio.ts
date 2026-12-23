let audioCtx: AudioContext | null = null;
let bgmTimerId: number | null = null;
let bgmMasterGain: GainNode | null = null;
let bgmRunning = false;
let bgmDesired = false;
let bgmStep = 0;
let bgmStateListeners = new Set<(playing: boolean) => void>();

function notifyBgmState(): void {
  for (const listener of bgmStateListeners) {
    listener(bgmRunning);
  }
}

export function subscribeHomeMusicState(listener: (playing: boolean) => void): () => void {
  bgmStateListeners.add(listener);
  listener(bgmRunning);
  return () => {
    bgmStateListeners.delete(listener);
  };
}

function attachStateListener(ctx: AudioContext): void {
  ctx.addEventListener('statechange', () => {
    if (ctx.state === 'running' && bgmDesired && !bgmRunning) {
      beginBgmLoop(ctx);
    } else if (ctx.state !== 'running' && bgmRunning) {
      if (bgmTimerId !== null) {
        window.clearInterval(bgmTimerId);
        bgmTimerId = null;
      }
      bgmRunning = false;
      notifyBgmState();
    }
  });
}

function playSilentUnlockBuffer(ctx: AudioContext): void {
  try {
    const buffer = ctx.createBuffer(1, 1, 22050);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start(0);
  } catch {
    // ignore unlock buffer errors
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) {
    return null;
  }
  if (!audioCtx) {
    audioCtx = new Ctx();
    attachStateListener(audioCtx);
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => undefined);
  }
  return audioCtx;
}

const BUILD_NOTES = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99];
const DECONSTRUCT_NOTES = [...BUILD_NOTES].reverse();

function scheduleBlockTicks(
  notes: number[],
  totalDurationSec: number,
  type: OscillatorType,
  peakGain: number
) {
  const ctx = getAudioContext();
  if (!ctx) {
    return;
  }

  const now = ctx.currentTime + 0.01;
  const step = notes.length > 1 ? totalDurationSec / (notes.length - 1) : 0;

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(1900, now);
  filter.connect(ctx.destination);

  notes.forEach((freq, idx) => {
    const start = now + idx * step;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    osc.frequency.exponentialRampToValueAtTime(
      type === 'square' ? freq * 1.03 : freq * 0.96,
      start + 0.055
    );

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(peakGain, start + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.075);

    osc.connect(gain);
    gain.connect(filter);

    osc.start(start);
    osc.stop(start + 0.085);
  });
}

function playToneSequence(
  steps: Array<{
    freq: number;
    endFreq?: number;
    delay?: number;
    duration: number;
    type: OscillatorType;
    gain: number;
  }>,
  filterFreq = 2400
): void {
  const ctx = getAudioContext();
  if (!ctx) {
    return;
  }
  const now = ctx.currentTime + 0.005;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(filterFreq, now);
  filter.connect(ctx.destination);

  for (const step of steps) {
    const start = now + (step.delay ?? 0);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = step.type;
    osc.frequency.setValueAtTime(step.freq, start);
    if (step.endFreq) {
      osc.frequency.exponentialRampToValueAtTime(step.endFreq, start + step.duration);
    }

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(step.gain, start + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + step.duration);

    osc.connect(gain);
    gain.connect(filter);

    osc.start(start);
    osc.stop(start + step.duration + 0.02);
  }
}

export function playBlocksBuildSound(): void {
  try {
    scheduleBlockTicks(BUILD_NOTES, 0.5, 'square', 0.032);
    scheduleBlockTicks(
      BUILD_NOTES.map((f) => f * 0.5),
      0.5,
      'triangle',
      0.04
    );
  } catch {
    // ignore audio playback errors
  }
}

export function playBlocksDeconstructSound(): void {
  try {
    scheduleBlockTicks(DECONSTRUCT_NOTES, 0.52, 'triangle', 0.05);
    scheduleBlockTicks(
      DECONSTRUCT_NOTES.map((f) => f * 1.5),
      0.52,
      'sine',
      0.02
    );
  } catch {
    // ignore audio playback errors
  }
}

/** Crisp 8-bit menu tap for buttons, links, tabs, and accordions. */
export function playButtonClickSound(): void {
  try {
    playToneSequence(
      [
        { freq: 587.33, endFreq: 783.99, duration: 0.055, type: 'square', gain: 0.028 },
        { freq: 1174.66, duration: 0.04, type: 'triangle', gain: 0.022 },
      ],
      2200
    );
  } catch {
    // ignore audio playback errors
  }
}

/** Bright retro confirm chime for primary actions and modals. */
export function playConfirmSound(): void {
  try {
    playToneSequence(
      [
        { freq: 523.25, duration: 0.065, type: 'square', gain: 0.026 },
        { freq: 659.25, delay: 0.055, duration: 0.075, type: 'square', gain: 0.026 },
        { freq: 1046.5, delay: 0.055, duration: 0.11, type: 'triangle', gain: 0.032 },
      ],
      2600
    );
  } catch {
    // ignore audio playback errors
  }
}

/** Soft descending blip when going back, closing, or signing out. */
export function playBackSound(): void {
  try {
    playToneSequence(
      [
        { freq: 523.25, endFreq: 392.0, duration: 0.065, type: 'triangle', gain: 0.045 },
        { freq: 392.0, endFreq: 293.66, delay: 0.05, duration: 0.08, type: 'square', gain: 0.02 },
      ],
      1800
    );
  } catch {
    // ignore audio playback errors
  }
}

/** Distinct toggle chime for selecting/unselecting games. */
export function playSelectSound(selected: boolean): void {
  try {
    if (selected) {
      playToneSequence(
        [
          { freq: 659.25, duration: 0.05, type: 'square', gain: 0.026 },
          { freq: 987.77, delay: 0.045, duration: 0.09, type: 'triangle', gain: 0.038 },
        ],
        2800
      );
    } else {
      playToneSequence(
        [
          { freq: 440.0, endFreq: 329.63, duration: 0.075, type: 'triangle', gain: 0.038 },
        ],
        1900
      );
    }
  } catch {
    // ignore audio playback errors
  }
}

/** Low retro nudge when an action is blocked (e.g., max games reached or invalid input). */
export function playErrorSound(): void {
  try {
    playToneSequence(
      [
        { freq: 220.0, endFreq: 196.0, duration: 0.09, type: 'square', gain: 0.028 },
        { freq: 164.81, endFreq: 146.83, delay: 0.09, duration: 0.13, type: 'square', gain: 0.026 },
      ],
      1100
    );
  } catch {
    // ignore audio playback errors
  }
}

/** Short celebratory retro fanfare after successfully casting a vote. */
export function playVoteFanfareSound(): void {
  try {
    playToneSequence(
      [
        { freq: 523.25, delay: 0.0, duration: 0.09, type: 'square', gain: 0.026 },
        { freq: 659.25, delay: 0.08, duration: 0.09, type: 'square', gain: 0.026 },
        { freq: 783.99, delay: 0.16, duration: 0.09, type: 'square', gain: 0.026 },
        { freq: 1046.5, delay: 0.24, duration: 0.36, type: 'triangle', gain: 0.045 },
        { freq: 1318.51, delay: 0.24, duration: 0.34, type: 'sine', gain: 0.026 },
        { freq: 523.25, delay: 0.24, duration: 0.32, type: 'triangle', gain: 0.028 },
      ],
      2800
    );
  } catch {
    // ignore audio playback errors
  }
}

// ---------------------------------------------------------------------------
// 5 original retro home screen loops (all synthesized locally via Web Audio)
// ---------------------------------------------------------------------------

export type HomeTrackId = 'save-room' | 'gameboy' | 'lofi' | 'synthwave' | 'taverna';

export interface HomeTrackOption {
  id: HomeTrackId;
  label: string;
  subtitle: string;
}

export const HOME_TRACKS: HomeTrackOption[] = [
  {
    id: 'save-room',
    label: 'Save Room 16-bit',
    subtitle: 'Arpejos espaciais com eco',
  },
  {
    id: 'gameboy',
    label: 'Game Boy 8-bit',
    subtitle: 'Portátil clássico aconchegante',
  },
  {
    id: 'lofi',
    label: 'Lo-fi Madrugada',
    subtitle: 'Suave, abafada e calminha',
  },
  {
    id: 'synthwave',
    label: 'Arcade Synthwave',
    subtitle: 'Neon roxo anos 80',
  },
  {
    id: 'taverna',
    label: 'RPG de Taverna',
    subtitle: 'Alaúde e flauta medieval',
  },
];

let currentTrackId: HomeTrackId = 'save-room';
let bgmFilterNode: BiquadFilterNode | null = null;
let bgmDelayNode: DelayNode | null = null;
let bgmWetGainNode: GainNode | null = null;
let bgmFeedbackGainNode: GainNode | null = null;
let noiseBufferCache: AudioBuffer | null = null;

function isValidTrackId(value: string): value is HomeTrackId {
  return HOME_TRACKS.some((track) => track.id === value);
}

export function getHomeTrack(): HomeTrackId {
  return currentTrackId;
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBufferCache && noiseBufferCache.sampleRate === ctx.sampleRate) {
    return noiseBufferCache;
  }
  const length = Math.floor(ctx.sampleRate * 0.25);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }
  noiseBufferCache = buffer;
  return buffer;
}

const TRACK_CONFIG: Record<
  HomeTrackId,
  { stepMs: number; totalSteps: number; filterHz: number; delaySec: number; wet: number; feedback: number }
> = {
  'save-room': { stepMs: 165, totalSteps: 64, filterHz: 2800, delaySec: 0.245, wet: 0.36, feedback: 0.32 },
  gameboy: { stepMs: 150, totalSteps: 64, filterHz: 2600, delaySec: 0.14, wet: 0.05, feedback: 0.12 },
  lofi: { stepMs: 215, totalSteps: 64, filterHz: 1100, delaySec: 0.31, wet: 0.28, feedback: 0.26 },
  synthwave: { stepMs: 140, totalSteps: 64, filterHz: 2300, delaySec: 0.21, wet: 0.25, feedback: 0.28 },
  taverna: { stepMs: 162, totalSteps: 48, filterHz: 2500, delaySec: 0.18, wet: 0.22, feedback: 0.22 },
};

function applyTrackBusSettings(ctx: AudioContext, trackId: HomeTrackId): void {
  ensureBgmBus(ctx);
  const cfg = TRACK_CONFIG[trackId];
  const now = ctx.currentTime;
  bgmFilterNode?.frequency.setTargetAtTime(cfg.filterHz, now, 0.08);
  bgmDelayNode?.delayTime.setTargetAtTime(cfg.delaySec, now, 0.08);
  bgmWetGainNode?.gain.setTargetAtTime(cfg.wet, now, 0.08);
  bgmFeedbackGainNode?.gain.setTargetAtTime(cfg.feedback, now, 0.08);
}

// 1) Save Room 16-bit (original celestial music-box arpeggio)
const STARRY_CHORDS: Array<{ bass: number; arp: number[] }> = [
  { bass: 174.61, arp: [349.23, 440.0, 523.25, 659.25] }, // Fmaj7
  { bass: 196.0, arp: [392.0, 493.88, 587.33, 698.46] }, // G7
  { bass: 164.81, arp: [329.63, 392.0, 493.88, 659.25] }, // Em7
  { bass: 220.0, arp: [440.0, 523.25, 659.25, 783.99] }, // Am7
  { bass: 146.83, arp: [293.66, 349.23, 440.0, 587.33] }, // Dm7
  { bass: 196.0, arp: [392.0, 493.88, 659.25, 783.99] }, // G13
  { bass: 130.81, arp: [261.63, 329.63, 392.0, 523.25] }, // Cmaj7
  { bass: 174.61, arp: [349.23, 440.0, 523.25, 739.99] }, // Fmaj7#11
];
const STARRY_MELODY: number[] = [
  1046.5, 0, 987.77, 0, 880.0, 0, 0, 0,
  783.99, 0, 880.0, 0, 987.77, 0, 1174.66, 0,
  987.77, 0, 0, 880.0, 783.99, 0, 659.25, 0,
  880.0, 0, 1046.5, 0, 1318.51, 0, 0, 0,
  1174.66, 0, 1046.5, 0, 880.0, 0, 698.46, 0,
  783.99, 0, 987.77, 0, 1174.66, 0, 1046.5, 0,
  1046.5, 0, 0, 783.99, 659.25, 0, 783.99, 0,
  987.77, 0, 880.0, 0, 739.99, 0, 880.0, 0,
];

// 2) Game Boy 8-bit (cozy handheld town theme)
const GB_CHORDS: Array<{ bass: number; harmony: number[] }> = [
  { bass: 130.81, harmony: [261.63, 329.63, 392.0] }, // C
  { bass: 123.47, harmony: [246.94, 293.66, 392.0] }, // G/B
  { bass: 110.0, harmony: [220.0, 261.63, 329.63] }, // Am
  { bass: 164.81, harmony: [246.94, 329.63, 392.0] }, // Em
  { bass: 174.61, harmony: [261.63, 349.23, 440.0] }, // F
  { bass: 164.81, harmony: [261.63, 329.63, 392.0] }, // C/E
  { bass: 146.83, harmony: [261.63, 293.66, 349.23] }, // Dm7
  { bass: 196.0, harmony: [246.94, 293.66, 392.0] }, // G
];
const GB_MELODY: number[] = [
  523.25, 0, 659.25, 0, 783.99, 659.25, 587.33, 523.25,
  587.33, 0, 783.99, 0, 659.25, 0, 587.33, 0,
  523.25, 587.33, 659.25, 0, 880.0, 0, 783.99, 659.25,
  587.33, 0, 493.88, 0, 523.25, 0, 0, 0,
  698.46, 0, 880.0, 0, 783.99, 698.46, 659.25, 0,
  659.25, 0, 523.25, 0, 783.99, 659.25, 587.33, 523.25,
  587.33, 659.25, 698.46, 0, 587.33, 0, 523.25, 0,
  493.88, 523.25, 587.33, 0, 783.99, 0, 0, 0,
];

// 3) Lo-fi Madrugada (warm jazzy chords + soft vinyl-like rhythm)
const LOFI_CHORDS: Array<{ bass: number; keys: number[] }> = [
  { bass: 155.56, keys: [311.13, 392.0, 466.16, 587.33] }, // Ebmaj7
  { bass: 130.81, keys: [261.63, 311.13, 392.0, 466.16] }, // Cm7
  { bass: 174.61, keys: [261.63, 311.13, 349.23, 415.3] }, // Fm7
  { bass: 116.54, keys: [233.08, 293.66, 349.23, 415.3] }, // Bb7
  { bass: 196.0, keys: [293.66, 349.23, 392.0, 466.16] }, // Gm7
  { bass: 130.81, keys: [261.63, 329.63, 392.0, 466.16] }, // C7
  { bass: 174.61, keys: [261.63, 311.13, 349.23, 415.3] }, // Fm7
  { bass: 116.54, keys: [233.08, 293.66, 349.23, 466.16] }, // Bb9
];
const LOFI_MELODY: number[] = [
  783.99, 0, 0, 698.46, 0, 587.33, 0, 0,
  622.25, 0, 587.33, 0, 466.16, 0, 0, 0,
  523.25, 0, 622.25, 0, 698.46, 0, 622.25, 0,
  587.33, 0, 0, 523.25, 466.16, 0, 0, 0,
  783.99, 0, 880.0, 0, 932.33, 0, 783.99, 0,
  698.46, 0, 0, 622.25, 587.33, 0, 0, 0,
  622.25, 0, 698.46, 0, 783.99, 0, 698.46, 0,
  587.33, 0, 466.16, 0, 523.25, 0, 0, 0,
];

// 4) Arcade Synthwave (driving neon 80s pulse)
const SYNTH_CHORDS: Array<{ bass: number; pad: number[] }> = [
  { bass: 110.0, pad: [220.0, 261.63, 329.63] }, // Am
  { bass: 87.31, pad: [174.61, 220.0, 261.63] }, // F
  { bass: 130.81, pad: [261.63, 329.63, 392.0] }, // C
  { bass: 98.0, pad: [196.0, 246.94, 293.66] }, // G
  { bass: 110.0, pad: [220.0, 261.63, 329.63] }, // Am
  { bass: 87.31, pad: [174.61, 220.0, 261.63] }, // F
  { bass: 146.83, pad: [220.0, 293.66, 349.23] }, // Dm
  { bass: 82.41, pad: [164.81, 207.65, 246.94] }, // E
];
const SYNTH_LEAD: number[] = [
  880.0, 0, 659.25, 0, 783.99, 0, 659.25, 523.25,
  698.46, 0, 0, 659.25, 587.33, 0, 523.25, 0,
  659.25, 0, 783.99, 0, 1046.5, 0, 783.99, 0,
  987.77, 0, 783.99, 0, 587.33, 0, 0, 0,
  880.0, 0, 1046.5, 0, 987.77, 0, 880.0, 659.25,
  698.46, 0, 880.0, 0, 698.46, 0, 587.33, 0,
  587.33, 0, 698.46, 0, 880.0, 0, 783.99, 0,
  659.25, 0, 783.99, 0, 824.07, 0, 659.25, 0,
];

// 5) RPG de Taverna (8 bars x 6 steps = 48 steps, cozy 6/8 lute & flute)
const TAVERN_CHORDS: Array<{ bass: number; lute: number[] }> = [
  { bass: 146.83, lute: [293.66, 349.23, 440.0] }, // Dm
  { bass: 130.81, lute: [261.63, 329.63, 392.0] }, // C
  { bass: 116.54, lute: [233.08, 293.66, 349.23] }, // Bb
  { bass: 110.0, lute: [220.0, 277.18, 329.63] }, // A
  { bass: 146.83, lute: [293.66, 349.23, 440.0] }, // Dm
  { bass: 174.61, lute: [261.63, 349.23, 440.0] }, // F
  { bass: 196.0, lute: [293.66, 392.0, 466.16] }, // Gm
  { bass: 110.0, lute: [220.0, 277.18, 329.63] }, // A
];
const TAVERN_FLUTE: number[] = [
  587.33, 0, 698.46, 659.25, 587.33, 523.25,
  523.25, 0, 659.25, 587.33, 0, 0,
  466.16, 0, 587.33, 523.25, 466.16, 440.0,
  440.0, 0, 554.37, 659.25, 0, 0,
  587.33, 698.46, 880.0, 783.99, 698.46, 587.33,
  698.46, 0, 880.0, 783.99, 0, 698.46,
  783.99, 0, 698.46, 587.33, 523.25, 466.16,
  440.0, 0, 554.37, 587.33, 0, 0,
];

function ensureBgmBus(ctx: AudioContext): GainNode {
  if (bgmMasterGain) {
    return bgmMasterGain;
  }
  const master = ctx.createGain();
  master.gain.setValueAtTime(0.0001, ctx.currentTime);

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(TRACK_CONFIG[currentTrackId].filterHz, ctx.currentTime);

  const delay = ctx.createDelay(0.6);
  delay.delayTime.setValueAtTime(TRACK_CONFIG[currentTrackId].delaySec, ctx.currentTime);
  const feedback = ctx.createGain();
  feedback.gain.setValueAtTime(TRACK_CONFIG[currentTrackId].feedback, ctx.currentTime);
  const wetGain = ctx.createGain();
  wetGain.gain.setValueAtTime(TRACK_CONFIG[currentTrackId].wet, ctx.currentTime);

  master.connect(filter);
  filter.connect(ctx.destination);

  filter.connect(delay);
  delay.connect(feedback);
  feedback.connect(delay);
  delay.connect(wetGain);
  wetGain.connect(ctx.destination);

  bgmMasterGain = master;
  bgmFilterNode = filter;
  bgmDelayNode = delay;
  bgmFeedbackGainNode = feedback;
  bgmWetGainNode = wetGain;
  return master;
}

function playBgmNote(
  ctx: AudioContext,
  bus: GainNode,
  freq: number,
  type: OscillatorType,
  peakGain: number,
  durationSec: number,
  attackSec = 0.012
) {
  const start = ctx.currentTime + 0.015;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);

  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(peakGain, start + attackSec);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);

  osc.connect(gain);
  gain.connect(bus);

  osc.start(start);
  osc.stop(start + durationSec + 0.04);
}

function playKick(
  ctx: AudioContext,
  bus: GainNode,
  peakGain: number,
  startFreq = 125,
  endFreq = 42,
  durationSec = 0.14
) {
  const start = ctx.currentTime + 0.015;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = 'sine';
  osc.frequency.setValueAtTime(startFreq, start);
  osc.frequency.exponentialRampToValueAtTime(endFreq, start + durationSec * 0.75);

  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(peakGain, start + 0.005);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);

  osc.connect(gain);
  gain.connect(bus);

  osc.start(start);
  osc.stop(start + durationSec + 0.03);
}

function playNoiseHit(
  ctx: AudioContext,
  bus: GainNode,
  peakGain: number,
  durationSec: number,
  filterType: BiquadFilterType,
  freqHz: number
) {
  const start = ctx.currentTime + 0.015;
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);

  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.setValueAtTime(freqHz, start);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(peakGain, start + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(bus);

  src.start(start);
  src.stop(start + durationSec + 0.02);
}

function tickBgm() {
  if (!bgmRunning) {
    return;
  }
  const ctx = audioCtx;
  if (!ctx || ctx.state !== 'running') {
    return;
  }
  const bus = ensureBgmBus(ctx);
  const cfg = TRACK_CONFIG[currentTrackId];
  const stepIndex = bgmStep % cfg.totalSteps;

  if (currentTrackId === 'save-room') {
    const barIndex = Math.floor(stepIndex / 8);
    const beatInBar = stepIndex % 8;
    const chord = STARRY_CHORDS[barIndex];

    if (beatInBar === 0) {
      playBgmNote(ctx, bus, chord.bass, 'triangle', 0.085, 1.32, 0.09);
    }
    const arpOrder = [0, 1, 2, 3, 2, 1, 3, 2];
    const arpFreq = chord.arp[arpOrder[beatInBar]];
    playBgmNote(ctx, bus, arpFreq, 'sine', 0.042, 0.34, 0.01);
    if (beatInBar % 2 === 0) {
      playBgmNote(ctx, bus, arpFreq * 2, 'triangle', 0.012, 0.2, 0.008);
    }
    const melodyFreq = STARRY_MELODY[stepIndex];
    if (melodyFreq > 0) {
      playBgmNote(ctx, bus, melodyFreq, 'sine', 0.055, 0.58, 0.015);
      playBgmNote(ctx, bus, melodyFreq * 0.5, 'triangle', 0.018, 0.42, 0.018);
    }
  } else if (currentTrackId === 'gameboy') {
    const barIndex = Math.floor(stepIndex / 8);
    const beatInBar = stepIndex % 8;
    const chord = GB_CHORDS[barIndex];

    // Bouncy triangle pocket bass
    if (beatInBar % 2 === 0) {
      const bassNote = beatInBar === 4 ? chord.bass * 1.5 : chord.bass;
      playBgmNote(ctx, bus, bassNote, 'triangle', 0.075, 0.2, 0.008);
    }
    // Short dry arpeggio harmony
    const hNote = chord.harmony[beatInBar % chord.harmony.length];
    playBgmNote(ctx, bus, hNote, 'square', 0.012, 0.09, 0.005);

    // Classic Game Boy lead
    const mel = GB_MELODY[stepIndex];
    if (mel > 0) {
      playBgmNote(ctx, bus, mel, 'square', 0.028, 0.2, 0.006);
    }
  } else if (currentTrackId === 'lofi') {
    const barIndex = Math.floor(stepIndex / 8);
    const beatInBar = stepIndex % 8;
    const chord = LOFI_CHORDS[barIndex];

    // Warm soft chord swell on beats 0 and 4
    if (beatInBar === 0 || beatInBar === 4) {
      playBgmNote(ctx, bus, chord.bass, 'sine', 0.095, 0.9, 0.04);
      chord.keys.forEach((f) => {
        playBgmNote(ctx, bus, f, 'triangle', 0.018, 0.78, 0.05);
      });
    }
    // Soft lo-fi beat
    if (beatInBar === 0 || beatInBar === 5) {
      playKick(ctx, bus, 0.08, 105, 38, 0.16);
    }
    if (beatInBar === 2 || beatInBar === 6) {
      playNoiseHit(ctx, bus, 0.02, 0.07, 'bandpass', 1200);
    } else if (beatInBar % 2 === 1) {
      playNoiseHit(ctx, bus, 0.01, 0.04, 'highpass', 3600);
    }
    const mel = LOFI_MELODY[stepIndex];
    if (mel > 0) {
      playBgmNote(ctx, bus, mel, 'sine', 0.05, 0.56, 0.025);
    }
  } else if (currentTrackId === 'synthwave') {
    const barIndex = Math.floor(stepIndex / 8);
    const beatInBar = stepIndex % 8;
    const chord = SYNTH_CHORDS[barIndex];

    // Driving 80s pulsing 8th-note bassline
    const bassFreq = beatInBar % 2 === 0 ? chord.bass : chord.bass * 1.003;
    playBgmNote(ctx, bus, bassFreq, 'sawtooth', 0.028, 0.13, 0.005);
    playBgmNote(ctx, bus, chord.bass * 0.5, 'triangle', 0.036, 0.13, 0.005);

    // Subtle neon pad on bar start
    if (beatInBar === 0) {
      chord.pad.forEach((f) => {
        playBgmNote(ctx, bus, f, 'sawtooth', 0.009, 1.05, 0.08);
      });
    }

    // Crisp retro kick & snare
    if (beatInBar === 0 || beatInBar === 4) {
      playKick(ctx, bus, 0.085, 145, 42, 0.13);
    }
    if (beatInBar === 2 || beatInBar === 6) {
      playNoiseHit(ctx, bus, 0.03, 0.11, 'bandpass', 1900);
    }

    const lead = SYNTH_LEAD[stepIndex];
    if (lead > 0) {
      playBgmNote(ctx, bus, lead, 'sawtooth', 0.018, 0.27, 0.012);
      playBgmNote(ctx, bus, lead * 0.5, 'square', 0.012, 0.25, 0.012);
    }
  } else if (currentTrackId === 'taverna') {
    const barIndex = Math.floor(stepIndex / 6);
    const beatInBar = stepIndex % 6;
    const chord = TAVERN_CHORDS[barIndex];

    // 6/8 warm root bass on 0 and 3
    if (beatInBar === 0 || beatInBar === 3) {
      playBgmNote(ctx, bus, beatInBar === 0 ? chord.bass : chord.bass * 1.5, 'triangle', 0.075, 0.36, 0.015);
    }
    // Plucked lute arpeggio
    const luteOrder = [0, 1, 2, 1, 2, 0];
    const luteFreq = chord.lute[luteOrder[beatInBar]];
    playBgmNote(ctx, bus, luteFreq, 'triangle', 0.034, 0.19, 0.006);

    // Airy tavern flute
    const flute = TAVERN_FLUTE[stepIndex];
    if (flute > 0) {
      playBgmNote(ctx, bus, flute, 'sine', 0.056, 0.38, 0.028);
      playBgmNote(ctx, bus, flute * 2, 'sine', 0.011, 0.32, 0.03);
    }
  }

  bgmStep = (bgmStep + 1) % cfg.totalSteps;
}

function restartBgmTimer(): void {
  if (bgmTimerId !== null) {
    window.clearInterval(bgmTimerId);
    bgmTimerId = null;
  }
  const cfg = TRACK_CONFIG[currentTrackId];
  bgmStep = 0;
  tickBgm();
  bgmTimerId = window.setInterval(tickBgm, cfg.stepMs);
}

function beginBgmLoop(ctx: AudioContext): void {
  const bus = ensureBgmBus(ctx);
  applyTrackBusSettings(ctx, currentTrackId);
  const now = ctx.currentTime;
  bus.gain.cancelScheduledValues(now);
  bus.gain.setValueAtTime(Math.max(0.0001, bus.gain.value), now);
  bus.gain.linearRampToValueAtTime(0.95, now + 0.38);

  if (!bgmRunning) {
    bgmRunning = true;
    restartBgmTimer();
    notifyBgmState();
  }
}

export function setHomeTrack(trackId: string): HomeTrackId {
  const nextId: HomeTrackId = isValidTrackId(trackId) ? trackId : 'save-room';
  currentTrackId = nextId;
  if (audioCtx) {
    applyTrackBusSettings(audioCtx, nextId);
  }
  if (bgmRunning && audioCtx && audioCtx.state === 'running') {
    restartBgmTimer();
  }
  return nextId;
}

export function startHomeMusic(fromGesture = false): boolean {
  try {
    bgmDesired = true;
    const ctx = getAudioContext();
    if (!ctx) {
      return false;
    }

    if (fromGesture) {
      playSilentUnlockBuffer(ctx);
    }

    if (ctx.state === 'running') {
      beginBgmLoop(ctx);
      return true;
    }

    void ctx
      .resume()
      .then(() => {
        if (bgmDesired && ctx.state === 'running') {
          beginBgmLoop(ctx);
        }
      })
      .catch(() => undefined);
    return false;
  } catch {
    return false;
  }
}

export function stopHomeMusic(fadeMs = 320): void {
  try {
    bgmDesired = false;
    if (bgmTimerId !== null) {
      window.clearInterval(bgmTimerId);
      bgmTimerId = null;
    }
    const wasRunning = bgmRunning;
    bgmRunning = false;
    if (wasRunning) {
      notifyBgmState();
    }

    if (audioCtx && bgmMasterGain) {
      const now = audioCtx.currentTime;
      const fadeSec = Math.max(0.05, fadeMs / 1000);
      bgmMasterGain.gain.cancelScheduledValues(now);
      bgmMasterGain.gain.setValueAtTime(Math.max(0.0001, bgmMasterGain.gain.value), now);
      bgmMasterGain.gain.linearRampToValueAtTime(0.0001, now + fadeSec);
    }
  } catch {
    // ignore cleanup errors
  }
}

export function isHomeMusicRunning(): boolean {
  return bgmRunning;
}
