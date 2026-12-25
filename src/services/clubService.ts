import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import rawContent from '../../data/conteudo.json';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { ClubPayload, GameTally, NoticePost, UserVoteInfo } from '../types';

interface RawGame {
  id: string;
  titulo: string;
  genero: string;
  plataformas: string;
  duracao: string;
  ano: number;
  sinopse: string;
  linkInfo?: string;
  youtubeUrl?: string;
}

interface RawPost {
  id: string;
  tipo: string;
  fixado?: boolean;
  titulo: string;
  data: string;
  autor: string;
  resumo: string;
  conteudo: string[];
  links?: Array<{ rotulo: string; url: string }>;
}

interface VoteDoc {
  roundId: string;
  ownerUid: string;
  pessoa: string;
  jogosIds: string[];
}

interface VoterDoc {
  roundId: string;
  ownerUid: string;
  pessoa: string;
}

const CLUB_OWNER_EMAIL = 'miqueias2300nik@gmail.com';

export function isClubOwnerUser(user: User | null): boolean {
  if (!user) {
    return false;
  }
  if (user.email?.toLowerCase() === CLUB_OWNER_EMAIL) {
    return true;
  }
  return user.providerData.some(
    (provider) => provider.email?.toLowerCase() === CLUB_OWNER_EMAIL
  );
}

function sanitizeHttpUrl(rawUrl?: string): string | undefined {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return undefined;
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return undefined;
  }
  if (trimmed.startsWith('/assets/')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function sanitizeYoutubeUrl(rawUrl?: string): string | undefined {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return undefined;
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return undefined;
  }

  let videoId = '';
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    videoId = trimmed;
  } else {
    try {
      const parsed = new URL(trimmed);
      const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
      if (host === 'youtu.be') {
        videoId = parsed.pathname.slice(1).split('/')[0] ?? '';
      } else if (
        host === 'youtube.com' ||
        host === 'm.youtube.com' ||
        host === 'youtube-nocookie.com'
      ) {
        if (parsed.pathname === '/watch') {
          videoId = parsed.searchParams.get('v') ?? '';
        } else {
          const match = parsed.pathname.match(
            /^\/(?:embed|shorts|live)\/([a-zA-Z0-9_-]{11})(?:\/|$)/
          );
          if (match) {
            videoId = match[1];
          }
        }
      }
    } catch {
      return undefined;
    }
  }

  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return undefined;
  }
  return `https://www.youtube-nocookie.com/embed/${videoId}?rel=0`;
}

const staticGames = (rawContent.enquete.jogos as RawGame[]).map((game) => ({
  id: game.id,
  titulo: game.titulo,
  genero: game.genero,
  plataformas: game.plataformas,
  duracao: game.duracao,
  ano: game.ano,
  sinopse: game.sinopse,
  linkInfo: sanitizeHttpUrl(game.linkInfo),
  youtubeUrl: sanitizeYoutubeUrl(game.youtubeUrl),
}));

const staticMural: NoticePost[] = [...(rawContent.mural as RawPost[])]
  .sort((a, b) => Number(Boolean(b.fixado)) - Number(Boolean(a.fixado)))
  .map((post) => ({
    id: post.id,
    tipo: post.tipo,
    fixado: Boolean(post.fixado),
    titulo: post.titulo,
    data: post.data,
    autor: post.autor,
    resumo: post.resumo,
    conteudo: Array.isArray(post.conteudo) ? post.conteudo : [],
    links: (Array.isArray(post.links) ? post.links : [])
      .map((link) => {
        const safeUrl = sanitizeHttpUrl(link.url);
        if (!safeUrl || typeof link.rotulo !== 'string' || !link.rotulo.trim()) {
          return null;
        }
        return { rotulo: link.rotulo.trim(), url: safeUrl };
      })
      .filter((item): item is { rotulo: string; url: string } => item !== null),
  }));

const gameTitleMap = new Map(staticGames.map((game) => [game.id, game.titulo]));

export function getRoundConfig() {
  const rawParticipants = rawContent.enquete.regras.totalParticipantes;
  const rawMaxChoices = rawContent.enquete.regras.maxJogosPorVoto;
  const totalParticipantes =
    typeof rawParticipants === 'number' && Number.isFinite(rawParticipants) && rawParticipants > 0
      ? Math.floor(rawParticipants)
      : 11;
  const maxJogosPorVoto =
    typeof rawMaxChoices === 'number' && Number.isFinite(rawMaxChoices) && rawMaxChoices >= 1
      ? Math.min(Math.floor(rawMaxChoices), staticGames.length)
      : 2;

  return {
    id: rawContent.enquete.id,
    totalParticipantes,
    maxJogosPorVoto,
    ativa: Boolean(rawContent.enquete.ativa),
    mostrarNomesNosResultados: Boolean(rawContent.enquete.regras.mostrarNomesNosResultados),
  };
}

