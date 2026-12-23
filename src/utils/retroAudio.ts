const SAFE_ROOM_SRC = '/assets/aistudio/WhatsApp_Audio_2026-12-23_at_09.51.04_7dc76d49.mpeg';
const SAFE_ROOM_TARGET_VOLUME = 0.55;

export type HomeTrackId = 'safe-room' | 'taverna';

export interface HomeTrackOption {
  id: HomeTrackId;
  label: string;
  subtitle: string;
}

export const HOME_TRACKS: HomeTrackOption[] = [
  {
    id: 'safe-room',
    label: 'Safe Room',
    subtitle: 'Ambiente calmo e acolhedor',
  },
  {
    id: 'taverna',
    label: 'RPG de Taverna',
    subtitle: 'Alaúde e flauta medieval',
  },
];

let audioCtx: AudioContext | null = null;

// Safe Room HTMLAudio state
let safeRoomAudio: HTMLAudioElement | null = null;
let safeRoomFadeRaf: number | null = null;
let safeRoomFadeTimer: number | null = null;

// Taverna Web Audio state
let tavernTimerId: number | null = null;
let tavernMasterGain: GainNode | null = null;
let tavernStep = 0;

// Shared playback / ducking state
let currentTrackId: HomeTrackId = 'safe-room';
let bgmDesired = false; // User preference (on/off)
let bgmRunning = false; // Actively audible (not paused by video or autoplay)
let playlistFinished = false;
const playedTracks = new Set<HomeTrackId>();
const activeVideoIds = new Set<string>();
const bgmStateListeners = new Set<(playing: boolean) => void>();
const bgmTrackListeners = new Set<(trackId: HomeTrackId) => void>();
const bgmEndedListeners = new Set<() => void>();

function notifyBgmState(): void {
  for (const listener of bgmStateListeners) {
    listener(bgmRunning);
  }
}

function notifyTrackChange(): void {
  for (const listener of bgmTrackListeners) {
    listener(currentTrackId);
  }
}

function notifyPlaylistEnded(): void {
  for (const listener of bgmEndedListeners) {
    listener();
  }
}

export function subscribeHomeMusicState(listener: (playing: boolean) => void): () => void {
  bgmStateListeners.add(listener);
  listener(bgmRunning);
  return () => {
    bgmStateListeners.delete(listener);
  };
}

export function subscribeHomeTrackChange(listener: (trackId: HomeTrackId) => void): () => void {
  bgmTrackListeners.add(listener);
  listener(currentTrackId);
  return () => {
    bgmTrackListeners.delete(listener);
  };
}

export function subscribeHomePlaylistEnded(listener: () => void): () => void {
  bgmEndedListeners.add(listener);
  return () => {
    bgmEndedListeners.delete(listener);
  };
}

export function getHomeTrack(): HomeTrackId {
  return currentTrackId;
}

function isValidTrackId(value: string): value is HomeTrackId {
  return HOME_TRACKS.some((track) => track.id === value);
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
    audioCtx.addEventListener('statechange', () => {
      if (
        audioCtx &&
        audioCtx.state === 'running' &&
        currentTrackId === 'taverna' &&
        shouldBgmPlayNow() &&
        !bgmRunning
      ) {
        beginTavernLoop(audioCtx);
      } else if (audioCtx && audioCtx.state !== 'running' && currentTrackId === 'taverna' && bgmRunning) {
        clearTavernTimer();
        bgmRunning = false;
        notifyBgmState();
      }
    });
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => undefined);
  }
  return audioCtx;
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

function shouldBgmPlayNow(): boolean {
  return bgmDesired && activeVideoIds.size === 0;
}

// ---------------------------------------------------------------------------
// Retro UI Sound Effects
// ---------------------------------------------------------------------------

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
// Track 1: Safe Room (user-uploaded MP3)
// ---------------------------------------------------------------------------

function cancelSafeRoomFade(): void {
  if (safeRoomFadeRaf !== null) {
    window.cancelAnimationFrame(safeRoomFadeRaf);
    safeRoomFadeRaf = null;
  }
  if (safeRoomFadeTimer !== null) {
    window.clearTimeout(safeRoomFadeTimer);
    safeRoomFadeTimer = null;
  }
}

