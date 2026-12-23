import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type RefObject } from 'react';
import { Check, ChevronDown, Crown, ExternalLink, Lock, LogIn, Play, Vote } from 'lucide-react';
import type { ClubPayload } from '../types';
import {
  playButtonClickSound,
  playConfirmSound,
  playErrorSound,
  playSelectSound,
  playVoteFanfareSound,
} from '../utils/retroAudio';
import { isSafeHttpUrl } from '../utils/voterToken';
import { CleanYoutubePlayer } from './CleanYoutubePlayer';

interface VotingBlockProps {
  enquete: ClubPayload['enquete'];
  meuVoto: ClubPayload['meuVoto'];
  activeTab: 'votar' | 'resultado';
  onTabChange: (tab: 'votar' | 'resultado') => void;
  onSubmitVote: (nome: string, jogosIds: string[]) => Promise<{ ok: boolean; erro?: string }>;
  submitting: boolean;
  nameInputRef: RefObject<HTMLInputElement | null>;
  isAuthenticated: boolean;
  authReady: boolean;
  userDisplayName: string;
  signingIn: boolean;
  authError: string;
  onSignIn: () => void;
  onSignOut: () => void;
}

const SPARKS = [
  { x: '-62px', y: '-34px', color: '#FACC15' },
  { x: '62px', y: '-36px', color: '#A855F7' },
  { x: '-72px', y: '8px', color: '#2DD4BF' },
  { x: '72px', y: '10px', color: '#FACC15' },
  { x: '-44px', y: '50px', color: '#C084FC' },
  { x: '46px', y: '48px', color: '#2DD4BF' },
  { x: '0px', y: '-62px', color: '#C084FC' },
  { x: '0px', y: '60px', color: '#A855F7' },
];

function formatVoteLabel(count: number): string {
  return count === 1 ? '1 voto' : `${count} votos`;
}

function formatGameList(titles: string[]): string {
  if (titles.length <= 1) {
    return titles[0] ?? '';
  }
  if (titles.length === 2) {
    return `${titles[0]} e ${titles[1]}`;
  }
  return `${titles.slice(0, -1).join(', ')} e ${titles[titles.length - 1]}`;
}

function isSafeYoutubeEmbedUrl(url?: string): boolean {
  if (!url) {
    return false;
  }
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'www.youtube-nocookie.com' &&
      /^\/embed\/[a-zA-Z0-9_-]{11}$/.test(parsed.pathname)
    );
  } catch {
    return false;
  }
}