export function getBasePayload(): ClubPayload {
  const config = getRoundConfig();
  return {
    clube: {
      nome: rawContent.clube.nome,
      lema: rawContent.clube.lema,
      descricao: rawContent.clube.descricao,
      logoUrl: sanitizeHttpUrl(rawContent.clube.logoUrl) ?? '/assets/aistudio/image_49ddcc81.png',
    },
    enquete: {
      id: config.id,
      titulo: rawContent.enquete.titulo,
      subtitulo: rawContent.enquete.subtitulo,
      encerramento: rawContent.enquete.encerramento,
      ativa: config.ativa,
      regras: {
        totalParticipantes: config.totalParticipantes,
        maxJogosPorVoto: config.maxJogosPorVoto,
        bloquearMesmoNavegador: true,
        mostrarNomesNosResultados: config.mostrarNomesNosResultados,
      },
      totalVotos: 0,
      totalParticipantes: config.totalParticipantes,
      resultadosLiberados: false,
      votantesNomes: [],
      jogos: staticGames.map((game) => ({
        ...game,
        votos: 0,
        percentual: 0,
        emLideranca: false,
        votantes: [],
      })),
    },
    mural: staticMural,
    meuVoto: null,
  };
}

function sortNames(names: string[]): string[] {
  return [...names].sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }));
}

async function loadRoundVoters(roundId: string): Promise<{ names: string[]; uids: Set<string> }> {
  const votersPath = `rounds/${roundId}/voters`;
  try {
    const votersQuery = query(
      collection(db, 'rounds', roundId, 'voters'),
      where('roundId', '==', roundId),
      limit(20)
    );
    const snapshot = await getDocs(votersQuery);
    const names: string[] = [];
    const uids = new Set<string>();
    snapshot.forEach((docSnap) => {
      const voterData = docSnap.data() as Partial<VoterDoc>;
      const name = typeof voterData.pessoa === 'string' ? voterData.pessoa.trim() : '';
      if (name) {
        names.push(name);
      }
      uids.add(docSnap.id);
    });
    return { names: sortNames(names), uids };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, votersPath);
  }
}

export async function loadRoundVoteCount(): Promise<number> {
  const config = getRoundConfig();
  const roundPath = `rounds/${config.id}`;
  try {
    const roundSnap = await getDoc(doc(db, 'rounds', config.id));
    if (roundSnap.exists()) {
      const rawCount = roundSnap.data().voteCount;
      if (typeof rawCount === 'number' && Number.isFinite(rawCount)) {
        return Math.max(0, Math.min(config.totalParticipantes, Math.floor(rawCount)));
      }
    }
    return 0;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, roundPath);
  }
}

export async function loadPublicRoundSummary(): Promise<{
  voteCount: number;
  voterNames: string[];
}> {
  const config = getRoundConfig();
  const [voteCount, votersResult] = await Promise.all([
    loadRoundVoteCount(),
    loadRoundVoters(config.id).catch(() => ({ names: [] as string[], uids: new Set<string>() })),
  ]);
  return {
    voteCount,
    voterNames: votersResult.names,
  };
}

