import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { ArrowLeft, ArrowRight, BookOpen, Check, Gamepad2, Music, RefreshCw, Users, Volume2, VolumeX, Vote } from 'lucide-react';
import { NoticeBoardBlock } from './components/NoticeBoardBlock';
import { RetroTransition, type TransitionPhase } from './components/RetroTransition';
import { VotingBlock } from './components/VotingBlock';
import { auth, googleProvider } from './firebase';
import {
  getBasePayload,
  isClubOwnerUser,
  loadClubPayloadFromFirestore,
  loadPublicRoundSummary,
  submitVoteToFirestore,
  syncMissingVotersAsOwner,
  VoteValidationError,
} from './services/clubService';
import type { ClubPayload } from './types';
import {
  HOME_TRACKS,
  getHomeTrack,
  isPausedByVideo,
  playBackSound,
  playBlocksBuildSound,
  playBlocksDeconstructSound,
  playButtonClickSound,
  playConfirmSound,
  setHomeTrack,
  startHomeMusic,
  stopHomeMusic,
  subscribeHomeMusicState,
  subscribeHomePlaylistEnded,
  subscribeHomeTrackChange,
  type HomeTrackId,
} from './utils/retroAudio';

const MUSIC_STORAGE_KEY = 'clube-music-enabled';
const WIPE_COVER_MS = 710;
const WIPE_REVEAL_MS = 730;

type RoutePath = '/' | '/votacao' | '/mural';

function normalizeRoute(pathname: string): RoutePath {
  const cleaned = pathname.replace(/\/+$/, '') || '/';
  if (cleaned === '/votacao') {
    return '/votacao';
  }
  if (cleaned === '/mural') {
    return '/mural';
  }
  return '/';
}

