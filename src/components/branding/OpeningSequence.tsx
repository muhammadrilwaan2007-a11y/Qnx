import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { TimeVaultLogo } from './TimeVaultLogo';
import { useSettingsStore } from '../../stores/settingsStore';

interface OpeningSequenceProps {
  onComplete: () => void;
}

export const OpeningSequence: React.FC<OpeningSequenceProps> = ({ onComplete }) => {
  const reducedMotion = useSettingsStore((s) => s.reducedMotion);
  const [micros, setMicros] = useState(0);
  const [phase, setPhase] = useState<'timestamps' | 'assemble' | 'expand'>('timestamps');

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reducedMotion || prefersReduced) {
      onComplete();
      return;
    }

    const start = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const elapsed = now - start;
      setMicros(Math.round(elapsed * 412.7));
      if (elapsed < 2350) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);

    const t1 = window.setTimeout(() => setPhase('assemble'), 550);
    const t2 = window.setTimeout(() => setPhase('expand'), 1750);
    const t3 = window.setTimeout(() => onComplete(), 2350);

    return () => {
      cancelAnimationFrame(rafId);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [onComplete, reducedMotion]);

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 1 }}
        animate={{ opacity: phase === 'expand' ? 0 : 1, scale: phase === 'expand' ? 1.04 : 1 }}
        transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
        className="fixed inset-0 z-[100] bg-[#060708] flex flex-col items-center justify-center overflow-hidden select-none"
        role="dialog"
        aria-label="TimeVault RT Initialization"
      >
        {/* Fine measurement markings */}
        <div className="absolute inset-0 tv-engineering-grid opacity-30" />

        {/* Central circular SVG path drawing */}
        <div className="relative flex flex-col items-center justify-center">
          <svg
            width="280"
            height="280"
            viewBox="0 0 280 280"
            className="absolute pointer-events-none"
            aria-hidden="true"
          >
            <motion.circle
              cx="140"
              cy="140"
              r="124"
              fill="none"
              stroke="#292C2E"
              strokeWidth="1"
              initial={{ scale: 0.75, opacity: 0.1 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.9, ease: 'easeOut' }}
            />
            <motion.circle
              cx="140"
              cy="140"
              r="98"
              fill="none"
              stroke="#F56835"
              strokeWidth="1"
              strokeDasharray="6 6"
              initial={{ scale: 0.65, opacity: 0, rotate: -45 }}
              animate={{ scale: 1, opacity: 0.7, rotate: 0 }}
              transition={{ duration: 1.1, delay: 0.2, ease: 'easeOut' }}
            />
            <motion.circle
              cx="140"
              cy="140"
              r="72"
              fill="none"
              stroke="#F0EDE5"
              strokeWidth="0.75"
              initial={{ scale: 0.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 0.4 }}
              transition={{ duration: 0.9, delay: 0.35, ease: 'easeOut' }}
            />
          </svg>

          <motion.div
            initial={{ opacity: 0, scale: 0.92 }}
            animate={{
              opacity: phase === 'timestamps' ? 0.3 : 1,
              scale: phase === 'timestamps' ? 0.94 : 1,
            }}
            transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 flex flex-col items-center gap-4"
          >
            <TimeVaultLogo variant="wordmark" size="lg" />
            <div className="font-mono text-xs tracking-[0.22em] text-stone uppercase">
              Every microsecond has a story.
            </div>
            <div className="font-mono text-[11px] text-burnt tabular-nums">
              T+{micros.toString().padStart(7, '0')} µs
            </div>
          </motion.div>
        </div>

        <button
          type="button"
          onClick={onComplete}
          className="absolute bottom-8 right-8 px-3 py-1.5 border border-hairline bg-slatebase/80 text-stone hover:text-ivory hover:border-stone font-mono text-[11px] uppercase tracking-wider transition-colors"
        >
          Skip Intro
        </button>
      </motion.div>
    </AnimatePresence>
  );
};