export async function loadClubPayloadFromFirestore(user: User): Promise<ClubPayload> {
  const base = getBasePayload();
  const config = getRoundConfig();
  const roundPath = `rounds/${config.id}`;
  const ownVotePath = `rounds/${config.id}/votes/${user.uid}`;

  let voteCount = 0;
  try {
    const roundSnap = await getDoc(doc(db, 'rounds', config.id));
    if (roundSnap.exists()) {
      const rawCount = roundSnap.data().voteCount;
      voteCount = typeof rawCount === 'number' && Number.isFinite(rawCount) ? rawCount : 0;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, roundPath);
  }

  let meuVoto: UserVoteInfo | null = null;
  try {
    const ownVoteSnap = await getDoc(doc(db, 'rounds', config.id, 'votes', user.uid));
    if (ownVoteSnap.exists()) {
      const voteData = ownVoteSnap.data() as Partial<VoteDoc>;
      const ids = Array.isArray(voteData.jogosIds)
        ? voteData.jogosIds.filter((id): id is string => typeof id === 'string')
        : [];
      meuVoto = {
        pessoa: typeof voteData.pessoa === 'string' ? voteData.pessoa : user.displayName ?? 'Você',
        jogosIds: ids,
        jogosTitulos: ids.map((id) => gameTitleMap.get(id) ?? id),
        criadoEm: '',
      };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, ownVotePath);
  }

  const resultadosLiberados = voteCount >= config.totalParticipantes;
  let jogos: GameTally[] = base.enquete.jogos;

  if (resultadosLiberados) {
    const votesCollectionPath = `rounds/${config.id}/votes`;
    try {
      const votesQuery = query(
        collection(db, 'rounds', config.id, 'votes'),
        where('roundId', '==', config.id),
        limit(20)
      );
      const snapshot = await getDocs(votesQuery);
      const counts = new Map<string, number>();
      const votersByGame = new Map<string, string[]>();

      for (const game of staticGames) {
        counts.set(game.id, 0);
        votersByGame.set(game.id, []);
      }

      snapshot.forEach((docSnap) => {
        const voteData = docSnap.data() as Partial<VoteDoc>;
        const voterName = typeof voteData.pessoa === 'string' ? voteData.pessoa : 'Membro';
        const ids = Array.isArray(voteData.jogosIds)
          ? Array.from(
              new Set(voteData.jogosIds.filter((id): id is string => typeof id === 'string'))
            )
          : [];
        for (const gameId of ids) {
          if (counts.has(gameId)) {
            counts.set(gameId, (counts.get(gameId) ?? 0) + 1);
            votersByGame.get(gameId)?.push(voterName);
          }
        }
      });

      const effectiveTotal = Math.max(voteCount, snapshot.size);
      const maxVotes = Math.max(0, ...Array.from(counts.values()));

      jogos = staticGames.map((game) => {
        const votos = counts.get(game.id) ?? 0;
        const percentual = effectiveTotal > 0 ? Math.round((votos / effectiveTotal) * 100) : 0;
        return {
          ...game,
          votos,
          percentual,
          emLideranca: maxVotes > 0 && votos === maxVotes,
          votantes: config.mostrarNomesNosResultados ? (votersByGame.get(game.id) ?? []) : [],
        };
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, votesCollectionPath);
    }
  }

  let votantesNomes: string[] = [];
  let voterUids = new Set<string>();
  try {
    const votersResult = await loadRoundVoters(config.id);
    votantesNomes = votersResult.names;
    voterUids = votersResult.uids;
  } catch {
    votantesNomes = [];
  }

  // One-time sync for members who voted before the public voter-name list existed.
  if (meuVoto && !voterUids.has(user.uid)) {
    try {
      await setDoc(doc(db, 'rounds', config.id, 'voters', user.uid), {
        roundId: config.id,
        ownerUid: user.uid,
        pessoa: meuVoto.pessoa,
        createdAt: serverTimestamp(),
      });
      voterUids.add(user.uid);
      votantesNomes = sortNames([...votantesNomes, meuVoto.pessoa]);
    } catch {
      // ignore backfill error so voting/results remain unaffected
    }
  }

  // If the club owner opens the site while earlier votes are missing from `voters`,
  // mirror ONLY their display names into the public `voters` subcollection (never jogosIds).
  if (isClubOwnerUser(user) && voterUids.size < voteCount) {
    try {
      const synced = await syncMissingVotersAsOwner(user, false);
      if (synced.names.length > 0) {
        votantesNomes = synced.names;
      }
    } catch {
      // handled cleanly via manual sync button diagnostic
    }
  }

  return {
    ...base,
    enquete: {
      ...base.enquete,
      totalVotos: voteCount,
      resultadosLiberados,
      votantesNomes,
      jogos,
    },
    meuVoto,
  };
}

export async function syncMissingVotersAsOwner(
  user: User,
  forceRefresh = true
): Promise<{
  names: string[];
  syncedCount: number;
  failedCount: number;
  totalRead: number;
  lastError: string;
}> {
  if (!isClubOwnerUser(user)) {
    throw new Error('Apenas a conta administradora pode sincronizar nomes anteriores.');
  }
  const config = getRoundConfig();
  if (forceRefresh) {
    await user.getIdToken(true);
  }
  const existingVoters = await loadRoundVoters(config.id).catch(() => ({
    names: [] as string[],
    uids: new Set<string>(),
  }));
  const votesQuery = query(
    collection(db, 'rounds', config.id, 'votes'),
    where('roundId', '==', config.id),
    limit(20)
  );
  const votesSnap = await getDocs(votesQuery);
  const names = [...existingVoters.names];
  const knownUids = new Set(existingVoters.uids);
  let syncedCount = 0;
  let failedCount = 0;
  let lastError = '';

  for (const voteDoc of votesSnap.docs) {
    if (knownUids.has(voteDoc.id)) {
      continue;
    }
    const voteData = voteDoc.data() as Partial<VoteDoc>;
    const rawName = typeof voteData.pessoa === 'string' ? voteData.pessoa : '';
    const trimmed = rawName.trim();
    if (rawName.length >= 2 && rawName.length <= 40 && trimmed.length >= 1) {
      try {
        await setDoc(doc(db, 'rounds', config.id, 'voters', voteDoc.id), {
          roundId: config.id,
          ownerUid: voteDoc.id,
          pessoa: rawName,
          createdAt: serverTimestamp(),
        });
        knownUids.add(voteDoc.id);
        names.push(trimmed);
        syncedCount += 1;
      } catch (error) {
        failedCount += 1;
        lastError = error instanceof Error ? error.message : String(error);
      }
    }
  }

  return {
    names: sortNames(names),
    syncedCount,
    failedCount,
    totalRead: votesSnap.size,
    lastError,
  };
}

export class VoteValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VoteValidationError';
  }
}

