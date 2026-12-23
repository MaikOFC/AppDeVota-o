import { useEffect, useId, useRef, useState } from 'react';
import { Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { playButtonClickSound, setVideoAudioActive } from '../utils/retroAudio';

interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  mute: () => void;
  unMute: () => void;
  setVolume: (volume: number) => void;
  isMuted: () => boolean;
  loadModule?: (moduleName: string) => void;
  setOption?: (moduleName: string, option: string, value: unknown) => void;
  destroy: () => void;
}

interface YTPlayerEvent {
  target: YTPlayerInstance;
  data: number;
}

interface YTGlobal {
  Player: new (
    element: HTMLElement | string,
    options: {
      host?: string;
      videoId: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: YTPlayerEvent) => void;
        onStateChange?: (event: YTPlayerEvent) => void;
      };
    }
  ) => YTPlayerInstance;
  PlayerState: {
    UNSTARTED: number;
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
    CUED: number;
  };
}

declare global {
  interface Window {
    YT?: YTGlobal;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<YTGlobal> | null = null;

function loadYouTubeApi(): Promise<YTGlobal> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('No window'));
  }
  if (window.YT && window.YT.Player) {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) {
    return ytApiPromise;
  }

  ytApiPromise = new Promise<YTGlobal>((resolve, reject) => {
    const previousReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previousReady?.();
      if (window.YT && window.YT.Player) {
        resolve(window.YT);
      } else {
        reject(new Error('YouTube API unavailable'));
      }
    };

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src="https://www.youtube.com/iframe_api"]'
    );
    if (!existingScript) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        ytApiPromise = null;
        reject(new Error('Failed to load YouTube API'));
      };
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

