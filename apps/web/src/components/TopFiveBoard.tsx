import React from 'react';
import { motion } from 'framer-motion';
import { Trophy } from 'lucide-react';
import type { LeaderboardEntry } from '@mitraa/shared';

interface TopFiveBoardProps {
  entries: LeaderboardEntry[];
  title?: string;
}

const RANK_BADGES: Record<number, string> = {
  1: 'bg-gradient-to-r from-amber-300 to-yellow-500 text-[#1A1A2E]',
  2: 'bg-gradient-to-r from-slate-200 to-slate-400 text-[#1A1A2E]',
  3: 'bg-gradient-to-r from-amber-600 to-orange-400 text-white',
};

export const TopFiveBoard: React.FC<TopFiveBoardProps> = ({
  entries,
  title = 'Top 5 Leaderboard',
}) => {
  return (
    <div className="mx-auto w-full max-w-4xl">
      <div className="mb-6 flex items-center justify-center gap-3">
        <Trophy className="h-9 w-9 text-amber-400" />
        <h2 className="font-display text-4xl font-extrabold tracking-tight text-white md:text-5xl">
          {title}
        </h2>
      </div>

      {entries.length === 0 ? (
        <div className="rounded-3xl border border-white/15 bg-white/5 p-10 text-center text-xl text-[#D8DBFF]">
          No scores recorded yet.
        </div>
      ) : (
        <div className="space-y-4">
          {entries.slice(0, 5).map((entry, idx) => (
            <motion.div
              key={entry.participantId}
              initial={{ opacity: 0, x: -30 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: idx * 0.1, type: 'spring', stiffness: 260, damping: 22 }}
              className={`flex items-center justify-between rounded-2xl border px-6 py-4 backdrop-blur-md ${
                entry.rank === 1
                  ? 'border-amber-300/60 bg-gradient-to-r from-[#514AD7]/80 to-[#6C63FF]/60 shadow-[0_0_35px_rgba(251,191,36,0.28)]'
                  : 'border-white/15 bg-white/10'
              }`}
            >
              <div className="flex items-center gap-5 min-w-0">
                <div
                  className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl font-display text-2xl font-extrabold ${
                    RANK_BADGES[entry.rank] || 'bg-[#514AD7] text-white'
                  }`}
                >
                  #{entry.rank}
                </div>
                <div className="truncate">
                  <p className="truncate font-display text-2xl font-bold text-white md:text-3xl">
                    {entry.displayName}
                  </p>
                  <p className="text-sm text-[#C8BEFF]">
                    {entry.correctCount} correct &middot; {(entry.totalCorrectTimeMs / 1000).toFixed(1)}s
                  </p>
                </div>
              </div>
              <div className="text-right shrink-0 pl-4">
                <p className="font-mono text-3xl font-bold text-white md:text-4xl">
                  {entry.totalScore.toLocaleString()}
                </p>
                <p className="text-xs uppercase tracking-wider text-[#C8BEFF]">pts</p>
              </div>
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
};