export function VotingBlock({
  enquete,
  meuVoto,
  activeTab,
  onTabChange,
  onSubmitVote,
  submitting,
  nameInputRef,
  isAuthenticated,
  authReady,
  userDisplayName,
  signingIn,
  authError,
  onSignIn,
  onSignOut,
}: VotingBlockProps) {
  const introStorageKey = `clube-votacao-intro-visto-${enquete.id}`;
  const unlockedStorageKey = `clube-trailers-vistos-${enquete.id}`;

  const [introSeen, setIntroSeen] = useState<boolean>(() => {
    if (typeof window === 'undefined') {
      return false;
    }
    try {
      return window.localStorage.getItem(introStorageKey) === '1';
    } catch {
      return false;
    }
  });
  const [unlockedGameIds, setUnlockedGameIds] = useState<string[]>(() => {
    if (typeof window === 'undefined') {
      return [];
    }
    try {
      const raw = window.localStorage.getItem(unlockedStorageKey);
      if (!raw) {
        return [];
      }
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter((id): id is string => typeof id === 'string')
        : [];
    } catch {
      return [];
    }
  });
  const [trailerHintGameId, setTrailerHintGameId] = useState<string | null>(null);

  const [selectedGameIds, setSelectedGameIds] = useState<string[]>([]);
  const [expandedGameId, setExpandedGameId] = useState<string | null>(null);
  const [voterName, setVoterName] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [showCelebration, setShowCelebration] = useState<boolean>(false);
  const [lastVoteSummary, setLastVoteSummary] = useState<{
    pessoa: string;
    jogos: string;
  } | null>(null);

  const prefilledForRef = useRef<boolean>(false);

  useEffect(() => {
    if (!isAuthenticated) {
      prefilledForRef.current = false;
      return;
    }
    if (!prefilledForRef.current && userDisplayName) {
      prefilledForRef.current = true;
      setVoterName(userDisplayName.slice(0, 40));
    }
  }, [isAuthenticated, userDisplayName]);

  const maxChoices = enquete.regras.maxJogosPorVoto || 2;

  function handleDismissIntro() {
    playConfirmSound();
    setIntroSeen(true);
    try {
      window.localStorage.setItem(introStorageKey, '1');
    } catch {
      // ignore storage errors
    }
  }

  function markTrailerPlayed(gameId: string) {
    setTrailerHintGameId((current) => (current === gameId ? null : current));
    setUnlockedGameIds((current) => {
      if (current.includes(gameId)) {
        return current;
      }
      const updated = [...current, gameId];
      try {
        window.localStorage.setItem(unlockedStorageKey, JSON.stringify(updated));
      } catch {
        // ignore storage errors
      }
      return updated;
    });
  }

  const selectedGames = useMemo(
    () => enquete.jogos.filter((game) => selectedGameIds.includes(game.id)),
    [enquete.jogos, selectedGameIds]
  );

  const alphabeticalGames = useMemo(
    () =>
      [...enquete.jogos].sort((a, b) =>
        a.titulo.localeCompare(b.titulo, 'pt-BR', { sensitivity: 'base' })
      ),
    [enquete.jogos]
  );

  const rankedGames = useMemo(
    () =>
      [...enquete.jogos].sort(
        (a, b) =>
          b.votos - a.votos ||
          a.titulo.localeCompare(b.titulo, 'pt-BR', { sensitivity: 'base' })
      ),
    [enquete.jogos]
  );

  const canVote =
    enquete.ativa &&
    !meuVoto &&
    (enquete.totalParticipantes === 0 || enquete.totalVotos < enquete.totalParticipantes);
  const remainingVotes = Math.max(0, enquete.totalParticipantes - enquete.totalVotos);
  const effectiveTab: 'votar' | 'resultado' =
    enquete.resultadosLiberados ? activeTab : 'votar';

  useEffect(() => {
    if (!showCelebration) {
      return;
    }
    const timer = window.setTimeout(() => {
      setShowCelebration(false);
    }, 3200);
    return () => window.clearTimeout(timer);
  }, [showCelebration]);

  function isGameUnlocked(gameId: string, youtubeUrl?: string): boolean {
    if (!isSafeYoutubeEmbedUrl(youtubeUrl)) {
      return true;
    }
    return unlockedGameIds.includes(gameId);
  }

  function toggleGameSelection(gameId: string) {
    if (!canVote || submitting) {
      return;
    }
    const game = enquete.jogos.find((item) => item.id === gameId);
    if (game && !isGameUnlocked(game.id, game.youtubeUrl)) {
      playButtonClickSound();
      setExpandedGameId(game.id);
      setTrailerHintGameId(game.id);
      setErrorMsg('Aperte play no trailer do jogo para liberar o voto nele.');
      return;
    }
    setErrorMsg('');
    if (selectedGameIds.includes(gameId)) {
      playSelectSound(false);
      setSelectedGameIds((current) => current.filter((id) => id !== gameId));
      return;
    }
    if (selectedGameIds.length >= maxChoices) {
      playErrorSound();
      setErrorMsg(
        `Você já escolheu ${maxChoices} ${
          maxChoices === 1 ? 'jogo' : 'jogos'
        }. Desmarque um para trocar.`
      );
      return;
    }
    playSelectSound(true);
    setSelectedGameIds((current) => [...current, gameId]);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMsg('');

    const trimmedName = voterName.trim().replace(/\s+/g, ' ');
    if (selectedGameIds.length === 0) {
      playErrorSound();
      setErrorMsg('Escolha pelo menos 1 jogo da lista antes de confirmar.');
      return;
    }
    const lockedSelection = selectedGameIds.find((id) => {
      const game = enquete.jogos.find((item) => item.id === id);
      return game && !isGameUnlocked(game.id, game.youtubeUrl);
    });
    if (lockedSelection) {
      playErrorSound();
      setExpandedGameId(lockedSelection);
      setTrailerHintGameId(lockedSelection);
      setErrorMsg('Aperte play no trailer dos jogos selecionados antes de votar.');
      return;
    }
    if (trimmedName.length < 2) {
      playErrorSound();
      setErrorMsg('Digite seu nome (pelo menos 2 letras).');
      nameInputRef.current?.focus();
      return;
    }

    playConfirmSound();
    const pickedTitles = selectedGames.map((game) => game.titulo);
    const result = await onSubmitVote(trimmedName, selectedGameIds);
    if (!result.ok) {
      playErrorSound();
      setErrorMsg(result.erro ?? 'Não foi possível registrar seu voto agora.');
      return;
    }

    playVoteFanfareSound();
    setLastVoteSummary({
      pessoa: trimmedName,
      jogos: formatGameList(pickedTitles),
    });
    setShowCelebration(true);
    setVoterName('');
    setSelectedGameIds([]);
    setExpandedGameId(null);
  }

  return (
    <>
      <section
        id="votacao"
        aria-labelledby="votacao-titulo"
        className="flex flex-col rounded-2xl border border-[#2C1E48] bg-[#120C1E] p-5 sm:p-7"
      >
        <header className="flex flex-col gap-4 border-b border-[#2C1E48] pb-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-medium tracking-wide text-[#C084FC]">
              {enquete.ativa ? 'Votação aberta' : 'Votação encerrada'}
              <span aria-hidden="true" className="mx-2 text-[#6B5A8E]">
                ·
              </span>
              <span className="text-[#A599BE]">Até {enquete.encerramento}</span>
            </p>
            <h2
              id="votacao-titulo"
              className="headline-balance mt-1.5 font-display text-2xl font-semibold tracking-tight text-[#F4EEFF] sm:text-3xl"
            >
              {enquete.titulo}
            </h2>
            <p className="mt-1.5 text-sm text-[#A599BE]">
              Escolha até {maxChoices} {maxChoices === 1 ? 'jogo' : 'jogos'}. Abra o jogo e aperte
              play no trailer para liberar o voto.
            </p>
          </div>

          {enquete.resultadosLiberados && (
            <div
              role="tablist"
              aria-label="Visualização da votação"
              className="inline-flex shrink-0 self-start rounded-xl border border-[#261A3E] bg-[#0B0714] p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={effectiveTab === 'votar'}
                onClick={() => {
                  playButtonClickSound();
                  onTabChange('votar');
                }}
                className={`min-h-[36px] whitespace-nowrap shrink-0 rounded-lg px-4 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC] ${
                  effectiveTab === 'votar'
                    ? 'bg-[#A855F7] text-[#090510]'
                    : 'text-[#C8BBE4] hover:text-[#F4EEFF]'
                }`}
              >
                Votar
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={effectiveTab === 'resultado'}
                onClick={() => {
                  playButtonClickSound();
                  onTabChange('resultado');
                }}
                className={`min-h-[36px] whitespace-nowrap shrink-0 rounded-lg px-4 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC] ${
                  effectiveTab === 'resultado'
                    ? 'bg-[#A855F7] text-[#090510]'
                    : 'text-[#C8BBE4] hover:text-[#F4EEFF]'
                }`}
              >
                Resultado
              </button>
            </div>
          )}
        </header>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-[#A599BE]">
          <span className="font-mono tabular-nums">
            {isAuthenticated
              ? enquete.totalParticipantes > 0
                ? `${enquete.totalVotos} de ${enquete.totalParticipantes} votos`
                : formatVoteLabel(enquete.totalVotos)
              : `${enquete.totalParticipantes} vagas na rodada`}
            <span aria-hidden="true" className="mx-2 text-[#6B5A8E]">
              ·
            </span>
            {enquete.jogos.length} jogos
          </span>
          <span className="flex items-center gap-3 font-mono tabular-nums">
            <span>
              {canVote
                ? `${selectedGameIds.length}/${maxChoices} selecionados`
                : `Até ${maxChoices} jogos por pessoa`}
            </span>
            {isAuthenticated && (
              <button
                type="button"
                onClick={onSignOut}
                className="font-sans text-xs text-[#C084FC] underline underline-offset-4 transition-colors hover:text-[#F4EEFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC] rounded"
              >
                Sair
              </button>
            )}
          </span>
        </div>

        {!introSeen && !meuVoto && !enquete.resultadosLiberados ? (
          <div className="my-6 flex flex-col items-center rounded-2xl border border-[#3B2A5F] bg-[#160F26] px-6 py-10 text-center sm:px-10 sm:py-12">
            <p className="headline-balance max-w-lg font-display text-xl font-semibold leading-snug text-[#F4EEFF] sm:text-2xl">
              Veja primeiro todas as opções antes de escolher a mais confortável para você
            </p>
            <p className="mt-3 max-w-md text-sm text-[#A599BE]">
              Para votar em um jogo, abra a opção e aperte play no trailer primeiro.
            </p>
            <button
              type="button"
              onClick={handleDismissIntro}
              className="mt-6 min-h-[44px] whitespace-nowrap rounded-xl bg-[#A855F7] px-7 py-2.5 text-sm font-semibold text-[#090510] transition-colors hover:bg-[#B96FFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15]"
            >
              Ver opções
            </button>
          </div>
        ) : effectiveTab === 'votar' ? (
          <div className="mt-3 flex flex-col">
            <p className="mb-3 rounded-xl border border-[#3B2A5F]/80 bg-[#171028] px-4 py-3 text-center text-sm font-medium text-[#E5DBFA]">
              Veja primeiro todas as opções antes de escolher a mais confortável para você
            </p>
            <div
              role="group"
              aria-labelledby="votacao-titulo"
              className="flex flex-col divide-y divide-[#251A3B] border-t border-b border-[#251A3B]"
            >
              {alphabeticalGames.map((game) => {
                const isSelected = selectedGameIds.includes(game.id);
                const isUserVote = meuVoto?.jogosIds.includes(game.id) ?? false;
                const isExpanded = expandedGameId === game.id;
                const isLimitReached = selectedGameIds.length >= maxChoices && !isSelected;
                const safeInfoUrl = isSafeHttpUrl(game.linkInfo) ? game.linkInfo : undefined;
                const safeYoutubeUrl = isSafeYoutubeEmbedUrl(game.youtubeUrl)
                  ? game.youtubeUrl
                  : undefined;
                const isUnlocked = !safeYoutubeUrl || unlockedGameIds.includes(game.id);
                const showTrailerHint = trailerHintGameId === game.id && !isUnlocked && canVote;

                return (
                  <div
                    key={game.id}
                    className={`transition-colors ${
                      isSelected || isUserVote || isExpanded
                        ? 'bg-[#19112A] -mx-2 px-2 rounded-xl sm:-mx-3 sm:px-3'
                        : ''
                    }`}
                  >
                    <div className="flex min-h-[52px] items-center gap-2">
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={isSelected || isUserVote}
                        aria-label={
                          !isUnlocked && canVote
                            ? `Abra e aperte play no trailer de ${game.titulo} para liberar o voto`
                            : `Selecionar ${game.titulo}`
                        }
                        title={
                          !isUnlocked && canVote
                            ? 'Abra e aperte play no trailer para liberar'
                            : undefined
                        }
                        disabled={!canVote || submitting}
                        onClick={() => toggleGameSelection(game.id)}
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC] ${
                          canVote ? 'cursor-pointer' : 'cursor-default'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`flex h-5 w-5 items-center justify-center rounded-md border transition-colors ${
                            isUserVote
                              ? 'border-[#2DD4BF] bg-[#2DD4BF] text-[#090510]'
                              : isSelected
                              ? 'border-[#C084FC] bg-[#A855F7] text-[#090510]'
                              : !isUnlocked && canVote
                              ? 'border-[#3B2A5F] bg-[#0B0714] text-[#8F7EB3] hover:border-[#A855F7] hover:text-[#C084FC]'
                              : isLimitReached && canVote
                              ? 'border-[#332450] bg-[#0B0714] opacity-45'
                              : 'border-[#503D78] bg-[#0B0714] hover:border-[#A855F7]'
                          }`}
                        >
                          {isSelected || isUserVote ? (
                            <Check className="h-3.5 w-3.5 stroke-[3]" />
                          ) : !isUnlocked && canVote ? (
                            <Play className="ml-0.5 h-2.5 w-2.5 fill-current" />
                          ) : null}
                        </span>
                      </button>

                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        onClick={() => {
                          playButtonClickSound();
                          setExpandedGameId((current) =>
                            current === game.id ? null : game.id
                          );
                        }}
                        className="flex min-h-[48px] min-w-0 flex-1 items-center justify-between gap-3 rounded-lg py-2 pr-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC]"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="truncate font-display text-base font-semibold tracking-wide text-[#F4EEFF] sm:text-lg">
                            {game.titulo}
                          </span>
                          {isUserVote && (
                            <span className="shrink-0 text-xs font-medium text-[#2DD4BF]">
                              Seu voto
                            </span>
                          )}
                          {enquete.resultadosLiberados &&
                            !isUserVote &&
                            game.emLideranca &&
                            enquete.totalVotos > 0 && (
                              <Crown
                                className="h-3.5 w-3.5 shrink-0 text-[#FACC15]"
                                aria-label="Em primeiro lugar"
                              />
                            )}
                        </span>

                        <span className="flex shrink-0 items-center gap-2">
                          {enquete.resultadosLiberados && enquete.totalVotos > 0 && (
                            <span className="font-mono text-xs tabular-nums text-[#C084FC]">
                              {game.votos}
                            </span>
                          )}
                          <ChevronDown
                            aria-hidden="true"
                            className={`h-4 w-4 text-[#A599BE] transition-transform duration-200 ${
                              isExpanded ? 'rotate-180 text-[#F4EEFF]' : ''
                            }`}
                          />
                        </span>
                      </button>
                    </div>

                    {isExpanded && (
                      <div className="pb-5 pt-1">
                        {safeYoutubeUrl && (
                          <div className="mb-4">
                            <CleanYoutubePlayer
                              embedUrl={safeYoutubeUrl}
                              title={game.titulo}
                              onPlayTriggered={() => markTrailerPlayed(game.id)}
                            />
                            {showTrailerHint && (
                              <p
                                role="status"
                                className="mt-2 px-1 text-xs font-medium text-[#FACC15]"
                              >
                                Aperte play no trailer acima para liberar o voto neste jogo.
                              </p>
                            )}
                          </div>
                        )}

                        <div className="px-2 sm:px-3">
                          <p className="text-xs text-[#A599BE]">
                            {game.genero}
                            <span aria-hidden="true" className="mx-1.5 text-[#6B5A8E]">
                              ·
                            </span>
                            {game.ano}
                            <span aria-hidden="true" className="mx-1.5 text-[#6B5A8E]">
                              ·
                            </span>
                            {game.duracao}
                            <span aria-hidden="true" className="mx-1.5 text-[#6B5A8E]">
                              ·
                            </span>
                            {game.plataformas}
                          </p>

                          <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-[#E5DBFA]">
                            {game.sinopse}
                          </p>

                          <div className="mt-4 flex flex-wrap items-center gap-3">
                            {canVote && (
                              <button
                                type="button"
                                disabled={!isUnlocked}
                                onClick={() => toggleGameSelection(game.id)}
                                className={`inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC] ${
                                  !isUnlocked
                                    ? 'cursor-not-allowed border border-[#3B2A5F] bg-[#140D22] text-[#A599BE] opacity-80'
                                    : isSelected
                                    ? 'bg-[#2DD4BF] text-[#090510]'
                                    : isLimitReached
                                    ? 'border border-[#3B2A5F] bg-[#140D22] text-[#A599BE]'
                                    : 'bg-[#A855F7] text-[#090510] hover:bg-[#B96FFF]'
                                }`}
                              >
                                {!isUnlocked && (
                                  <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                                )}
                                {!isUnlocked
                                  ? 'Aperte play no trailer para liberar'
                                  : isSelected
                                  ? 'Selecionado (desmarcar)'
                                  : isLimitReached
                                  ? `Limite de ${maxChoices} jogos`
                                  : 'Escolher este jogo'}
                              </button>
                            )}

                            {safeInfoUrl && (
                              <a
                                href={safeInfoUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex min-h-[38px] items-center gap-1.5 rounded text-xs font-medium text-[#C084FC] underline decoration-[#A855F7]/40 underline-offset-4 transition-colors hover:text-[#FACC15] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC]"
                              >
                                Página oficial
                                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                              </a>
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {meuVoto ? (
              <div className="animate-vote-card mt-6 flex flex-col gap-3 rounded-xl border border-[#1E4F49] bg-[#0D1A1C] p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#2DD4BF]/20 text-[#2DD4BF]">
                    <Check className="h-4 w-4 stroke-[2.5]" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-[#F4EEFF]">
                      Voto computado e concluído
                    </p>
                    <p className="mt-0.5 text-sm text-[#BDEAE2]">
                      {meuVoto.pessoa}, você escolheu{' '}
                      <span className="font-semibold text-[#F4EEFF]">
                        {formatGameList(meuVoto.jogosTitulos)}
                      </span>
                      .
                    </p>
                    {!enquete.resultadosLiberados && remainingVotes > 0 && (
                      <p className="mt-1 text-xs text-[#9CD6CC]">
                        O resultado será liberado quando todas as {enquete.totalParticipantes}{' '}
                        pessoas votarem (
                        {remainingVotes === 1
                          ? 'falta 1 voto'
                          : `faltam ${remainingVotes} votos`}
                        ).
                      </p>
                    )}
                  </div>
                </div>
                {enquete.resultadosLiberados && (
                  <button
                    type="button"
                    onClick={() => {
                      playConfirmSound();
                      onTabChange('resultado');
                    }}
                    className="min-h-[40px] whitespace-nowrap shrink-0 rounded-lg border border-[#2DD4BF]/60 px-4 py-2 text-sm font-medium text-[#2DD4BF] transition-colors hover:bg-[#2DD4BF]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2DD4BF]"
                  >
                    Ver resultado
                  </button>
                )}
              </div>
            ) : !canVote ? (
              <div className="mt-6 flex flex-col gap-3 rounded-xl border border-[#2C1E48] bg-[#181126] p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3 text-sm text-[#D8CCF2]">
                  <Lock className="h-4 w-4 shrink-0 text-[#C084FC]" aria-hidden="true" />
                  <span>
                    {enquete.resultadosLiberados
                      ? 'Todos os votos desta rodada foram registrados.'
                      : 'Esta rodada não aceita mais novos votos.'}
                  </span>
                </div>
                {enquete.resultadosLiberados && (
                  <button
                    type="button"
                    onClick={() => {
                      playConfirmSound();
                      onTabChange('resultado');
                    }}
                    className="min-h-[40px] whitespace-nowrap shrink-0 rounded-lg bg-[#A855F7] px-4 py-2 text-sm font-semibold text-[#090510] transition-colors hover:bg-[#B96FFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC]"
                  >
                    Ver placar final
                  </button>
                )}
              </div>
            ) : !isAuthenticated ? (
              <div className="mt-6 flex flex-col gap-3 rounded-xl border border-[#2C1E48] bg-[#181126] p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-semibold text-[#F4EEFF]">
                    Entre com sua conta Google para votar
                  </p>
                  <p className="mt-0.5 text-xs text-[#A599BE]">
                    Isso garante 1 voto por pessoa e libera o placar quando todos os{' '}
                    {enquete.totalParticipantes} votarem.
                  </p>
                  {authError && (
                    <p role="alert" className="mt-2 text-xs font-medium text-[#F87171]">
                      {authError}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  disabled={!authReady || signingIn}
                  onClick={onSignIn}
                  className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[#A855F7] px-5 py-2 text-sm font-semibold text-[#090510] transition-colors hover:bg-[#B96FFF] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15]"
                >
                  <LogIn className="h-4 w-4" aria-hidden="true" />
                  {signingIn ? 'Entrando...' : 'Entrar com Google'}
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-4" noValidate>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <div className="flex-1">
                    <label
                      htmlFor="nome-votante"
                      className="block text-sm font-medium text-[#E5DBFA]"
                    >
                      Seu nome
                    </label>
                    <input
                      ref={nameInputRef}
                      id="nome-votante"
                      type="text"
                      autoComplete="name"
                      maxLength={40}
                      value={voterName}
                      onChange={(event) => {
                        setVoterName(event.target.value);
                        if (errorMsg) {
                          setErrorMsg('');
                        }
                      }}
                      placeholder="Ex.: Lucas, Bia, Rafa..."
                      className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[#3B2A5F] bg-[#0B0714] px-3.5 py-2.5 text-sm text-[#F4EEFF] placeholder:text-[#7E6FA0] transition-colors focus:border-[#A855F7] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC]/50"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[#A855F7] px-5 py-2.5 text-sm font-semibold text-[#090510] transition-colors hover:bg-[#B96FFF] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15] focus-visible:ring-offset-2 focus-visible:ring-offset-[#120C1E]"
                  >
                    <Vote className="h-4 w-4" aria-hidden="true" />
                    {submitting ? 'Computando...' : 'Confirmar voto'}
                  </button>
                </div>

                <div className="flex min-h-[20px] flex-wrap items-center justify-between gap-2 text-xs">
                  {errorMsg ? (
                    <p role="alert" className="font-medium text-[#F87171]">
                      {errorMsg}
                    </p>
                  ) : selectedGames.length > 0 ? (
                    <p className="text-[#C8BBE4]">
                      Escolha ({selectedGames.length}/{maxChoices}):{' '}
                      <span className="font-semibold text-[#F4EEFF]">
                        {formatGameList(selectedGames.map((game) => game.titulo))}
                      </span>
                    </p>
                  ) : (
                    <p className="text-[#A599BE]">
                      Marque até {maxChoices} {maxChoices === 1 ? 'jogo' : 'jogos'}, escreva seu
                      nome e confirme.
                    </p>
                  )}
                </div>
              </form>
            )}
          </div>
        ) : (
          <div className="mt-5 flex flex-col">
            {enquete.totalVotos === 0 ? (
              <div className="rounded-xl border border-[#251A3B] bg-[#0D0817] px-5 py-10 text-center">
                <p className="font-display text-lg text-[#F4EEFF]">
                  Nenhum voto registrado ainda
                </p>
                <p className="mt-1.5 text-sm text-[#A599BE]">
                  O placar aparece aqui assim que as pessoas começarem a escolher.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    playButtonClickSound();
                    onTabChange('votar');
                  }}
                  className="mt-5 inline-flex min-h-[40px] items-center justify-center whitespace-nowrap rounded-xl bg-[#A855F7] px-5 py-2 text-sm font-semibold text-[#090510] transition-colors hover:bg-[#B96FFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC]"
                >
                  Ir para a votação
                </button>
              </div>
            ) : (
              <ol className="flex flex-col divide-y divide-[#251A3B] border-t border-b border-[#251A3B]">
                {rankedGames.map((game, index) => {
                  const ratio = enquete.totalVotos > 0 ? game.votos / enquete.totalVotos : 0;
                  const isLeader = game.emLideranca && game.votos > 0;
                  const isUserVote = meuVoto?.jogosIds.includes(game.id) ?? false;

                  return (
                    <li key={game.id} className="py-4">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-1">
                          <span className="font-mono text-xs tabular-nums text-[#8F7EB3]">
                            {index + 1}º
                          </span>
                          <span className="font-display text-lg font-semibold text-[#F4EEFF]">
                            {game.titulo}
                          </span>
                          {isLeader && (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#FACC15]">
                              <Crown className="h-3.5 w-3.5" aria-hidden="true" />
                              Liderando
                            </span>
                          )}
                          {isUserVote && (
                            <span className="text-xs font-medium text-[#2DD4BF]">
                              Seu voto
                            </span>
                          )}
                        </div>

                        <div className="shrink-0 font-mono text-xs tabular-nums text-[#E5DBFA]">
                          <span>{formatVoteLabel(game.votos)}</span>
                          <span aria-hidden="true" className="mx-1.5 text-[#6B5A8E]">
                            ·
                          </span>
                          <span className={isLeader ? 'text-[#FACC15]' : 'text-[#C084FC]'}>
                            {game.percentual}%
                          </span>
                        </div>
                      </div>

                      <div
                        aria-hidden="true"
                        className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-[#221738]"
                      >
                        <div
                          className={`h-full w-full origin-left rounded-full transition-transform duration-300 ease-out ${
                            isLeader ? 'bg-[#FACC15]' : 'bg-[#A855F7]'
                          }`}
                          style={{ transform: `scaleX(${ratio})` }}
                        />
                      </div>

                      {enquete.regras.mostrarNomesNosResultados && game.votantes.length > 0 && (
                        <p className="mt-2 text-xs text-[#A599BE]">
                          Votos de:{' '}
                          <span className="text-[#D8CCF2]">{game.votantes.join(' · ')}</span>
                        </p>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        )}
      </section>

      {showCelebration && lastVoteSummary && (
        <div
          role="status"
          aria-live="polite"
          onClick={() => setShowCelebration(false)}
          className="animate-vote-overlay fixed inset-0 z-50 flex items-center justify-center bg-[#06030C]/80 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(event) => event.stopPropagation()}
            className="animate-vote-card relative flex w-full max-w-sm flex-col items-center rounded-2xl border border-[#3B2A5F] bg-[#140D22] px-6 py-8 text-center"
          >
            <div className="relative flex h-20 w-20 items-center justify-center">
              <span
                aria-hidden="true"
                className="animate-vote-ring absolute inset-0 rounded-full border-2 border-[#2DD4BF]"
              />
              {SPARKS.map((spark, index) => (
                <span
                  key={index}
                  aria-hidden="true"
                  style={
                    {
                      '--spark-x': spark.x,
                      '--spark-y': spark.y,
                      backgroundColor: spark.color,
                    } as CSSProperties
                  }
                  className="animate-vote-spark absolute h-2 w-2 rounded-xs"
                />
              ))}
              <div className="animate-vote-check relative flex h-16 w-16 items-center justify-center rounded-2xl bg-[#2DD4BF] text-[#090510]">
                <Check className="h-9 w-9 stroke-[3]" aria-hidden="true" />
              </div>
            </div>

            <h3 className="mt-6 font-display text-2xl font-bold text-[#F4EEFF]">
              Voto computado!
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-[#D8CCF2]">
              Valeu, <span className="font-semibold text-[#F4EEFF]">{lastVoteSummary.pessoa}</span>.
              Sua escolha foi registrada:{' '}
              <span className="font-semibold text-[#FACC15]">{lastVoteSummary.jogos}</span>.
            </p>

            <button
              type="button"
              onClick={() => {
                playConfirmSound();
                setShowCelebration(false);
              }}
              className="mt-6 min-h-[40px] whitespace-nowrap rounded-xl bg-[#A855F7] px-6 py-2 text-sm font-semibold text-[#090510] transition-colors hover:bg-[#B96FFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15]"
            >
              Concluir
            </button>
          </div>
        </div>
      )}
    </>
  );
}
