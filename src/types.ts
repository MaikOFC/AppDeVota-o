export interface ClubInfo {
  nome: string;
  lema: string;
  descricao: string;
  logoUrl: string;
}

export interface GameOption {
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

export interface PollRules {
  totalParticipantes: number;
  maxJogosPorVoto: number;
  bloquearMesmoNavegador: boolean;
  mostrarNomesNosResultados: boolean;
}

export interface PollConfig {
  id: string;
  titulo: string;
  subtitulo: string;
  encerramento: string;
  ativa: boolean;
  regras: PollRules;
  jogos: GameOption[];
}

export interface PostLink {
  rotulo: string;
  url: string;
}

export interface NoticePost {
  id: string;
  tipo: string;
  fixado?: boolean;
  titulo: string;
  data: string;
  autor: string;
  resumo: string;
  conteudo: string[];
  links: PostLink[];
}

export interface GameTally extends GameOption {
  votos: number;
  percentual: number;
  emLideranca: boolean;
  votantes: string[];
}

export interface UserVoteInfo {
  pessoa: string;
  jogosIds: string[];
  jogosTitulos: string[];
  criadoEm: string;
}

export interface ClubPayload {
  clube: ClubInfo;
  enquete: {
    id: string;
    titulo: string;
    subtitulo: string;
    encerramento: string;
    ativa: boolean;
    regras: PollRules;
    totalVotos: number;
    totalParticipantes: number;
    resultadosLiberados: boolean;
    votantesNomes: string[];
    jogos: GameTally[];
  };
  mural: NoticePost[];
  meuVoto: UserVoteInfo | null;
}
