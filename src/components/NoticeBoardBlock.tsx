import { useEffect, useState } from 'react';
import { ArrowUpRight, BookOpen, Pin, X } from 'lucide-react';
import type { NoticePost } from '../types';
import { playBackSound, playButtonClickSound } from '../utils/retroAudio';
import { isSafeHttpUrl } from '../utils/voterToken';

interface NoticeBoardBlockProps {
  posts: NoticePost[];
}

export function NoticeBoardBlock({ posts }: NoticeBoardBlockProps) {
  const [activePost, setActivePost] = useState<NoticePost | null>(null);

  useEffect(() => {
    if (!activePost) {
      return;
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        playBackSound();
        setActivePost(null);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activePost]);

  return (
    <>
      <section
        id="mural"
        aria-labelledby="mural-titulo"
        className="flex flex-col rounded-2xl border border-[#2C1E48] bg-[#120C1E] p-6 sm:p-7"
      >
        <header className="border-b border-[#2C1E48] pb-4">
          <h2
            id="mural-titulo"
            className="headline-balance font-display text-2xl font-semibold tracking-tight text-[#F4EEFF] sm:text-3xl"
          >
            Mural
          </h2>
        </header>

        {posts.length === 0 ? (
          <div className="py-10 text-center">
            <p className="text-sm text-[#A599BE]">
              Nenhuma postagem publicada ainda.
            </p>
          </div>
        ) : (
          <div className="flex flex-col divide-y divide-[#251A3B]">
            {posts.map((post) => {
              const safeLinks = post.links.filter((link) => isSafeHttpUrl(link.url));
              const hasMeta = Boolean(post.fixado || post.data || post.autor);
              const hasFullText = post.conteudo.length > 0;

              return (
                <article key={post.id} className="py-5 first:pt-5 last:pb-1">
                  {hasMeta && (
                    <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#A599BE]">
                      {post.fixado && (
                        <span className="inline-flex items-center gap-1 font-medium text-[#FACC15]">
                          <Pin className="h-3.5 w-3.5" aria-hidden="true" />
                          Fixado
                        </span>
                      )}
                      {post.fixado && (post.data || post.autor) && (
                        <span aria-hidden="true" className="text-[#6B5A8E]">
                          ·
                        </span>
                      )}
                      {post.data && <span className="font-mono tabular-nums">{post.data}</span>}
                      {post.data && post.autor && (
                        <span aria-hidden="true" className="text-[#6B5A8E]">
                          ·
                        </span>
                      )}
                      {post.autor && <span>{post.autor}</span>}
                    </div>
                  )}

                  {post.titulo && (
                    <h3 className="mb-2 font-display text-lg font-semibold leading-snug text-[#F4EEFF]">
                      {hasFullText ? (
                        <button
                          type="button"
                          onClick={() => {
                            playButtonClickSound();
                            setActivePost(post);
                          }}
                          className="rounded text-left transition-colors hover:text-[#C084FC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC]"
                        >
                          {post.titulo}
                        </button>
                      ) : (
                        post.titulo
                      )}
                    </h3>
                  )}

                  {post.resumo && (
                    <p className="text-sm leading-relaxed text-[#CFC2EA]">
                      {post.resumo}
                    </p>
                  )}

                  {safeLinks.length > 0 && (
                    <ul className="mt-3 flex flex-col gap-1.5">
                      {safeLinks.map((link) => (
                        <li key={`${post.id}-${link.url}`}>
                          <a
                            href={link.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex max-w-full items-center gap-1.5 rounded text-sm font-medium text-[#C084FC] underline decoration-[#A855F7]/40 underline-offset-4 transition-colors hover:text-[#E2C2FF] hover:decoration-[#C084FC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC]"
                          >
                            <span className="truncate">{link.rotulo}</span>
                            <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}

                  {hasFullText && (
                    <div className="mt-3">
                      <button
                        type="button"
                        onClick={() => {
                          playButtonClickSound();
                          setActivePost(post);
                        }}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded text-xs font-medium text-[#E5DBFA] transition-colors hover:text-[#FACC15] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC]"
                      >
                        <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                        Ler texto completo
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {activePost && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-aviso-titulo"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#06030C]/85 p-4 backdrop-blur-xs"
          onClick={() => {
            playBackSound();
            setActivePost(null);
          }}
        >
          <div
            className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[#3B2A5F] bg-[#140D22] p-6 sm:p-8"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-[#2C1E48] pb-4">
              <div>
                <p className="flex flex-wrap items-center gap-x-2 text-xs text-[#A599BE]">
                  <span className="font-mono tabular-nums">{activePost.data}</span>
                  <span aria-hidden="true" className="text-[#6B5A8E]">
                    ·
                  </span>
                  <span>{activePost.autor}</span>
                </p>
                <h3
                  id="modal-aviso-titulo"
                  className="headline-balance mt-2 font-display text-2xl font-semibold leading-snug text-[#F4EEFF]"
                >
                  {activePost.titulo}
                </h3>
              </div>

              <button
                type="button"
                onClick={() => {
                  playBackSound();
                  setActivePost(null);
                }}
                aria-label="Fechar leitura"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#2C1E48] text-[#C8BBE4] transition-colors hover:border-[#A855F7] hover:text-[#F4EEFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-6 max-w-[65ch] space-y-4 text-[15px] leading-relaxed text-[#E5DBFA]">
              {activePost.conteudo.map((paragraph, index) => (
                <p key={`${activePost.id}-p-${index}`}>{paragraph}</p>
              ))}
            </div>

            {activePost.links.filter((link) => isSafeHttpUrl(link.url)).length > 0 && (
              <div className="mt-7 border-t border-[#2C1E48] pt-5">
                <p className="text-xs font-medium text-[#A599BE]">Links anexados</p>
                <ul className="mt-3 flex flex-col gap-2">
                  {activePost.links
                    .filter((link) => isSafeHttpUrl(link.url))
                    .map((link) => (
                      <li key={`modal-${activePost.id}-${link.url}`}>
                        <a
                          href={link.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-2 text-sm font-medium text-[#C084FC] underline decoration-[#A855F7]/40 underline-offset-4 transition-colors hover:text-[#FACC15] hover:decoration-[#FACC15] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC] rounded"
                        >
                          <span>{link.rotulo}</span>
                          <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                        </a>
                      </li>
                    ))}
                </ul>
              </div>
            )}

            <div className="mt-8 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  playBackSound();
                  setActivePost(null);
                }}
                className="min-h-[42px] whitespace-nowrap rounded-xl border border-[#3B2A5F] px-5 py-2 text-sm font-medium text-[#F4EEFF] transition-colors hover:border-[#A855F7] hover:bg-[#1E1433] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC]"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
