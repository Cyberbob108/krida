import React, { useEffect } from 'react';
import { motion } from 'framer-motion';
import confetti from 'canvas-confetti';
import { Crown, Medal } from 'lucide-react';
import type { LeaderboardEntry } from '@mitraa/shared';
import { Mascot } from './Mascot';

interface PodiumProps {
  podium: LeaderboardEntry[];
  top5: LeaderboardEntry[];
}

export const Podium: React.FC<PodiumProps> = ({ podium, top5 }) => {
  useEffect(() => {
    try {
      confetti({
        particleCount: 110,
        spread: 85,
        origin: { y: 0.6 },
        colors: ['#514AD7', '#6C63FF', '#737AFF', '#FBBF24', '#FFFFFF'],
      });
    } catch {
      // ignore in headless/jsdom
    }
  }, []);

  const first = podium[0];
  const second = podium[1];
  const third = podium[2];

  const rest = top5.slice(3, 5);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col items-center">
      <motion.div
        initial={{ scale: 0.85, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ duration: 0.45 }}
        className="mb-6 flex flex-col items-center text-center"
      >
        <Mascot mood="happy" size="lg" />
        <h2 className="mt-4 font-display text-4xl font-extrabold text-white md:text-5xl">
          MY MiTRAA Quiz Champions
        </h2>
        <p className="mt-1 text-lg text-[#C8BEFF]">Congratulations to our top performers!</p>
      </motion.div>

      <div className="mt-4 grid w-full max-w-4xl grid-cols-3 items-end gap-4 md:gap-6">
        {/* 2nd Place */}
        <motion.div
          initial={{ y: 80, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.35, type: 'spring', stiffness: 200 }}
          className="flex flex-col items-center"
        >
          {second ? (
            <>
              <div className="mb-3 text-center">
                <Medal className="mx-auto mb-1 h-8 w-8 text-slate-300" />
                <p className="font-display text-xl font-bold text-white md:text-2xl truncate max-w-[180px]">
                  {second.displayName}
                </p>
                <p className="font-mono text-lg font-bold text-[#C8BEFF]">
                  {second.totalScore.toLocaleString()} pts
                </p>
              </div>
              <div className="flex h-36 w-full items-center justify-center rounded-t-3xl border border-slate-300/40 bg-gradient-to-b from-slate-300/30 to-[#514AD7]/40 backdrop-blur-md">
                <span className="font-display text-5xl font-extrabold text-slate-100">2</span>
              </div>
            </>
          ) : (
            <div className="h-24 w-full" />
          )}
        </motion.div>

        {/* 1st Place */}
        <motion.div
          initial={{ y: 100, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.55, type: 'spring', stiffness: 200 }}
          className="flex flex-col items-center"
        >
          {first ? (
            <>
              <div className="mb-3 text-center">
                <Crown className="mx-auto mb-1 h-10 w-10 text-amber-400" />
                <p className="font-display text-2xl font-extrabold text-white md:text-3xl truncate max-w-[220px]">
                  {first.displayName}
                </p>
                <p className="font-mono text-xl font-bold text-amber-300">
                  {first.totalScore.toLocaleString()} pts
                </p>
              </div>
              <div className="flex h-52 w-full items-center justify-center rounded-t-3xl border border-amber-300/60 bg-gradient-to-b from-amber-400/40 via-[#6C63FF]/50 to-[#514AD7]/70 shadow-[0_0_45px_rgba(251,191,36,0.35)] backdrop-blur-md">
                <span className="font-display text-6xl font-extrabold text-amber-200">1</span>
              </div>
            </>
          ) : (
            <div className="h-32 w-full" />
          )}
        </motion.div>

        {/* 3rd Place */}
        <motion.div
          initial={{ y: 70, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.2, type: 'spring', stiffness: 200 }}
          className="flex flex-col items-center"
        >
          {third ? (
            <>
              <div className="mb-3 text-center">
                <Medal className="mx-auto mb-1 h-8 w-8 text-amber-500" />
                <p className="font-display text-xl font-bold text-white md:text-2xl truncate max-w-[180px]">
                  {third.displayName}
                </p>
                <p className="font-mono text-lg font-bold text-[#C8BEFF]">
                  {third.totalScore.toLocaleString()} pts
                </p>
              </div>
              <div className="flex h-28 w-full items-center justify-center rounded-t-3xl border border-amber-500/40 bg-gradient-to-b from-amber-600/30 to-[#514AD7]/40 backdrop-blur-md">
                <span className="font-display text-5xl font-extrabold text-amber-200">3</span>
              </div>
            </>
          ) : (
            <div className="h-20 w-full" />
          )}
        </motion.div>
      </div>

      {rest.length > 0 && (
        <div className="mt-8 grid w-full max-w-2xl grid-cols-1 gap-3 sm:grid-cols-2">
          {rest.map((r) => (
            <div
              key={r.participantId}
              className="flex items-center justify-between rounded-2xl border border-white/15 bg-white/10 px-5 py-3 text-white"
            >
              <span className="font-semibold">
                #{r.rank} {r.displayName}
              </span>
              <span className="font-mono font-bold text-[#D8DBFF]">
                {r.totalScore.toLocaleString()} pts
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