function fadeSafeRoomVolume(
  el: HTMLAudioElement,
  target: number,
  durationMs: number,
  onDone?: () => void
): void {
  cancelSafeRoomFade();
  const startVolume = el.volume;
  const startTime = performance.now();

  function step(now: number) {
    const t = Math.min(1, (now - startTime) / Math.max(1, durationMs));
    el.volume = Math.max(0, Math.min(1, startVolume + (target - startVolume) * t));
    if (t < 1) {
      safeRoomFadeRaf = window.requestAnimationFrame(step);
    } else {
      safeRoomFadeRaf = null;
      onDone?.();
    }
  }

  safeRoomFadeRaf = window.requestAnimationFrame(step);
}

function ensureSafeRoomAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined') {
    return null;
  }
  if (safeRoomAudio) {
    return safeRoomAudio;
  }

  const audio = new Audio(SAFE_ROOM_SRC);
  audio.loop = false;
  audio.preload = 'auto';
  audio.volume = SAFE_ROOM_TARGET_VOLUME;

  audio.addEventListener('playing', () => {
    if (currentTrackId === 'safe-room' && shouldBgmPlayNow()) {
      if (audio.volume < SAFE_ROOM_TARGET_VOLUME) {
        if (audio.volume < 0.08) {
          audio.volume = 0.08;
        }
        fadeSafeRoomVolume(audio, SAFE_ROOM_TARGET_VOLUME, 380);
      }
      if (!bgmRunning) {
        bgmRunning = true;
        notifyBgmState();
      }
    }
  });

  audio.addEventListener('pause', () => {
    if (currentTrackId === 'safe-room' && bgmRunning) {
      bgmRunning = false;
      notifyBgmState();
    }
  });

  audio.addEventListener('ended', () => {
    if (currentTrackId === 'safe-room' && shouldBgmPlayNow()) {
      handleTrackFinished('safe-room');
    }
  });

  safeRoomAudio = audio;
  return audio;
}

function pauseSafeRoom(fadeMs = 280): void {
  const audio = safeRoomAudio;
  if (!audio || audio.paused) {
    cancelSafeRoomFade();
    return;
  }
  fadeSafeRoomVolume(audio, 0, fadeMs, () => {
    if (currentTrackId !== 'safe-room' || !shouldBgmPlayNow()) {
      audio.pause();
    }
  });
  safeRoomFadeTimer = window.setTimeout(() => {
    if (currentTrackId !== 'safe-room' || !shouldBgmPlayNow()) {
      audio.pause();
    }
    safeRoomFadeTimer = null;
  }, fadeMs + 80);
}

let safeRoomPlayInFlight = false;

function startSafeRoom(fadeMs = 420): boolean {
  const audio = ensureSafeRoomAudio();
  if (!audio) {
    return false;
  }

  // If already playing and audible, just ensure volume reaches target
  if (!audio.paused && bgmRunning) {
    if (audio.volume < SAFE_ROOM_TARGET_VOLUME) {
      fadeSafeRoomVolume(audio, SAFE_ROOM_TARGET_VOLUME, fadeMs);
    }
    return true;
  }

  if (safeRoomPlayInFlight) {
    return bgmRunning;
  }

  cancelSafeRoomFade();
  safeRoomPlayInFlight = true;
  const playPromise = audio.play();

  if (playPromise && typeof playPromise.then === 'function') {
    void playPromise
      .then(() => {
        safeRoomPlayInFlight = false;
        if (currentTrackId !== 'safe-room' || !shouldBgmPlayNow()) {
          audio.pause();
          return;
        }
        if (audio.volume < SAFE_ROOM_TARGET_VOLUME) {
          if (audio.volume < 0.08) {
            audio.volume = 0.08;
          }
          fadeSafeRoomVolume(audio, SAFE_ROOM_TARGET_VOLUME, fadeMs);
        }
        if (!bgmRunning) {
          bgmRunning = true;
          notifyBgmState();
        }
      })
      .catch(() => {
        safeRoomPlayInFlight = false;
        if (currentTrackId === 'safe-room' && bgmRunning) {
          bgmRunning = false;
          notifyBgmState();
        }
      });
    // Do NOT trust audio.paused synchronously: browsers optimistically flip it
    // to false before rejecting autoplay promises with NotAllowedError.
    return bgmRunning;
  }

  safeRoomPlayInFlight = false;
  if (!audio.paused) {
    if (audio.volume < SAFE_ROOM_TARGET_VOLUME) {
      fadeSafeRoomVolume(audio, SAFE_ROOM_TARGET_VOLUME, fadeMs);
    }
    if (!bgmRunning) {
      bgmRunning = true;
      notifyBgmState();
    }
    return true;
  }

  return false;
}

