import React from 'react';

interface PrecisionDialProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (val: number) => void;
}

export const PrecisionDial: React.FC<PrecisionDialProps> = ({
  id,
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  onChange,
}) => {
  const ratio = Math.max(0, Math.min(1, (value - min) / Math.max(1, max - min)));
  const angle = -135 + ratio * 270;

  return (
    <div className="border border-hairline bg-obsidian/70 p-3 flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <label htmlFor={id} className="tv-label text-stone">
          {label}
        </label>
        <div className="flex items-center gap-1 font-mono text-xs">
          <input
            id={id}
            type="number"
            min={min}
            max={max}
            step={step}
            value={value}
            onChange={(e) => {
              const num = Number(e.target.value);
              if (!Number.isNaN(num)) {
                onChange(Math.max(min, Math.min(max, num)));
              }
            }}
            className="w-16 bg-slatebase border border-hairline px-1.5 py-0.5 text-right text-ivory focus:outline-none focus:border-burnt"
          />
          {unit && <span className="text-[10px] text-muted">{unit}</span>}
        </div>
      </div>

      <div className="flex items-center gap-3">
        {/* Precision SVG Dial */}
        <svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true" className="shrink-0">
          <circle
            cx="22"
            cy="22"
            r="18"
            fill="#101214"
            stroke="#292C2E"
            strokeWidth="1.5"
          />
          <circle
            cx="22"
            cy="22"
            r="14"
            fill="none"
            stroke="#F56835"
            strokeWidth="1.5"
            strokeDasharray={`${(ratio * 66).toFixed(1)} 100`}
            transform="rotate(135 22 22)"
          />
          <g transform={`rotate(${angle} 22 22)`}>
            <line x1="22" y1="22" x2="22" y2="7" stroke="#F0EDE5" strokeWidth="1.6" />
          </g>
          <circle cx="22" cy="22" r="2.2" fill="#F56835" />
        </svg>

        <input
          type="range"
          aria-label={`${label} slider`}
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="w-full accent-[#F56835] cursor-pointer"
        />
      </div>
    </div>
  );
};