export default function App() {
  const [route, setRoute] = useState<RoutePath>(() =>
    typeof window !== 'undefined' ? normalizeRoute(window.location.pathname) : '/'
  );
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [signingIn, setSigningIn] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string>('');

  const [data, setData] = useState<ClubPayload>(() => getBasePayload());
  const [voteCountLoaded, setVoteCountLoaded] = useState<boolean>(false);
  const [syncingVoters, setSyncingVoters] = useState<boolean>(false);
  const [syncVotersMessage, setSyncVotersMessage] = useState<string>('');
  const [syncing, setSyncing] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<'votar' | 'resultado'>('votar');
  const [logoFailed, setLogoFailed] = useState<boolean>(false);
  const [transitionPhase, setTransitionPhase] = useState<TransitionPhase>('idle');
  const [musicEnabled, setMusicEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') {
      return true;
    }
    try {
      return window.localStorage.getItem(MUSIC_STORAGE_KEY) !== '0';
    } catch {
      return true;
    }
  });
  const [musicPlaying, setMusicPlaying] = useState<boolean>(false);
  const [selectedTrack, setSelectedTrack] = useState<HomeTrackId>(() => getHomeTrack());
  const [trackMenuOpen, setTrackMenuOpen] = useState<boolean>(false);
  const [welcomeOpen, setWelcomeOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') {
      return false;
    }
    try {
      return window.localStorage.getItem(MUSIC_STORAGE_KEY) !== '0';
    } catch {
      return true;
    }
  });

  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const musicMenuRef = useRef<HTMLDivElement | null>(null);
  const transitionTimersRef = useRef<number[]>([]);
  const transitioningRef = useRef<boolean>(false);

  const clearTransitionTimers = useCallback(() => {
    for (const id of transitionTimersRef.current) {
      window.clearTimeout(id);
    }
    transitionTimersRef.current = [];
  }, []);

  useEffect(() => {
    return subscribeHomeMusicState(setMusicPlaying);
  }, []);

  useEffect(() => {
    return subscribeHomeTrackChange(setSelectedTrack);
  }, []);

  useEffect(() => {
    return subscribeHomePlaylistEnded(() => {
      setMusicEnabled(false);
    });
  }, []);

  useEffect(() => {
    return () => {
      clearTransitionTimers();
      stopHomeMusic(120);
    };
  }, [clearTransitionTimers]);

  useEffect(() => {
    if (route !== '/' || !musicEnabled) {
      stopHomeMusic(320);
      setTrackMenuOpen(false);
      return;
    }

    startHomeMusic(false);

    const events: Array<keyof WindowEventMap> = [
      'pointerdown',
      'pointerup',
      'touchend',
      'click',
      'keydown',
    ];

    let listenersAttached = false;

    function unlockOnInteraction(event: Event) {
      if (
        event.target instanceof Element &&
        event.target.closest('[data-music-toggle="true"]')
      ) {
        return;
      }
      if (isPausedByVideo()) {
        return;
      }
      startHomeMusic(true);
    }

    function attachListeners() {
      if (listenersAttached) {
        return;
      }
      listenersAttached = true;
      for (const evt of events) {
        window.addEventListener(evt, unlockOnInteraction, { capture: true, passive: true });
      }
    }

    function detachListeners() {
      if (!listenersAttached) {
        return;
      }
      listenersAttached = false;
      for (const evt of events) {
        window.removeEventListener(evt, unlockOnInteraction, true);
      }
    }

    const unsubscribe = subscribeHomeMusicState((playing) => {
      if (playing) {
        detachListeners();
        setWelcomeOpen(false);
      } else if (!isPausedByVideo()) {
        attachListeners();
      }
    });

    return () => {
      unsubscribe();
      detachListeners();
    };
  }, [musicEnabled, route]);

  useEffect(() => {
    if (!welcomeOpen) {
      return;
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        playBackSound();
        setWelcomeOpen(false);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [welcomeOpen]);

  function handleWelcomeEnableMusic() {
    playConfirmSound();
    setMusicEnabled(true);
    try {
      window.localStorage.setItem(MUSIC_STORAGE_KEY, '1');
    } catch {
      // ignore storage errors
    }
    startHomeMusic(true);
    setWelcomeOpen(false);
  }

  function handleWelcomeSkipMusic() {
    playBackSound();
    setMusicEnabled(false);
    try {
      window.localStorage.setItem(MUSIC_STORAGE_KEY, '0');
    } catch {
      // ignore storage errors
    }
    stopHomeMusic(160);
    setWelcomeOpen(false);
  }

  useEffect(() => {
    if (!trackMenuOpen) {
      return;
    }
    function handlePointerDown(event: PointerEvent) {
      if (
        musicMenuRef.current &&
        event.target instanceof Node &&
        !musicMenuRef.current.contains(event.target)
      ) {
        setTrackMenuOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        playBackSound();
        setTrackMenuOpen(false);
      }
    }
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [trackMenuOpen]);

  function handleToggleMusic() {
    // If music is enabled in preferences but browser autoplay blocked it
    // (and no trailer is playing), first click starts playback directly.
    if (musicEnabled && !musicPlaying && !isPausedByVideo()) {
      playConfirmSound();
      startHomeMusic(true);
      return;
    }

    const next = !musicEnabled;
    setMusicEnabled(next);
    try {
      window.localStorage.setItem(MUSIC_STORAGE_KEY, next ? '1' : '0');
    } catch {
      // ignore storage errors
    }
    if (next) {
      playConfirmSound();
      startHomeMusic(true);
    } else {
      playBackSound();
      stopHomeMusic(220);
    }
  }

  function handleSelectTrack(trackId: HomeTrackId) {
    const applied = setHomeTrack(trackId);
    setSelectedTrack(applied);
    setMusicEnabled(true);
    try {
      window.localStorage.setItem(MUSIC_STORAGE_KEY, '1');
    } catch {
      // ignore storage errors
    }
    playButtonClickSound();
    startHomeMusic(true);
  }

  const runTransition = useCallback((onMidpoint?: () => void) => {
    if (transitioningRef.current) {
      return;
    }
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      onMidpoint?.();
      return;
    }

    transitioningRef.current = true;
    setTransitionPhase('covering');
    playBlocksBuildSound();

    const t1 = window.setTimeout(() => {
      onMidpoint?.();
      setTransitionPhase('revealing');
      playBlocksDeconstructSound();

      const t2 = window.setTimeout(() => {
        setTransitionPhase('idle');
        transitioningRef.current = false;
      }, WIPE_REVEAL_MS);
      transitionTimersRef.current.push(t2);
    }, WIPE_COVER_MS);
    transitionTimersRef.current.push(t1);
  }, []);

  const navigate = useCallback(
    (target: RoutePath) => {
      const current =
        typeof window !== 'undefined' ? normalizeRoute(window.location.pathname) : route;
      if (current === target) {
        return;
      }
      runTransition(() => {
        if (typeof window !== 'undefined' && normalizeRoute(window.location.pathname) !== target) {
          window.history.pushState({}, '', target);
        }
        setRoute(target);
        window.scrollTo({ top: 0, behavior: 'auto' });
      });
    },
    [route, runTransition]
  );

  useEffect(() => {
    function handlePopState() {
      setRoute(normalizeRoute(window.location.pathname));
    }
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const syncVotes = useCallback(async (currentUser: User | null) => {
    if (!currentUser) {
      const base = getBasePayload();
      setData(base);
      setLoadError('');
      setActiveTab('votar');
      try {
        const summary = await loadPublicRoundSummary();
        setData((prev) => ({
          ...prev,
          enquete: {
            ...prev.enquete,
            totalVotos: summary.voteCount,
            votantesNomes: summary.voterNames,
            resultadosLiberados: summary.voteCount >= prev.enquete.totalParticipantes,
          },
        }));
        setVoteCountLoaded(true);
      } catch {
        setVoteCountLoaded(false);
      }
      return;
    }

    setSyncing(true);
    setLoadError('');
    try {
      const payload = await loadClubPayloadFromFirestore(currentUser);
      setData(payload);
      setVoteCountLoaded(true);
      if (payload.enquete.resultadosLiberados) {
        setActiveTab('resultado');
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('Quota exceeded')) {
        setLoadError('Limite diário gratuito do banco atingido. Tente novamente amanhã.');
      } else {
        setLoadError('Não conseguimos carregar o status da votação agora.');
      }
    } finally {
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      void syncVotes(currentUser);
    });
    return unsubscribe;
  }, [syncVotes]);

  async function handleSignIn() {
    playConfirmSound();
    setSigningIn(true);
    setAuthError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const code = (error as { code?: string }).code ?? '';
      if (code === 'auth/popup-closed-by-user') {
        setAuthError('Login cancelado.');
      } else if (code === 'auth/unauthorized-domain') {
        setAuthError('Este domínio ainda não foi autorizado no Firebase Authentication.');
      } else {
        setAuthError('Não foi possível entrar com sua conta Google.');
      }
    } finally {
      setSigningIn(false);
    }
  }

  async function handleSignOut() {
    playBackSound();
    try {
      await signOut(auth);
    } catch {
      // ignore sign-out errors
    }
  }

  async function handleSyncMissingVoters() {
    if (!user || syncingVoters) {
      return;
    }
    playButtonClickSound();
    setSyncingVoters(true);
    setSyncVotersMessage('');
    try {
      const result = await syncMissingVotersAsOwner(user, true);
      setData((prev) => ({
        ...prev,
        enquete: {
          ...prev.enquete,
          votantesNomes: result.names,
        },
      }));
      if (result.failedCount > 0) {
        const shortErr = result.lastError.replace(/[^\w\s.,:;()-]/g, '').trim().slice(0, 70);
        setSyncVotersMessage(
          `Sincronizados: ${result.syncedCount}, falharam: ${result.failedCount}${
            shortErr ? ` (${shortErr})` : ''
          }.`
        );
      } else if (result.syncedCount > 0) {
        setSyncVotersMessage(`${result.syncedCount} nome(s) sincronizado(s)!`);
      } else if (result.names.length >= totalVotes) {
        setSyncVotersMessage('Todos os nomes já estão na lista.');
      } else {
        setSyncVotersMessage(`Nenhum voto extra encontrado (lidos: ${result.totalRead}).`);
      }
    } catch (error) {
      const raw = error instanceof Error ? error.message : String(error);
      const short = raw.replace(/[^\w\s.,:;()-]/g, '').trim().slice(0, 90);
      setSyncVotersMessage(`Erro ao sincronizar: ${short || 'verifique sua conexão'}`);
    } finally {
      setSyncingVoters(false);
    }
  }

  async function handleVote(
    nome: string,
    jogosIds: string[]
  ): Promise<{ ok: boolean; erro?: string }> {
    if (!user) {
      return { ok: false, erro: 'Entre com sua conta Google antes de votar.' };
    }
    setSubmitting(true);
    try {
      const updated = await submitVoteToFirestore(user, nome, jogosIds);
      setData(updated);
      setVoteCountLoaded(true);
      if (updated.enquete.resultadosLiberados) {
        setActiveTab('resultado');
      }
      return { ok: true };
    } catch (error) {
      if (error instanceof VoteValidationError) {
        return { ok: false, erro: error.message };
      }

      const rawMessage = error instanceof Error ? error.message : '';
      let parsedError = rawMessage;
      let emailVerified: boolean | null | undefined;
      let isGoogleProvider = false;
      try {
        const info = JSON.parse(rawMessage) as {
          error?: string;
          authInfo?: {
            emailVerified?: boolean | null;
            providerInfo?: Array<{ providerId?: string | null }>;
          };
        };
        if (typeof info.error === 'string') {
          parsedError = info.error;
        }
        emailVerified = info.authInfo?.emailVerified;
        isGoogleProvider = Boolean(
          info.authInfo?.providerInfo?.some((p) => p.providerId === 'google.com')
        );
      } catch {
        // non-JSON error message
      }

      const lower = parsedError.toLowerCase();
      if (lower.includes('quota exceeded')) {
        return {
          ok: false,
          erro: 'Limite diário gratuito do banco atingido. Tente novamente amanhã.',
        };
      }
      if (emailVerified === false && !isGoogleProvider) {
        return {
          ok: false,
          erro: 'Sua conta Google precisa estar com o e-mail verificado para votar.',
        };
      }
      if (lower.includes('missing or insufficient permissions') || lower.includes('permission-denied')) {
        return {
          ok: false,
          erro: 'Permissão negada ao salvar o voto. Saia e entre novamente com sua conta Google (permission-denied).',
        };
      }
      if (lower.includes('unauthenticated')) {
        return {
          ok: false,
          erro: 'Sua sessão expirou. Saia e entre novamente com sua conta Google.',
        };
      }
      if (lower.includes('aborted') || lower.includes('contention')) {
        return {
          ok: false,
          erro: 'Outra pessoa votou ao mesmo tempo. Clique em confirmar novamente.',
        };
      }
      if (lower.includes('offline') || lower.includes('unavailable') || lower.includes('network')) {
        return {
          ok: false,
          erro: 'Sem conexão com o servidor. Verifique sua internet e tente novamente.',
        };
      }

      const shortDetail = parsedError.replace(/[^\w\s.,:;()-]/g, '').trim().slice(0, 80);
      return {
        ok: false,
        erro: shortDetail
          ? `Não foi possível salvar seu voto agora (${shortDetail}).`
          : 'Não foi possível salvar seu voto agora. Verifique se já votou ou tente novamente.',
      };
    } finally {
      setSubmitting(false);
    }
  }

  function handleLinkClick(target: RoutePath, sound: 'click' | 'back' | 'confirm' = 'click') {
    return (event: MouseEvent<HTMLAnchorElement>) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
        return;
      }
      event.preventDefault();
      if (sound === 'back') {
        playBackSound();
      } else if (sound === 'confirm') {
        playConfirmSound();
      } else {
        playButtonClickSound();
      }
      navigate(target);
    };
  }

  const clubName = data.clube.nome;
  const clubLogo = data.clube.logoUrl;
  const totalVotes = data.enquete.totalVotos;
  const totalParticipants = data.enquete.totalParticipantes;
  const remainingVotes = Math.max(0, totalParticipants - totalVotes);
  const progressPct =
    totalParticipants > 0
      ? Math.min(100, Math.round((totalVotes / totalParticipants) * 100))
      : 0;

  return (
    <div className="club-backdrop flex min-h-screen flex-col text-[#F4EEFF]">
      <header className="sticky top-0 z-30 border-b border-[#24193B]/90 bg-[#090510]/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-3 sm:gap-8 sm:px-6 lg:px-8">
          <a
            href="/"
            onClick={handleLinkClick('/')}
            className="whitespace-nowrap shrink-0 rounded font-display text-base font-bold tracking-wide text-[#F4EEFF] transition-colors hover:text-[#C084FC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC] sm:text-xl"
          >
            {clubName}
          </a>

          <nav
            aria-label="Navegação principal"
            className="hidden items-center gap-6 text-sm font-medium sm:flex"
          >
            <a
              href="/"
              onClick={handleLinkClick('/')}
              aria-current={route === '/' ? 'page' : undefined}
              className={`whitespace-nowrap shrink-0 rounded underline-offset-4 transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC] ${
                route === '/' ? 'text-[#F4EEFF]' : 'text-[#A599BE] hover:text-[#F4EEFF]'
              }`}
            >
              Início
            </a>
            <a
              href="/votacao"
              onClick={handleLinkClick('/votacao')}
              aria-current={route === '/votacao' ? 'page' : undefined}
              className={`whitespace-nowrap shrink-0 rounded underline-offset-4 transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC] ${
                route === '/votacao' ? 'text-[#F4EEFF]' : 'text-[#A599BE] hover:text-[#F4EEFF]'
              }`}
            >
              Votação
            </a>
            <a
              href="/mural"
              onClick={handleLinkClick('/mural')}
              aria-current={route === '/mural' ? 'page' : undefined}
              className={`whitespace-nowrap shrink-0 rounded underline-offset-4 transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC] ${
                route === '/mural' ? 'text-[#F4EEFF]' : 'text-[#A599BE] hover:text-[#F4EEFF]'
              }`}
            >
              Mural
            </a>
          </nav>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {route === '/' ? (
              <div
                ref={musicMenuRef}
                data-music-toggle="true"
                className="relative flex items-center gap-1.5"
              >
              <button
                type="button"
                onClick={() => {
                  playButtonClickSound();
                  setTrackMenuOpen((open) => !open);
                }}
                aria-expanded={trackMenuOpen}
                aria-haspopup="menu"
                aria-label="Escolher música de fundo"
                title="Trocar música"
                className={`flex h-9 w-9 items-center justify-center rounded-full border bg-[#120C1E]/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC] ${
                  trackMenuOpen
                    ? 'border-[#A855F7] text-[#F4EEFF]'
                    : 'border-[#2C1E48] text-[#A599BE] hover:border-[#A855F7] hover:text-[#F4EEFF]'
                }`}
              >
                <Music className="h-4 w-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={handleToggleMusic}
                aria-pressed={musicEnabled && musicPlaying}
                aria-label={
                  musicEnabled
                    ? 'Silenciar música de fundo'
                    : 'Ativar música de fundo'
                }
                title={musicEnabled ? 'Silenciar música' : 'Ativar música'}
                className={`flex h-9 w-9 items-center justify-center rounded-full border bg-[#120C1E]/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC] ${
                  musicEnabled && musicPlaying
                    ? 'border-[#A855F7]/70 text-[#FACC15] hover:border-[#C084FC]'
                    : 'border-[#2C1E48] text-[#A599BE] hover:border-[#A855F7] hover:text-[#FACC15]'
                }`}
              >
                {musicEnabled ? (
                  <Volume2 className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <VolumeX className="h-4 w-4" aria-hidden="true" />
                )}
              </button>

              {trackMenuOpen && (
                <div
                  role="menu"
                  aria-label="Músicas de fundo"
                  className="absolute right-0 top-11 z-40 w-56 overflow-hidden rounded-2xl border border-[#3B2A5F] bg-[#120C1E]/95 p-1.5 backdrop-blur-md"
                >
                  <p className="px-2.5 pb-1 pt-1 text-[11px] font-medium tracking-wide text-[#8F7EB3]">
                    Música de fundo
                  </p>
                  {HOME_TRACKS.map((track) => {
                    const isActive = selectedTrack === track.id;
                    return (
                      <button
                        key={track.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={isActive}
                        onClick={() => handleSelectTrack(track.id)}
                        className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC] ${
                          isActive
                            ? 'bg-[#A855F7]/20 text-[#F4EEFF]'
                            : 'text-[#CFC2EA] hover:bg-[#1E1433]'
                        }`}
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-xs font-semibold">
                            {track.label}
                          </span>
                          <span className="block truncate text-[11px] text-[#9B8AB9]">
                            {track.subtitle}
                          </span>
                        </span>
                        {isActive && (
                          <Check
                            className="h-3.5 w-3.5 shrink-0 text-[#FACC15]"
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
              </div>
            ) : (
              <div className="hidden w-[78px] shrink-0 sm:block" aria-hidden="true" />
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-8 pt-6 sm:px-6 sm:pb-14 sm:pt-10 lg:px-8">
        {route === '/' ? (
          <div className="relative mx-auto flex max-w-md flex-col items-center justify-center py-4 sm:max-w-xl sm:py-10">

            <div className="relative flex flex-col items-center text-center">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-2 h-36 w-36 rounded-full bg-[#A855F7]/20 blur-2xl sm:h-44 sm:w-44"
              />
              {logoFailed ? (
                <div className="relative flex h-32 w-32 flex-col items-center justify-center rounded-2xl border border-[#3B2A5F] bg-[#120C1E] p-3 sm:h-40 sm:w-40">
                  <Gamepad2 className="h-10 w-10 text-[#C084FC]" aria-hidden="true" />
                </div>
              ) : (
                <img
                  src={clubLogo}
                  alt={`Logo do ${clubName}`}
                  referrerPolicy="no-referrer"
                  onError={() => setLogoFailed(true)}
                  className="relative h-44 w-44 object-contain sm:h-52 sm:w-52"
                />
              )}

              <h1 className="headline-balance mt-3 font-display text-3xl font-bold leading-tight tracking-tight text-[#F4EEFF] sm:text-4xl">
                {clubName}
              </h1>
            </div>

            <section
              aria-label="Áreas do clube"
              className="mt-7 grid w-full grid-cols-2 gap-3 sm:mt-8 sm:gap-5"
            >
              <a
                href="/votacao"
                onClick={handleLinkClick('/votacao', 'confirm')}
                className="group flex min-h-[132px] flex-col items-center justify-center rounded-2xl border border-[#2C1E48] bg-[#120C1E] px-4 py-5 text-center transition-colors duration-200 hover:border-[#A855F7] hover:bg-[#170F27] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC] sm:min-h-[156px] sm:p-6"
              >
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#A855F7]/15 text-[#C084FC] transition-colors group-hover:bg-[#A855F7]/25">
                  <Vote className="h-5 w-5" aria-hidden="true" />
                </div>
                <h2 className="mt-3 font-display text-xl font-semibold text-[#F4EEFF] sm:text-2xl">
                  Votação
                </h2>
                <span className="mt-1 inline-flex items-center gap-1 font-mono text-xs tabular-nums text-[#A599BE] group-hover:text-[#FACC15]">
                  {data.enquete.resultadosLiberados
                    ? 'Ver resultado'
                    : voteCountLoaded
                    ? `${totalVotes}/${totalParticipants} votos`
                    : `${data.enquete.jogos.length} jogos`}
                  <ArrowRight
                    className="h-3 w-3 transition-transform group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </span>
              </a>

              <a
                href="/mural"
                onClick={handleLinkClick('/mural', 'confirm')}
                className="group flex min-h-[132px] flex-col items-center justify-center rounded-2xl border border-[#2C1E48] bg-[#120C1E] px-4 py-5 text-center transition-colors duration-200 hover:border-[#A855F7] hover:bg-[#170F27] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC] sm:min-h-[156px] sm:p-6"
              >
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#FACC15]/12 text-[#FACC15] transition-colors group-hover:bg-[#FACC15]/20">
                  <BookOpen className="h-5 w-5" aria-hidden="true" />
                </div>
                <h2 className="mt-3 font-display text-xl font-semibold text-[#F4EEFF] sm:text-2xl">
                  Mural
                </h2>
                <span className="mt-1 inline-flex items-center gap-1 font-mono text-xs tabular-nums text-[#A599BE] group-hover:text-[#FACC15]">
                  {data.mural.length} {data.mural.length === 1 ? 'post' : 'posts'}
                  <ArrowRight
                    className="h-3 w-3 transition-transform group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </span>
              </a>
            </section>

            <section
              aria-label="Progresso da votação"
              className="mt-4 w-full rounded-2xl border border-[#2C1E48] bg-[#120C1E] p-4 sm:mt-5 sm:p-5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-medium text-[#E6DCFA]">
                  <Users className="h-4 w-4 text-[#C084FC]" aria-hidden="true" />
                  <span>Progresso da votação</span>
                </div>
                <span className="font-mono text-xs tabular-nums text-[#A599BE]">
                  {voteCountLoaded ? `${totalVotes}/${totalParticipants}` : `—/${totalParticipants}`}
                </span>
              </div>

              <div
                role="progressbar"
                aria-valuenow={voteCountLoaded ? totalVotes : 0}
                aria-valuemin={0}
                aria-valuemax={totalParticipants}
                aria-label="Votos registrados"
                className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-[#1C1230]"
              >
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    remainingVotes === 0 && voteCountLoaded
                      ? 'bg-gradient-to-r from-[#A855F7] to-[#FACC15]'
                      : 'bg-[#A855F7]'
                  }`}
                  style={{ width: `${voteCountLoaded ? progressPct : 0}%` }}
                />
              </div>

              <div className="mt-3.5 grid grid-cols-2 gap-2.5 sm:gap-3">
                <div className="rounded-xl border border-[#24193B] bg-[#0D0817] px-3 py-2.5 text-center">
                  <p className="font-mono text-xl font-bold tabular-nums text-[#F4EEFF]">
                    {voteCountLoaded ? totalVotes : '—'}
                  </p>
                  <p className="mt-0.5 text-xs text-[#A599BE]">Já votaram</p>
                </div>
                <div className="rounded-xl border border-[#24193B] bg-[#0D0817] px-3 py-2.5 text-center">
                  <p
                    className={`font-mono text-xl font-bold tabular-nums ${
                      voteCountLoaded && remainingVotes === 0 ? 'text-[#C084FC]' : 'text-[#FACC15]'
                    }`}
                  >
                    {voteCountLoaded ? remainingVotes : '—'}
                  </p>
                  <p className="mt-0.5 text-xs text-[#A599BE]">Faltam</p>
                </div>
              </div>

              {voteCountLoaded && remainingVotes === 0 && (
                <p className="mt-3 text-center text-xs font-medium text-[#FACC15]">
                  Todos votaram! Resultado liberado.
                </p>
              )}

              <div className="mt-4 border-t border-[#24193B] pt-3.5">
                <p className="text-xs font-medium text-[#C8BBE4]">Quem já votou</p>

                {!voteCountLoaded ? (
                  <p className="mt-2 text-xs text-[#8F7EB3]">Carregando lista...</p>
                ) : data.enquete.votantesNomes.length > 0 ? (
                  <ul
                    aria-label="Pessoas que já votaram"
                    className="mt-2.5 flex flex-wrap gap-2"
                  >
                    {data.enquete.votantesNomes.map((nome, idx) => (
                      <li
                        key={`${nome}-${idx}`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C1E48] bg-[#0D0817] px-2.5 py-1.5 text-xs font-medium text-[#F4EEFF]"
                      >
                        <Check
                          className="h-3.5 w-3.5 shrink-0 text-[#2DD4BF]"
                          aria-hidden="true"
                        />
                        <span>{nome}</span>
                      </li>
                    ))}
                  </ul>
                ) : totalVotes === 0 ? (
                  <p className="mt-2 text-xs text-[#8F7EB3]">Ninguém votou ainda.</p>
                ) : null}

                {voteCountLoaded && totalVotes > data.enquete.votantesNomes.length && (
                  <p className="mt-2 text-[11px] leading-relaxed text-[#8F7EB3]">
                    {data.enquete.votantesNomes.length === 0
                      ? 'Os nomes de quem já votou aparecem aqui assim que entrarem novamente no site.'
                      : `+ ${totalVotes - data.enquete.votantesNomes.length} ${
                          totalVotes - data.enquete.votantesNomes.length === 1
                            ? 'voto anterior aparece'
                            : 'votos anteriores aparecem'
                        } aqui ao entrar no site.`}
                  </p>
                )}

                {voteCountLoaded &&
                  isClubOwnerUser(user) &&
                  (totalVotes > data.enquete.votantesNomes.length || syncVotersMessage) && (
                    <div className="mt-3 flex flex-col gap-2">
                      {totalVotes > data.enquete.votantesNomes.length && (
                        <button
                          type="button"
                          disabled={syncingVoters}
                          onClick={() => void handleSyncMissingVoters()}
                          className="inline-flex min-h-[36px] w-fit items-center gap-2 rounded-lg border border-[#3B2A5F] bg-[#181126] px-3 py-1.5 text-xs font-medium text-[#E5DBFA] transition-colors hover:border-[#A855F7] hover:text-[#F4EEFF] disabled:opacity-60"
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 ${syncingVoters ? 'animate-spin' : ''}`}
                            aria-hidden="true"
                          />
                          {syncingVoters ? 'Sincronizando...' : 'Sincronizar nomes agora'}
                        </button>
                      )}
                      {syncVotersMessage && (
                        <p className="text-[11px] text-[#C084FC]">{syncVotersMessage}</p>
                      )}
                    </div>
                  )}

                {voteCountLoaded && remainingVotes > 0 && (
                  <p className="mt-2.5 text-[11px] text-[#7E6FA0]">
                    Os jogos escolhidos só aparecem quando sair o resultado.
                  </p>
                )}
              </div>
            </section>
          </div>
        ) : route === '/votacao' ? (
          <div className="mx-auto max-w-4xl">
            <a
              href="/"
              onClick={handleLinkClick('/', 'back')}
              className="mb-6 inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap rounded text-sm font-medium text-[#C8BBE4] transition-colors hover:text-[#F4EEFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Voltar para o início
            </a>

            {loadError ? (
              <div className="mb-4 flex flex-col items-center justify-between gap-3 rounded-2xl border border-[#3B2A5F] bg-[#120C1E] p-5 text-center sm:flex-row sm:text-left">
                <p className="text-sm text-[#CFC2EA]">{loadError}</p>
                <button
                  type="button"
                  onClick={() => {
                    playConfirmSound();
                    void syncVotes(user);
                  }}
                  className="inline-flex min-h-[38px] shrink-0 items-center gap-2 whitespace-nowrap rounded-xl bg-[#A855F7] px-4 py-1.5 text-xs font-semibold text-[#090510] transition-colors hover:bg-[#B96FFF]"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Tentar novamente
                </button>
              </div>
            ) : null}

            <VotingBlock
              enquete={data.enquete}
              meuVoto={data.meuVoto}
              activeTab={activeTab}
              onTabChange={setActiveTab}
              onSubmitVote={handleVote}
              submitting={submitting || syncing}
              nameInputRef={nameInputRef}
              isAuthenticated={Boolean(user)}
              authReady={authReady}
              userDisplayName={user?.displayName ?? ''}
              signingIn={signingIn}
              authError={authError}
              onSignIn={() => void handleSignIn()}
              onSignOut={() => void handleSignOut()}
            />
          </div>
        ) : (
          <div className="mx-auto max-w-4xl">
            <a
              href="/"
              onClick={handleLinkClick('/', 'back')}
              className="mb-6 inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap rounded text-sm font-medium text-[#C8BBE4] transition-colors hover:text-[#F4EEFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Voltar para o início
            </a>

            <NoticeBoardBlock posts={data.mural} />
          </div>
        )}
      </main>

      <footer className="border-t border-[#24193B]">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 py-6 text-xs text-[#8F7EB3] sm:flex-row sm:px-6 lg:px-8">
          <span>{clubName}</span>
          <span>Clube criado por Miquéias</span>
        </div>
      </footer>

      {welcomeOpen && route === '/' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="bem-vindo-titulo"
          data-music-toggle="true"
          className="animate-vote-overlay fixed inset-0 z-50 flex items-center justify-center bg-[#06030C]/85 p-4 backdrop-blur-sm"
        >
          <div className="animate-vote-card relative flex w-full max-w-sm flex-col items-center rounded-2xl border border-[#3B2A5F] bg-[#140D22] px-6 py-7 text-center">
            {logoFailed ? (
              <div className="flex h-20 w-20 items-center justify-center rounded-2xl border border-[#3B2A5F] bg-[#0D0817]">
                <Gamepad2 className="h-9 w-9 text-[#C084FC]" aria-hidden="true" />
              </div>
            ) : (
              <img
                src={clubLogo}
                alt={`Logo do ${clubName}`}
                referrerPolicy="no-referrer"
                onError={() => setLogoFailed(true)}
                className="h-24 w-24 object-contain"
              />
            )}

            <h2
              id="bem-vindo-titulo"
              className="mt-4 font-display text-2xl font-bold text-[#F4EEFF]"
            >
              Bem-vindo!
            </h2>
            <p className="mt-2 max-w-[30ch] text-sm leading-relaxed text-[#CFC2EA]">
              Ative a música para entrar no clima do {clubName}.
            </p>

            <button
              type="button"
              onClick={handleWelcomeEnableMusic}
              className="mt-6 inline-flex min-h-[44px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[#A855F7] px-5 py-2.5 text-sm font-semibold text-[#090510] transition-colors hover:bg-[#B96FFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15]"
            >
              <Volume2 className="h-4 w-4" aria-hidden="true" />
              Entrar com música
            </button>

            <button
              type="button"
              onClick={handleWelcomeSkipMusic}
              className="mt-3 min-h-[36px] rounded-lg px-4 py-1.5 text-xs font-medium text-[#A599BE] transition-colors hover:text-[#F4EEFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC]"
            >
              Continuar sem som
            </button>
          </div>
        </div>
      )}

      <RetroTransition phase={transitionPhase} />
    </div>
  );
}