// ---------------------------------------------------------------------------
// Track 2: RPG de Taverna (original 6/8 cozy lute & flute Web Audio loop)
// ---------------------------------------------------------------------------

const TAVERN_STEP_MS = 162;
const TAVERN_TOTAL_STEPS = 48;
const TAVERN_CYCLES_BEFORE_NEXT = 6; // ~47 seconds full playthrough of RPG de Taverna
const TAVERN_PLAYLIST_STEPS = TAVERN_TOTAL_STEPS * TAVERN_CYCLES_BEFORE_NEXT;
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

function ensureTavernBus(ctx: AudioContext): GainNode {
  if (tavernMasterGain) {
    return tavernMasterGain;
  }
  const master = ctx.createGain();
  master.gain.setValueAtTime(0.0001, ctx.currentTime);

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(2500, ctx.currentTime);

  const delay = ctx.createDelay(0.6);
  delay.delayTime.setValueAtTime(0.18, ctx.currentTime);
  const feedback = ctx.createGain();
  feedback.gain.setValueAtTime(0.22, ctx.currentTime);
  const wetGain = ctx.createGain();
  wetGain.gain.setValueAtTime(0.22, ctx.currentTime);

  master.connect(filter);
  filter.connect(ctx.destination);

  filter.connect(delay);
  delay.connect(feedback);
  feedback.connect(delay);
  delay.connect(wetGain);
  wetGain.connect(ctx.destination);

  tavernMasterGain = master;
  return master;
}

