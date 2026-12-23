import { useMemo, type CSSProperties } from 'react';

export type TransitionPhase = 'idle' | 'covering' | 'revealing';

interface RetroTransitionProps {
  phase: TransitionPhase;
}

export function RetroTransition({ phase }: RetroTransitionProps) {
  const wipeCells = useMemo(() => {
    const cols = 8;
    const rows = 10;
    const cells: Array<{ key: string; delay: number; accent: boolean }> = [];
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const diag = r + c;
        const accent = (r * 3 + c * 5) % 11 === 0;
        cells.push({
          key: `${r}-${c}`,
          delay: diag * 28,
          accent,
        });
      }
    }
    return cells;
  }, []);

  if (phase === 'idle') {
    return null;
  }

  const isCovering = phase === 'covering';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[80] grid grid-cols-8 grid-rows-10 overflow-hidden"
    >
      {wipeCells.map((cell) => (
        <div
          key={cell.key}
          style={
            {
              animationDelay: `${cell.delay}ms`,
              backgroundColor: cell.accent ? '#2B1B4B' : '#120C1E',
            } as CSSProperties
          }
          className={`h-full w-full border border-[#A855F7]/20 ${
            isCovering ? 'animate-wipe-in' : 'animate-wipe-out'
          }`}
        />
      ))}
    </div>
  );
}
