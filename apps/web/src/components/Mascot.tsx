import React from 'react';
import { motion } from 'framer-motion';

export type MascotMood = 'idle' | 'curious' | 'happy' | 'launch' | 'wink' | 'badge';

const MASCOT_SOURCES: Record<MascotMood, string> = {
  idle: '/brand/bird_idle_stand-DVHwDW-W.webp',
  curious: '/brand/bird_curious_lean-WdiJA7aq.webp',
  happy: '/brand/bird_happy_flap-94vpBqkf.webp',
  launch: '/brand/bird_launch_thrust-BdKhsn36.webp',
  wink: '/brand/birdeyeclosed-Cl775S1t.webp',
  badge: '/brand/Mascot3-DAuNeZX9.webp',
};

interface MascotProps {
  mood?: MascotMood;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  caption?: string;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<MascotProps['size']>, string> = {
  xs: 'w-12 h-12',
  sm: 'w-20 h-20',
  md: 'w-28 h-28',
  lg: 'w-40 h-40',
  xl: 'w-52 h-52',
};

export const Mascot: React.FC<MascotProps> = ({
  mood = 'idle',
  size = 'md',
  caption,
  className = '',
}) => {
  const animateProps =
    mood === 'happy'
      ? { y: [0, -10, 0], rotate: [0, -3, 3, 0] }
      : mood === 'launch'
        ? { x: [-4, 6, -4], y: [0, -3, 0] }
        : mood === 'curious'
          ? { rotate: [0, -3, 2, 0], y: [0, -4, 0] }
          : { y: [0, -6, 0] };

  return (
    <div className={`inline-flex flex-col items-center gap-2 ${className}`}>
      <motion.div
        animate={animateProps}
        transition={{
          duration: mood === 'happy' ? 1.4 : 2.8,
          repeat: Infinity,
          ease: 'easeInOut',
        }}
        className={`${SIZE_CLASSES[size]} relative rounded-3xl bg-white/95 p-1.5 shadow-[0_12px_35px_rgba(81,74,215,0.28)] ring-2 ring-[#737AFF]/40 overflow-hidden flex items-center justify-center`}
      >
        <img
          src={MASCOT_SOURCES[mood]}
          alt={`MY MiTRAA mascot (${mood})`}
          className="h-full w-full object-contain select-none"
        />
      </motion.div>
      {caption && (
        <span className="rounded-full bg-[#EDEBFF] px-3 py-1 text-xs font-semibold text-[#514AD7] shadow-sm">
          {caption}
        </span>
      )}
    </div>
  );
};