function extractVideoIdFromEmbedUrl(embedUrl: string): string | null {
  try {
    const parsed = new URL(embedUrl);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'www.youtube-nocookie.com') {
      return null;
    }
    const match = parsed.pathname.match(/^\/embed\/([a-zA-Z0-9_-]{11})$/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

interface CleanYoutubePlayerProps {
  embedUrl: string;
  title: string;
  onPlayTriggered?: () => void;
}

export function CleanYoutubePlayer({
  embedUrl,
  title,
  onPlayTriggered,
}: CleanYoutubePlayerProps) {
  const containerId = useId().replace(/:/g, '');
  const mountRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const [ready, setReady] = useState<boolean>(false);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [fallbackIframe, setFallbackIframe] = useState<boolean>(false);
  const [hasStarted, setHasStarted] = useState<boolean>(false);

  const videoId = extractVideoIdFromEmbedUrl(embedUrl);

  useEffect(() => {
    if (!videoId || !mountRef.current) {
      return;
    }

    let cancelled = false;
    setReady(false);
    setFallbackIframe(false);
    setIsPlaying(false);
    setIsMuted(false);
    setHasStarted(false);

    const hostEl = mountRef.current;
    hostEl.innerHTML = '';
    const innerTarget = document.createElement('div');
    innerTarget.id = `yt-player-${containerId}`;
    innerTarget.className = 'h-full w-full';
    hostEl.appendChild(innerTarget);

    loadYouTubeApi()
      .then((YT) => {
        if (cancelled) {
          return;
        }
        const player = new YT.Player(innerTarget, {
          host: 'https://www.youtube-nocookie.com',
          videoId,
          playerVars: {
            autoplay: 0,
            mute: 0,
            cc_load_policy: 1,
            cc_lang_pref: 'pt',
            hl: 'pt-BR',
            controls: 0,
            rel: 0,
            playsinline: 1,
            modestbranding: 1,
            iv_load_policy: 3,
            disablekb: 1,
            fs: 0,
            loop: 1,
            playlist: videoId,
          },
          events: {
            onReady: (event) => {
              if (cancelled) {
                return;
              }
              playerRef.current = event.target;
              setReady(true);
              try {
                event.target.unMute();
                event.target.setVolume(100);
                event.target.loadModule?.('captions');
                event.target.setOption?.('captions', 'track', { languageCode: 'pt' });
              } catch {
                // some videos have no captions track
              }
              setIsMuted(event.target.isMuted());
            },
            onStateChange: (event) => {
              if (cancelled) {
                return;
              }
              if (event.data === YT.PlayerState.PLAYING) {
                setIsPlaying(true);
                setIsMuted(event.target.isMuted());
                setVideoAudioActive(containerId, true);
              } else if (
                event.data === YT.PlayerState.PAUSED ||
                event.data === YT.PlayerState.ENDED
              ) {
                setIsPlaying(false);
                setVideoAudioActive(containerId, false);
              }
            },
          },
        });
        playerRef.current = player;
      })
      .catch(() => {
        if (!cancelled) {
          setFallbackIframe(true);
        }
      });

    return () => {
      cancelled = true;
      setVideoAudioActive(containerId, false);
      try {
        playerRef.current?.destroy();
      } catch {
        // ignore cleanup errors
      }
      playerRef.current = null;
      hostEl.innerHTML = '';
    };
  }, [videoId, containerId]);

  if (!videoId) {
    return null;
  }

  function handleTogglePlay() {
    const player = playerRef.current;
    if (!player || !ready) {
      return;
    }
    playButtonClickSound();
    if (isPlaying) {
      player.pauseVideo();
      setIsPlaying(false);
      setVideoAudioActive(containerId, false);
    } else {
      try {
        if (!isMuted) {
          player.unMute();
          player.setVolume(100);
        }
        player.loadModule?.('captions');
        player.setOption?.('captions', 'track', { languageCode: 'pt' });
      } catch {
        // ignore audio/captions errors
      }
      setVideoAudioActive(containerId, true);
      player.playVideo();
      setIsPlaying(true);
      if (!hasStarted) {
        setHasStarted(true);
        onPlayTriggered?.();
      }
    }
  }

  function handleToggleMute() {
    const player = playerRef.current;
    if (!player || !ready) {
      return;
    }
    playButtonClickSound();
    if (isMuted) {
      player.unMute();
      player.setVolume(100);
      setIsMuted(false);
    } else {
      player.mute();
      setIsMuted(true);
    }
  }

  return (
    <div className="relative w-full overflow-hidden rounded-xl border border-[#2C1E48] bg-[#090510]">
      <div className="relative aspect-video w-full select-none">
        {fallbackIframe ? (
          <div className="relative h-full w-full">
            <iframe
              src={`https://www.youtube-nocookie.com/embed/${videoId}?autoplay=0&mute=0&cc_load_policy=1&cc_lang_pref=pt&hl=pt-BR&controls=0&rel=0&playsinline=1&modestbranding=1&iv_load_policy=3&disablekb=1&fs=0`}
              title={`Preview de ${title}`}
              className="h-full w-full"
              referrerPolicy="strict-origin-when-cross-origin"
              allow="autoplay; encrypted-media; picture-in-picture"
            />
            {!hasStarted && (
              <button
                type="button"
                onClick={() => {
                  playButtonClickSound();
                  setHasStarted(true);
                  setVideoAudioActive(containerId, true);
                  onPlayTriggered?.();
                }}
                aria-label={`Assistir preview de ${title}`}
                className="absolute inset-0 z-10 flex items-center justify-center bg-[#090510]/80 backdrop-blur-xs transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#C084FC]"
              >
                <span className="flex h-16 w-16 items-center justify-center rounded-full border border-[#A855F7]/60 bg-[#120C1E] text-[#F4EEFF]">
                  <Play className="ml-0.5 h-7 w-7 fill-current" />
                </span>
              </button>
            )}
          </div>
        ) : (
          <>
            <div
              ref={mountRef}
              className="pointer-events-none h-full w-full [&_iframe]:pointer-events-none [&_iframe]:h-full [&_iframe]:w-full"
            />

            <button
              type="button"
              disabled={!ready}
              onClick={handleTogglePlay}
              aria-label={
                isPlaying ? `Pausar preview de ${title}` : `Reproduzir preview de ${title}`
              }
              className="absolute inset-0 z-10 cursor-pointer bg-transparent disabled:cursor-wait focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#C084FC]"
            />

            {!isPlaying && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-[#090510]/85 backdrop-blur-xs transition-opacity"
              >
                <span
                  className={`flex h-16 w-16 items-center justify-center rounded-full border border-[#A855F7]/50 bg-[#120C1E] text-[#F4EEFF] transition-opacity ${
                    ready ? 'opacity-100' : 'opacity-60'
                  }`}
                >
                  <Play className="ml-0.5 h-7 w-7 fill-current" />
                </span>
              </div>
            )}

            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-center justify-end gap-2 bg-gradient-to-t from-[#090510]/80 via-[#090510]/25 to-transparent px-3 pb-3 pt-8">
              <button
                type="button"
                disabled={!ready}
                onClick={handleTogglePlay}
                aria-label={isPlaying ? 'Pausar vídeo' : 'Reproduzir vídeo'}
                title={isPlaying ? 'Pausar' : 'Reproduzir'}
                className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full border border-[#F4EEFF]/20 bg-[#090510]/80 text-[#F4EEFF] backdrop-blur-xs transition-colors hover:border-[#A855F7] hover:bg-[#19112A] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC]"
              >
                {isPlaying ? (
                  <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                ) : (
                  <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                disabled={!ready}
                onClick={handleToggleMute}
                aria-label={isMuted ? 'Ativar som' : 'Silenciar som'}
                title={isMuted ? 'Ativar som' : 'Silenciar'}
                className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full border border-[#F4EEFF]/20 bg-[#090510]/80 text-[#F4EEFF] backdrop-blur-xs transition-colors hover:border-[#A855F7] hover:bg-[#19112A] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC]"
              >
                {isMuted ? (
                  <VolumeX className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Volume2 className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
