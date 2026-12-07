import React from 'react';

interface BrandLogoProps {
  variant?: 'light' | 'dark';
  size?: 'sm' | 'md' | 'lg';
  subtitle?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  variant = 'light',
  size = 'md',
  subtitle = 'LIVE QUIZ',
}) => {
  const heightClass = size === 'sm' ? 'h-7' : size === 'lg' ? 'h-12' : 'h-9';
  return (
    <div className="inline-flex items-center gap-3 select-none">
      <div
        className={`inline-flex items-center rounded-xl px-2.5 py-1.5 ${
          variant === 'dark' ? 'bg-white/95 shadow-glow' : 'bg-white border border-[#EAEAF2] shadow-sm'
        }`}
      >
        <img
          src="/brand/fulllogo-B17fopo8.svg"
          alt="MY MiTRAA Technology"
          className={`${heightClass} w-auto object-contain`}
        />
      </div>
      {subtitle && (
        <span
          className={`rounded-full px-2.5 py-0.5 text-xs font-bold tracking-wider uppercase ${
            variant === 'dark'
              ? 'bg-[#6C63FF]/25 text-[#D8DBFF] border border-[#737AFF]/40'
              : 'bg-[#EDEBFF] text-[#514AD7] border border-[#514AD7]/20'
          }`}
        >
          {subtitle}
        </span>
      )}
    </div>
  );
};
