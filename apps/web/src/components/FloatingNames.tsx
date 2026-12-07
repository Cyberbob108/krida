import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';

export interface LobbyParticipant {
  participantId: string;
  displayName: string;
}

interface FloatingNamesProps {
  participants: LobbyParticipant[];
}

const PILL_COLORS = [
  'bg-[#6C63FF]/30 border-[#9095FF]/50 text-white',
  'bg-[#514AD7]/40 border-[#737AFF]/50 text-[#EDEBFF]',
  'bg-indigo-500/30 border-indigo-300/40 text-white',
  'bg-violet-500/30 border-violet-300/40 text-white',
];

export const FloatingNames: React.FC<FloatingNamesProps> = ({ participants }) => {
  // Display up to 48 most recent participants cleanly on the projector wall
  const visible = participants.slice(-48);

  if (visible.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-center">
        <p className="text-xl font-medium text-[#C8BEFF]">
          Waiting for participants to scan the QR code or enter the PIN...
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-center gap-3 py-4">
      <AnimatePresence mode="popLayout">
        {visible.map((p, idx) => (
          <motion.div
            key={p.participantId}
            layout
            initial={{ opacity: 0, scale: 0.6, y: 18 }}
            animate={{
              opacity: 1,
              scale: 1,
              y: [0, idx % 2 === 0 ? -6 : 6, 0],
            }}
            exit={{ opacity: 0, scale: 0.7 }}
            transition={{
              opacity: { duration: 0.25 },
              scale: { type: 'spring', stiffness: 320, damping: 20 },
              y: { duration: 3 + (idx % 4) * 0.6, repeat: Infinity, ease: 'easeInOut' },
            }}
            className={`rounded-full border px-5 py-2.5 text-lg font-bold tracking-wide shadow-lg backdrop-blur-md ${
              PILL_COLORS[idx % PILL_COLORS.length]
            }`}
          >
            {p.displayName}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
};