function playTavernNote(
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

function tickTavern() {
  if (currentTrackId !== 'taverna' || !shouldBgmPlayNow()) {
    return;
  }
  const ctx = audioCtx;
  if (!ctx || ctx.state !== 'running') {
    return;
  }
  const bus = ensureTavernBus(ctx);
  const stepIndex = tavernStep % TAVERN_TOTAL_STEPS;
  const barIndex = Math.floor(stepIndex / 6);
  const beatInBar = stepIndex % 6;
  const chord = TAVERN_CHORDS[barIndex];

  if (beatInBar === 0 || beatInBar === 3) {
    playTavernNote(
      ctx,
      bus,
      beatInBar === 0 ? chord.bass : chord.bass * 1.5,
      'triangle',
      0.075,
      0.36,
      0.015
    );
  }
  const luteOrder = [0, 1, 2, 1, 2, 0];
  playTavernNote(ctx, bus, chord.lute[luteOrder[beatInBar]], 'triangle', 0.034, 0.19, 0.006);

  const flute = TAVERN_FLUTE[stepIndex];
  if (flute > 0) {
    playTavernNote(ctx, bus, flute, 'sine', 0.056, 0.38, 0.028);
    playTavernNote(ctx, bus, flute * 2, 'sine', 0.011, 0.32, 0.03);
  }

  tavernStep += 1;
  if (tavernStep >= TAVERN_PLAYLIST_STEPS) {
    clearTavernTimer();
    pauseTavern(420);
    tavernStep = 0;
    handleTrackFinished('taverna');
  }
}

function clearTavernTimer(): void {
  if (tavernTimerId !== null) {
    window.clearInterval(tavernTimerId);
    tavernTimerId = null;
  }
}

function pauseTavern(fadeMs = 280): void {
  clearTavernTimer();
  if (audioCtx && tavernMasterGain) {
    const now = audioCtx.currentTime;
    const fadeSec = Math.max(0.05, fadeMs / 1000);
    tavernMasterGain.gain.cancelScheduledValues(now);
    tavernMasterGain.gain.setValueAtTime(Math.max(0.0001, tavernMasterGain.gain.value), now);
    tavernMasterGain.gain.linearRampToValueAtTime(0.0001, now + fadeSec);
  }
}

function beginTavernLoop(ctx: AudioContext): void {
  const bus = ensureTavernBus(ctx);
  const now = ctx.currentTime;
  bus.gain.cancelScheduledValues(now);
  bus.gain.setValueAtTime(Math.max(0.0001, bus.gain.value), now);
  bus.gain.linearRampToValueAtTime(0.95, now + 0.38);

  if (tavernTimerId === null) {
    tickTavern();
    tavernTimerId = window.setInterval(tickTavern, TAVERN_STEP_MS);
  }
  if (!bgmRunning) {
    bgmRunning = true;
    notifyBgmState();
  }
}

function startTaverna(fromGesture: boolean): boolean {
  const ctx = getAudioContext();
  if (!ctx) {
    return false;
  }
  if (fromGesture) {
    playSilentUnlockBuffer(ctx);
  }
  if (ctx.state === 'running') {
    beginTavernLoop(ctx);
    return true;
  }
  void ctx
    .resume()
    .then(() => {
      if (currentTrackId === 'taverna' && shouldBgmPlayNow() && ctx.state === 'running') {
        beginTavernLoop(ctx);
      }
    })
    .catch(() => undefined);
  return false;
}

// ---------------------------------------------------------------------------
// Public music controller (app-wide + automatic YouTube ducking)
// ---------------------------------------------------------------------------

function syncPlaybackState(fromGesture = false, fadeMs = 380): boolean {
  if (!shouldBgmPlayNow()) {
    pauseSafeRoom(fadeMs);
    pauseTavern(fadeMs);
    if (bgmRunning) {
      bgmRunning = false;
      notifyBgmState();
    }
    return false;
  }

  if (currentTrackId === 'safe-room') {
    pauseTavern(180);
    return startSafeRoom(fadeMs);
  }

  pauseSafeRoom(180);
  return startTaverna(fromGesture);
}

function finishPlaylist(): void {
  playlistFinished = true;
  bgmDesired = false;
  pauseSafeRoom(420);
  pauseTavern(420);
  if (bgmRunning) {
    bgmRunning = false;
    notifyBgmState();
  }
  notifyPlaylistEnded();
}

function handleTrackFinished(finishedId: HomeTrackId): void {
  playedTracks.add(finishedId);
  const nextId: HomeTrackId = finishedId === 'safe-room' ? 'taverna' : 'safe-room';
  if (playedTracks.has(nextId)) {
    finishPlaylist();
    return;
  }

  currentTrackId = nextId;
  if (nextId === 'safe-room') {
    const audio = ensureSafeRoomAudio();
    if (audio) {
      audio.currentTime = 0;
    }
    notifyTrackChange();
    startSafeRoom(620);
  } else {
    tavernStep = 0;
    notifyTrackChange();
    startTaverna(false);
  }
}

export function setHomeTrack(trackId: string): HomeTrackId {
  const nextId: HomeTrackId = isValidTrackId(trackId) ? trackId : 'safe-room';
  const wasFinished = playlistFinished;
  if (wasFinished) {
    playlistFinished = false;
    playedTracks.clear();
  } else if (nextId !== currentTrackId) {
    playedTracks.add(currentTrackId);
  }
  playedTracks.delete(nextId);

  if (nextId === currentTrackId && !wasFinished) {
    return currentTrackId;
  }

  currentTrackId = nextId;
  if (nextId === 'safe-room' && safeRoomAudio) {
    safeRoomAudio.currentTime = 0;
  } else if (nextId === 'taverna') {
    tavernStep = 0;
  }
  notifyTrackChange();
  if (bgmDesired && activeVideoIds.size === 0) {
    syncPlaybackState(true, 320);
  }
  return currentTrackId;
}

export function startHomeMusic(fromGesture = false): boolean {
  try {
    if (playlistFinished) {
      if (!fromGesture) {
        return false;
      }
      playlistFinished = false;
      playedTracks.clear();
      currentTrackId = 'safe-room';
      if (safeRoomAudio) {
        safeRoomAudio.currentTime = 0;
      }
      tavernStep = 0;
      notifyTrackChange();
    }
    bgmDesired = true;
    return syncPlaybackState(fromGesture, 420);
  } catch {
    return false;
  }
}

export function stopHomeMusic(fadeMs = 280): void {
  try {
    bgmDesired = false;
    pauseSafeRoom(fadeMs);
    pauseTavern(fadeMs);
    if (bgmRunning) {
      bgmRunning = false;
      notifyBgmState();
    }
  } catch {
    // ignore cleanup errors
  }
}

/**
 * Automatically pause background music while any YouTube trailer plays
 * and smoothly resume once all trailers pause, end, or close.
 */
export function setVideoAudioActive(playerId: string, active: boolean): void {
  try {
    if (active) {
      activeVideoIds.add(playerId);
      pauseSafeRoom(220);
      pauseTavern(220);
      if (bgmRunning) {
        bgmRunning = false;
        notifyBgmState();
      }
      return;
    }

    activeVideoIds.delete(playerId);
    if (shouldBgmPlayNow()) {
      syncPlaybackState(false, 520);
    }
  } catch {
    // ignore audio errors
  }
}

export function isHomeMusicRunning(): boolean {
  return bgmRunning;
}

export function isPausedByVideo(): boolean {
  return activeVideoIds.size > 0;
}
