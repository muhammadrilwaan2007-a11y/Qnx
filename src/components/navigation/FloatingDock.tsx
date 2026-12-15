import React from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Activity,
  Archive,
  FlaskConical,
  GitBranch,
  History,
  SplitSquareHorizontal,
} from 'lucide-react';

const DOCK_ITEMS = [
  { to: '/', label: 'Observatory', icon: Activity },
  { to: '/replay', label: 'Replay', icon: History },
  { to: '/causality', label: 'Causality', icon: GitBranch },
  { to: '/compare', label: 'Compare', icon: SplitSquareHorizontal },
  { to: '/laboratory', label: 'Laboratory', icon: FlaskConical },
  { to: '/vault', label: 'Vault', icon: Archive },
];

export const FloatingDock: React.FC = () => {
  const location = useLocation();

  return (
    <nav
      aria-label="Primary Observatory Navigation"
      className="no-print fixed bottom-3 left-1/2 -translate-x-1/2 z-40 max-w-[96vw]"
    >
      <div className="flex items-center gap-0.5 sm:gap-1 px-1.5 py-1.5 border border-hairline bg-elevated/95 backdrop-blur-md shadow-2xl">
        {DOCK_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive =
            item.to === '/'
              ? location.pathname === '/'
              : location.pathname.startsWith(item.to);

          return (
            <NavLink
              key={item.to}
              to={item.to}
              title={item.label}
              className="relative group px-2.5 sm:px-3.5 py-1.5 flex flex-col sm:flex-row items-center gap-1 sm:gap-2 text-[11px] font-mono uppercase tracking-wider transition-colors focus-visible:outline-burnt"
            >
              {isActive && (
                <motion.span
                  layoutId="tv-dock-active"
                  transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                  className="absolute inset-0 bg-burnt/15 border border-burnt/60"
                />
              )}
              <Icon
                className={`relative z-10 w-3.5 h-3.5 transition-transform duration-150 group-hover:scale-110 ${
                  isActive ? 'text-burnt' : 'text-stone group-hover:text-ivory'
                }`}
              />
              <span
                className={`relative z-10 text-[9px] sm:text-[11px] ${
                  isActive ? 'text-ivory font-medium' : 'text-stone group-hover:text-ivory'
                }`}
              >
                {item.label}
              </span>
            </NavLink>
          );
        })}
      </div>
    </nav>
  );
};
