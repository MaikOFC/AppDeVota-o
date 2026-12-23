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
// Original dreamy 16-bit celestial loop for the home screen (inspired by
// floating starry-sky game-map themes, using an original chord progression
// and music-box melody).
// ---------------------------------------------------------------------------

const STEP_MS = 165; // ~91 BPM, gentle 16th-ish sparkle feel

// 8 bars x 8 steps = 64 steps per seamless loop
const STARRY_CHORDS: Array<{
  bass: number;
  arp: number[];
}> = [
  { bass: 174.61, arp: [349.23, 440.0, 523.25, 659.25] }, // Fmaj7
  { bass: 196.0, arp: [392.0, 493.88, 587.33, 698.46] }, // G7
  { bass: 164.81, arp: [329.63, 392.0, 493.88, 659.25] }, // Em7
  { bass: 220.0, arp: [440.0, 523.25, 659.25, 783.99] }, // Am7
  { bass: 146.83, arp: [293.66, 349.23, 440.0, 587.33] }, // Dm7
  { bass: 196.0, arp: [392.0, 493.88, 659.25, 783.99] }, // G13
  { bass: 130.81, arp: [261.63, 329.63, 392.0, 523.25] }, // Cmaj7
  { bass: 174.61, arp: [349.23, 440.0, 523.25, 739.99] }, // Fmaj7#11 (dreamy lift)
];

// Sparse twinkling high melody across the 64 steps (0 = rest)
const STARRY_MELODY: number[] = [
  // Bar 1 (Fmaj7)
  1046.5, 0, 987.77, 0, 880.0, 0, 0, 0,
  // Bar 2 (G7)
  783.99, 0, 880.0, 0, 987.77, 0, 1174.66, 0,
  // Bar 3 (Em7)
  987.77, 0, 0, 880.0, 783.99, 0, 659.25, 0,
  // Bar 4 (Am7)
  880.0, 0, 1046.5, 0, 1318.51, 0, 0, 0,
  // Bar 5 (Dm7)
  1174.66, 0, 1046.5, 0, 880.0, 0, 698.46, 0,
  // Bar 6 (G13)
  783.99, 0, 987.77, 0, 1174.66, 0, 1046.5, 0,
  // Bar 7 (Cmaj7)
  1046.5, 0, 0, 783.99, 659.25, 0, 783.99, 0,
  // Bar 8 (Fmaj7#11)
  987.77, 0, 880.0, 0, 739.99, 0, 880.0, 0,
];

function ensureBgmBus(ctx: AudioContext): GainNode {
  if (bgmMasterGain) {
    return bgmMasterGain;
  }
  const master = ctx.createGain();
  master.gain.setValueAtTime(0.0001, ctx.currentTime);

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(2800, ctx.currentTime);

  // Subtle echo/delay for a floating celestial music-box space
  const delay = ctx.createDelay(0.6);
  delay.delayTime.setValueAtTime(0.245, ctx.currentTime);
  const feedback = ctx.createGain();
  feedback.gain.setValueAtTime(0.32, ctx.currentTime);
  const wetGain = ctx.createGain();
  wetGain.gain.setValueAtTime(0.35, ctx.currentTime);

  master.connect(filter);
  filter.connect(ctx.destination);

  filter.connect(delay);
  delay.connect(feedback);
  feedback.connect(delay);
  delay.connect(wetGain);
  wetGain.connect(ctx.destination);

  bgmMasterGain = master;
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

function tickBgm() {
  if (!bgmRunning) {
    return;
  }
  const ctx = audioCtx;
  if (!ctx || ctx.state !== 'running') {
    return;
  }
  const bus = ensureBgmBus(ctx);

  const stepIndex = bgmStep % 64;
  const barIndex = Math.floor(stepIndex / 8);
  const beatInBar = stepIndex % 8;
  const chord = STARRY_CHORDS[barIndex];

  // Warm celestial bass pad on the downbeat of each bar
  if (beatInBar === 0) {
    playBgmNote(ctx, bus, chord.bass, 'triangle', 0.085, 1.32, 0.09);
  }

  // Sparkling ascending-descending arpeggio
  const arpOrder = [0, 1, 2, 3, 2, 1, 3, 2];
  const arpFreq = chord.arp[arpOrder[beatInBar]];
  playBgmNote(ctx, bus, arpFreq, 'sine', 0.042, 0.34, 0.01);
  if (beatInBar % 2 === 0) {
    playBgmNote(ctx, bus, arpFreq * 2, 'triangle', 0.012, 0.2, 0.008);
  }

  // Dreamy music-box high melody
  const melodyFreq = STARRY_MELODY[stepIndex];
  if (melodyFreq > 0) {
    playBgmNote(ctx, bus, melodyFreq, 'sine', 0.055, 0.58, 0.015);
    playBgmNote(ctx, bus, melodyFreq * 0.5, 'triangle', 0.018, 0.42, 0.018);
  }

  bgmStep = (bgmStep + 1) % 64;
}

function beginBgmLoop(ctx: AudioContext): void {
  const bus = ensureBgmBus(ctx);
  const now = ctx.currentTime;
  bus.gain.cancelScheduledValues(now);
  bus.gain.setValueAtTime(Math.max(0.0001, bus.gain.value), now);
  bus.gain.linearRampToValueAtTime(0.95, now + 0.45);

  if (!bgmRunning) {
    bgmRunning = true;
    bgmStep = 0;
    tickBgm();
    bgmTimerId = window.setInterval(tickBgm, STEP_MS);
    notifyBgmState();
  }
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
