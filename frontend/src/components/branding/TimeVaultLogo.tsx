import React from 'react';

interface TimeVaultLogoProps {
  variant?: 'wordmark' | 'icon' | 'monochrome' | 'loading';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export const TimeVaultLogo: React.FC<TimeVaultLogoProps> = ({
  variant = 'wordmark',
  size = 'md',
  className = '',
}) => {
  const iconDim = size === 'sm' ? 22 : size === 'lg' ? 40 : 28;
  const strokePrimary = variant === 'monochrome' ? '#F0EDE5' : '#F0EDE5';
  const strokeAccent = variant === 'monochrome' ? '#F0EDE5' : '#F56835';
  const strokeVault = variant === 'monochrome' ? '#92948F' : '#888B90';

  const mark = (
    <svg
      width={iconDim}
      height={iconDim}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={variant === 'loading' ? 'animate-spin' : undefined}
      style={variant === 'loading' ? { animationDuration: '2.4s' } : undefined}
    >
      {/* Outer measurement ring */}
      <circle cx="32" cy="32" r="28" stroke="#292C2E" strokeWidth="1.5" />
      {/* Cardinal instrument ticks */}
      <line x1="32" y1="2" x2="32" y2="9" stroke={strokePrimary} strokeWidth="1.5" />
      <line x1="62" y1="32" x2="55" y2="32" stroke={strokePrimary} strokeWidth="1.5" />
      <line x1="32" y1="62" x2="32" y2="55" stroke={strokePrimary} strokeWidth="1.5" />
      <line x1="2" y1="32" x2="9" y2="32" stroke={strokePrimary} strokeWidth="1.5" />

      {/* Interrupted execution arc */}
      <path
        d="M 32 11 A 21 21 0 1 1 13.8 42.5"
        stroke={strokePrimary}
        strokeWidth="2.4"
        strokeLinecap="butt"
      />
      {/* Fracture / anomaly segment */}
      <path
        d="M 15.6 38.2 A 17.5 17.5 0 0 1 22.5 17.2"
        stroke={strokeAccent}
        strokeWidth="2.4"
        strokeLinecap="butt"
      />

      {/* Vault containment frame */}
      <rect x="25.5" y="25.5" width="13" height="13" stroke={strokeVault} strokeWidth="1.5" />
      {/* Central recording point */}
      <circle cx="32" cy="32" r="2.6" fill={strokeAccent} />
    </svg>
  );

  if (variant === 'icon' || variant === 'loading') {
    return <span className={`inline-flex items-center justify-center ${className}`}>{mark}</span>;
  }

  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      {mark}
      <span className="flex items-baseline gap-1.5">
        <span
          className={`font-display font-semibold tracking-[0.16em] text-ivory ${
            size === 'sm' ? 'text-xs' : size === 'lg' ? 'text-xl' : 'text-sm'
          }`}
        >
          TIMEVAULT
        </span>
        <span
          className={`font-mono font-medium tracking-[0.18em] px-1 py-0.5 border border-hairline ${
            variant === 'monochrome' ? 'text-stone' : 'text-burnt'
          } ${size === 'sm' ? 'text-[9px]' : size === 'lg' ? 'text-xs' : 'text-[10px]'}`}
        >
          RT
        </span>
      </span>
    </span>
  );
};
