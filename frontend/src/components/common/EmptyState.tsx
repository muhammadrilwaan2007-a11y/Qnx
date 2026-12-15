import React from 'react';
import type { LucideIcon } from 'lucide-react';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryLabel?: string;
  onSecondaryAction?: () => void;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon: Icon,
  title,
  description,
  actionLabel,
  onAction,
  secondaryLabel,
  onSecondaryAction,
}) => {
  return (
    <div className="border border-hairline bg-slatebase/80 p-8 flex flex-col items-center justify-center text-center max-w-md mx-auto my-8">
      <div className="w-10 h-10 border border-hairline bg-elevated flex items-center justify-center mb-4 text-stone">
        <Icon className="w-5 h-5" />
      </div>
      <h3 className="font-display text-base font-medium text-ivory mb-1.5">{title}</h3>
      <p className="text-xs text-stone leading-relaxed mb-5">{description}</p>
      {(actionLabel || secondaryLabel) && (
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          {actionLabel && onAction && (
            <button
              type="button"
              onClick={onAction}
              className="px-3.5 py-1.5 bg-burnt text-obsidian font-mono text-[11px] font-medium uppercase tracking-wider hover:bg-burnt/90 transition-colors"
            >
              {actionLabel}
            </button>
          )}
          {secondaryLabel && onSecondaryAction && (
            <button
              type="button"
              onClick={onSecondaryAction}
              className="px-3.5 py-1.5 bg-elevated border border-hairline text-ivory font-mono text-[11px] uppercase tracking-wider hover:border-stone transition-colors"
            >
              {secondaryLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