export async function submitVoteToFirestore(
  user: User,
  nome: string,
  jogosIds: string[]
): Promise<ClubPayload> {
  const config = getRoundConfig();
  if (!config.ativa) {
    throw new VoteValidationError('A votação desta rodada já foi encerrada.');
  }

  const trimmedName = nome.trim().replace(/\s+/g, ' ');
  if (trimmedName.length < 2 || trimmedName.length > 40) {
    throw new VoteValidationError('Informe seu nome com entre 2 e 40 caracteres.');
  }

  const validIds = new Set(staticGames.map((game) => game.id));
  const uniqueIds = Array.from(
    new Set(jogosIds.map((id) => id.trim()).filter((id) => validIds.has(id)))
  );

  if (uniqueIds.length === 0) {
    throw new VoteValidationError('Selecione pelo menos 1 jogo antes de confirmar.');
  }
  if (uniqueIds.length > config.maxJogosPorVoto) {
    throw new VoteValidationError(
      `Você pode escolher no máximo ${config.maxJogosPorVoto} jogos.`
    );
  }

  const roundRef = doc(db, 'rounds', config.id);
  const voteRef = doc(db, 'rounds', config.id, 'votes', user.uid);
  const voterRef = doc(db, 'rounds', config.id, 'voters', user.uid);
  let committedCount = 1;

  try {
    await runTransaction(db, async (tx) => {
      const [roundSnap, voteSnap] = await Promise.all([tx.get(roundRef), tx.get(voteRef)]);

      if (voteSnap.exists()) {
        throw new VoteValidationError('Você já registrou seu voto nesta rodada.');
      }

      const rawCount = roundSnap.exists() ? Number(roundSnap.data().voteCount ?? 0) : 0;
      const currentCount = Number.isFinite(rawCount) ? Math.max(0, Math.floor(rawCount)) : 0;
      if (currentCount >= config.totalParticipantes) {
        throw new VoteValidationError(
          `Todos os ${config.totalParticipantes} votos desta rodada já foram registrados.`
        );
      }

      committedCount = roundSnap.exists() ? currentCount + 1 : 1;

      tx.set(voteRef, {
        roundId: config.id,
        ownerUid: user.uid,
        pessoa: trimmedName,
        jogosIds: uniqueIds,
        createdAt: serverTimestamp(),
      });

      tx.set(voterRef, {
        roundId: config.id,
        ownerUid: user.uid,
        pessoa: trimmedName,
        createdAt: serverTimestamp(),
      });

      if (!roundSnap.exists()) {
        tx.set(roundRef, {
          roundId: config.id,
          voteCount: 1,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.update(roundRef, {
          voteCount: currentCount + 1,
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    if (error instanceof VoteValidationError) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `rounds/${config.id}/votes/${user.uid}`);
  }

  try {
    return await loadClubPayloadFromFirestore(user);
  } catch {
    const base = getBasePayload();
    return {
      ...base,
      enquete: {
        ...base.enquete,
        totalVotos: committedCount,
        resultadosLiberados: committedCount >= config.totalParticipantes,
        votantesNomes: [trimmedName],
      },
      meuVoto: {
        pessoa: trimmedName,
        jogosIds: uniqueIds,
        jogosTitulos: uniqueIds.map((id) => gameTitleMap.get(id) ?? id),
        criadoEm: '',
      },
    };
  }
}
