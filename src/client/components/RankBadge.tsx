import React, { useId } from 'react';
import { getRankForElo, type RankInfo, type RankTierId } from '../../shared/ranks';

interface RankIconProps {
  rank: RankInfo | RankTierId;
  className?: string;
  title?: string;
}

export const RankIcon: React.FC<RankIconProps> = ({ rank, className = 'w-5 h-5', title }) => {
  const uid = useId().replace(/:/g, '');
  const id: RankTierId = typeof rank === 'string' ? rank : rank.id;
  const label =
    title ?? (typeof rank === 'string' ? rank : `${rank.name} (${rank.rangeLabel} Elo)`);

  switch (id) {
    case 'feuillage':
      return (
        <svg
          viewBox="0 0 32 32"
          className={`inline-block shrink-0 ${className}`}
          role="img"
          aria-label={label}
        >
          <title>{label}</title>
          <defs>
            <linearGradient id={`${uid}-f1`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#86efac" />
              <stop offset="50%" stopColor="#22c55e" />
              <stop offset="100%" stopColor="#15803d" />
            </linearGradient>
            <linearGradient id={`${uid}-f2`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#bbf7d0" />
              <stop offset="100%" stopColor="#166534" />
            </linearGradient>
          </defs>
          {/* Soft botanical circle crest */}
          <circle
            cx="16"
            cy="16"
            r="12.5"
            fill="#ecfdf5"
            stroke="#16a34a"
            strokeWidth="1.7"
          />
          {/* Left leaf */}
          <path
            d="M15.8 23.2 C9.2 21.8 6.8 16.5 9.2 10.6 C13.5 11.4 16.5 15.2 15.8 23.2 Z"
            fill={`url(#${uid}-f1)`}
            stroke="#166534"
            strokeWidth="1.15"
            strokeLinejoin="round"
          />
          {/* Right leaf */}
          <path
            d="M16.2 23.2 C22.8 21.6 25.2 16 22.4 9.2 C17.8 10.4 15.4 14.8 16.2 23.2 Z"
            fill={`url(#${uid}-f2)`}
            stroke="#166534"
            strokeWidth="1.15"
            strokeLinejoin="round"
          />
          {/* Center stem & delicate veins */}
          <path
            d="M16 26 V13.5 M16 19.5 L11.8 15.2 M16 18.2 L20.2 14"
            fill="none"
            stroke="#14532d"
            strokeWidth="1.25"
            strokeLinecap="round"
          />
          {/* Small top sprout highlight */}
          <circle cx="16" cy="9.2" r="1.5" fill="#4ade80" stroke="#15803d" strokeWidth="0.8" />
        </svg>
      );

    case 'bois':
      return (
        <svg
          viewBox="0 0 32 32"
          className={`inline-block shrink-0 ${className}`}
          role="img"
          aria-label={label}
        >
          <title>{label}</title>
          <defs>
            <linearGradient id={`${uid}-w`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#b87d4b" />
              <stop offset="55%" stopColor="#8b5a2b" />
              <stop offset="100%" stopColor="#5a3618" />
            </linearGradient>
            <linearGradient id={`${uid}-wb`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#d4a373" />
              <stop offset="100%" stopColor="#462811" />
            </linearGradient>
          </defs>
          {/* Wooden shield */}
          <path
            d="M16 3 L26.5 6.8 V15.2 C26.5 21.8 22 26.8 16 29 C10 26.8 5.5 21.8 5.5 15.2 V6.8 Z"
            fill={`url(#${uid}-w)`}
            stroke={`url(#${uid}-wb)`}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          {/* Wood grain lines */}
          <path
            d="M9.5 8.5 C11 13 10.5 19 12.2 24.2"
            fill="none"
            stroke="#5a3618"
            strokeWidth="1.2"
            strokeLinecap="round"
            opacity="0.65"
          />
          <path
            d="M21.5 8.2 C20.3 13.2 21 18.8 19.6 24.4"
            fill="none"
            stroke="#5a3618"
            strokeWidth="1.2"
            strokeLinecap="round"
            opacity="0.65"
          />
          {/* Carved leaf / sapling motif */}
          <path
            d="M16 10.5 C19 12.2 20 15.2 16 19.2 C12 15.2 13 12.2 16 10.5 Z"
            fill="#deb887"
            opacity="0.9"
          />
          <path
            d="M16 12.5 V21.5"
            stroke="#5a3618"
            strokeWidth="1.3"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'pierre':
      return (
        <svg
          viewBox="0 0 32 32"
          className={`inline-block shrink-0 ${className}`}
          role="img"
          aria-label={label}
        >
          <title>{label}</title>
          <defs>
            <linearGradient id={`${uid}-s1`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#cbd5e1" />
              <stop offset="50%" stopColor="#94a3b8" />
              <stop offset="100%" stopColor="#475569" />
            </linearGradient>
            <linearGradient id={`${uid}-s2`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#e2e8f0" />
              <stop offset="100%" stopColor="#334155" />
            </linearGradient>
          </defs>
          {/* Chiseled stone octagon/shield */}
          <polygon
            points="16,2.8 26.2,7.2 27.2,17.8 21.8,26.2 16,29.2 10.2,26.2 4.8,17.8 5.8,7.2"
            fill={`url(#${uid}-s1)`}
            stroke={`url(#${uid}-s2)`}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          {/* Chiseled facets */}
          <polygon points="16,6.5 23,9.6 16,15.5 9,9.6" fill="#e2e8f0" opacity="0.55" />
          <polygon points="16,15.5 23,9.6 23.6,17.2 16,25" fill="#475569" opacity="0.45" />
          <polygon points="16,15.5 9,9.6 8.4,17.2 16,25" fill="#64748b" opacity="0.3" />
          {/* Inner carved rune diamond */}
          <polygon
            points="16,11.2 19.6,15.8 16,20.4 12.4,15.8"
            fill="#f1f5f9"
            stroke="#475569"
            strokeWidth="1.1"
          />
        </svg>
      );

    case 'bronze':
      return (
        <svg
          viewBox="0 0 32 32"
          className={`inline-block shrink-0 ${className}`}
          role="img"
          aria-label={label}
        >
          <title>{label}</title>
          <defs>
            <linearGradient id={`${uid}-b1`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#f4b183" />
              <stop offset="48%" stopColor="#cd7f32" />
              <stop offset="100%" stopColor="#7c3a14" />
            </linearGradient>
            <linearGradient id={`${uid}-b2`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#fde0c2" />
              <stop offset="100%" stopColor="#5c280b" />
            </linearGradient>
          </defs>
          {/* Forged bronze crest */}
          <path
            d="M16 2.5 L27 6.8 L25.8 17.5 C25 23 20.8 27 16 29.4 C11.2 27 7 23 6.2 17.5 L5 6.8 Z"
            fill={`url(#${uid}-b1)`}
            stroke={`url(#${uid}-b2)`}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          {/* Inner metallic bevel */}
          <path
            d="M16 5.8 L23.8 8.9 L22.9 16.9 C22.3 21 19.3 24.1 16 25.9 C12.7 24.1 9.7 21 9.1 16.9 L8.2 8.9 Z"
            fill="none"
            stroke="#fde0c2"
            strokeWidth="1"
            opacity="0.6"
          />
          {/* Double bronze chevron */}
          <path
            d="M11 13 L16 17.5 L21 13"
            fill="none"
            stroke="#fff3e6"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M11.8 18 L16 21.8 L20.2 18"
            fill="none"
            stroke="#fde0c2"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity="0.85"
          />
        </svg>
      );

    case 'argent':
      return (
        <svg
          viewBox="0 0 32 32"
          className={`inline-block shrink-0 ${className}`}
          role="img"
          aria-label={label}
        >
          <title>{label}</title>
          <defs>
            <linearGradient id={`${uid}-a1`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="45%" stopColor="#cbd5e1" />
              <stop offset="80%" stopColor="#94a3b8" />
              <stop offset="100%" stopColor="#64748b" />
            </linearGradient>
            <linearGradient id={`${uid}-a2`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#f8fafc" />
              <stop offset="100%" stopColor="#475569" />
            </linearGradient>
          </defs>
          {/* Side wings */}
          <path
            d="M5.5 9.5 L2.2 12 L4.5 16.5 L7.2 15.5 Z M26.5 9.5 L29.8 12 L27.5 16.5 L24.8 15.5 Z"
            fill="#cbd5e1"
            stroke="#64748b"
            strokeWidth="1"
            strokeLinejoin="round"
          />
          {/* Sterling silver shield */}
          <path
            d="M16 2.5 L26.5 6.8 L25.5 17.6 C24.7 23.1 20.7 27.1 16 29.4 C11.3 27.1 7.3 23.1 6.5 17.6 L5.5 6.8 Z"
            fill={`url(#${uid}-a1)`}
            stroke={`url(#${uid}-a2)`}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          {/* Diagonal metallic shine */}
          <path
            d="M8.5 8.5 L16 5.5 L16 26.2 C12.4 24.3 9.4 21 8.8 16.8 Z"
            fill="#ffffff"
            opacity="0.32"
          />
          {/* Four-point silver star */}
          <path
            d="M16 8.5 L18 13.8 L23.2 15.8 L18 17.8 L16 23 L14 17.8 L8.8 15.8 L14 13.8 Z"
            fill="#ffffff"
            stroke="#475569"
            strokeWidth="1"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'or':
      return (
        <svg
          viewBox="0 0 32 32"
          className={`inline-block shrink-0 ${className}`}
          role="img"
          aria-label={label}
        >
          <title>{label}</title>
          <defs>
            <linearGradient id={`${uid}-g1`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#fef08a" />
              <stop offset="40%" stopColor="#f59e0b" />
              <stop offset="85%" stopColor="#d97706" />
              <stop offset="100%" stopColor="#92400e" />
            </linearGradient>
            <linearGradient id={`${uid}-g2`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#fef9c3" />
              <stop offset="100%" stopColor="#78350f" />
            </linearGradient>
          </defs>
          {/* Crown peaks */}
          <path
            d="M9.5 7.5 L11.5 3.2 L14.5 6 L16 2.2 L17.5 6 L20.5 3.2 L22.5 7.5 Z"
            fill="#facc15"
            stroke="#92400e"
            strokeWidth="1.1"
            strokeLinejoin="round"
          />
          {/* Royal gold shield */}
          <path
            d="M16 5.2 L26.8 8.8 L25.6 18.4 C24.7 23.6 20.8 27.3 16 29.5 C11.2 27.3 7.3 23.6 6.4 18.4 L5.2 8.8 Z"
            fill={`url(#${uid}-g1)`}
            stroke={`url(#${uid}-g2)`}
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          {/* Inner warm highlight */}
          <path
            d="M16 8 L23.6 10.6 L22.7 17.8 C22 21.6 19.2 24.4 16 26.1 C12.8 24.4 10 21.6 9.3 17.8 L8.4 10.6 Z"
            fill="none"
            stroke="#fef9c3"
            strokeWidth="1.1"
            opacity="0.8"
          />
          {/* 5-point gold star */}
          <polygon
            points="16,10.6 17.7,14.5 22,14.9 18.7,17.6 19.7,21.8 16,19.5 12.3,21.8 13.3,17.6 10,14.9 14.3,14.5"
            fill="#fefce8"
            stroke="#b45309"
            strokeWidth="1"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'platine':
      return (
        <svg
          viewBox="0 0 32 32"
          className={`inline-block shrink-0 ${className}`}
          role="img"
          aria-label={label}
        >
          <title>{label}</title>
          <defs>
            <linearGradient id={`${uid}-p1`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#ecfeff" />
              <stop offset="35%" stopColor="#67e8f9" />
              <stop offset="72%" stopColor="#0891b2" />
              <stop offset="100%" stopColor="#164e63" />
            </linearGradient>
            <linearGradient id={`${uid}-p2`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="100%" stopColor="#155e75" />
            </linearGradient>
          </defs>
          {/* Outer wing accents */}
          <path
            d="M4.8 10.5 L1.5 13.8 L5.2 19.5 L7.5 17.5 Z M27.2 10.5 L30.5 13.8 L26.8 19.5 L24.5 17.5 Z"
            fill="#a5f3fc"
            stroke="#0e7490"
            strokeWidth="1.1"
            strokeLinejoin="round"
          />
          {/* Platinum hexagonal crest */}
          <polygon
            points="16,2 26.8,7.8 25.6,21.2 16,29.8 6.4,21.2 5.2,7.8"
            fill={`url(#${uid}-p1)`}
            stroke={`url(#${uid}-p2)`}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          {/* Prismatic facets */}
          <polygon points="16,2 26.8,7.8 16,15.5 5.2,7.8" fill="#ffffff" opacity="0.35" />
          <polygon points="16,15.5 26.8,7.8 25.6,21.2 16,29.8" fill="#0e7490" opacity="0.28" />
          {/* Bright inner platinum prism */}
          <polygon
            points="16,8.2 21.5,15.5 16,23.2 10.5,15.5"
            fill="#f0fdfa"
            stroke="#0e7490"
            strokeWidth="1.1"
            strokeLinejoin="round"
          />
          <polygon points="16,10.8 19.2,15.5 16,20.4 12.8,15.5" fill="#22d3ee" opacity="0.65" />
        </svg>
      );

    case 'diamant':
      return (
        <svg
          viewBox="0 0 32 32"
          className={`inline-block shrink-0 ${className}`}
          role="img"
          aria-label={label}
        >
          <title>{label}</title>
          <defs>
            <linearGradient id={`${uid}-d1`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#f0f9ff" />
              <stop offset="30%" stopColor="#7dd3fc" />
              <stop offset="65%" stopColor="#3b82f6" />
              <stop offset="100%" stopColor="#312e81" />
            </linearGradient>
            <linearGradient id={`${uid}-d2`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="100%" stopColor="#1e3a8a" />
            </linearGradient>
          </defs>
          {/* Classic brilliant-cut diamond silhouette */}
          <polygon
            points="9,4.5 23,4.5 29,12.2 16,28.8 3,12.2"
            fill={`url(#${uid}-d1)`}
            stroke={`url(#${uid}-d2)`}
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          {/* Top crown table */}
          <polygon points="11.5,4.5 20.5,4.5 22.2,12.2 9.8,12.2" fill="#e0f2fe" opacity="0.88" />
          {/* Left & right crown facets */}
          <polygon points="9,4.5 11.5,4.5 9.8,12.2 3,12.2" fill="#bae6fd" opacity="0.7" />
          <polygon points="20.5,4.5 23,4.5 29,12.2 22.2,12.2" fill="#60a5fa" opacity="0.75" />
          {/* Center pavilion facet */}
          <polygon points="9.8,12.2 22.2,12.2 16,28.8" fill="#38bdf8" opacity="0.55" />
          {/* Right shadow facet */}
          <polygon points="22.2,12.2 29,12.2 16,28.8" fill="#1d4ed8" opacity="0.45" />
          {/* Inner facet lines */}
          <path
            d="M3 12.2 H29 M11.5 4.5 L9.8 12.2 L16 28.8 L22.2 12.2 L20.5 4.5"
            fill="none"
            stroke="#ffffff"
            strokeWidth="0.9"
            opacity="0.75"
          />
          {/* Sparkle star top-right */}
          <path
            d="M26.8 3.2 L27.5 5.2 L29.5 5.9 L27.5 6.6 L26.8 8.6 L26.1 6.6 L24.1 5.9 L26.1 5.2 Z"
            fill="#ffffff"
            stroke="#38bdf8"
            strokeWidth="0.4"
          />
        </svg>
      );

    case 'diamant_noir':
      return (
        <svg
          viewBox="0 0 32 32"
          className={`inline-block shrink-0 ${className}`}
          role="img"
          aria-label={label}
        >
          <title>{label}</title>
          <defs>
            <linearGradient id={`${uid}-dn1`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#52525b" />
              <stop offset="35%" stopColor="#27272a" />
              <stop offset="72%" stopColor="#18181b" />
              <stop offset="100%" stopColor="#09090b" />
            </linearGradient>
            <linearGradient id={`${uid}-dn2`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#e4e4e7" />
              <stop offset="50%" stopColor="#a78bfa" />
              <stop offset="100%" stopColor="#3f3f46" />
            </linearGradient>
            <linearGradient id={`${uid}-dn-glint`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#c4b5fd" />
              <stop offset="100%" stopColor="#4c1d95" />
            </linearGradient>
          </defs>
          {/* Elite obsidian brilliant-cut diamond */}
          <polygon
            points="9,4.5 23,4.5 29.2,12.2 16,29 2.8,12.2"
            fill={`url(#${uid}-dn1)`}
            stroke={`url(#${uid}-dn2)`}
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          {/* Top crown table with metallic sheen */}
          <polygon points="11.5,4.5 20.5,4.5 22.2,12.2 9.8,12.2" fill="#52525b" opacity="0.88" />
          {/* Left & right crown facets */}
          <polygon points="9,4.5 11.5,4.5 9.8,12.2 2.8,12.2" fill="#71717a" opacity="0.72" />
          <polygon points="20.5,4.5 23,4.5 29.2,12.2 22.2,12.2" fill="#3f3f46" opacity="0.82" />
          {/* Iridescent violet-obsidian center pavilion facet */}
          <polygon
            points="9.8,12.2 22.2,12.2 16,29"
            fill={`url(#${uid}-dn-glint)`}
            opacity="0.48"
          />
          {/* Deep onyx right shadow facet */}
          <polygon points="22.2,12.2 29.2,12.2 16,29" fill="#09090b" opacity="0.65" />
          {/* Crisp luminous facet lines */}
          <path
            d="M2.8 12.2 H29.2 M11.5 4.5 L9.8 12.2 L16 29 L22.2 12.2 L20.5 4.5"
            fill="none"
            stroke="#e4e4e7"
            strokeWidth="0.95"
            opacity="0.75"
          />
          {/* Dual prestige sparkles (top-right violet-white + left glint) */}
          <path
            d="M26.6 2.8 L27.4 5.1 L29.7 5.9 L27.4 6.7 L26.6 9 L25.8 6.7 L23.5 5.9 L25.8 5.1 Z"
            fill="#f5f3ff"
            stroke="#a78bfa"
            strokeWidth="0.45"
          />
          <path
            d="M5.4 4.2 L5.9 5.5 L7.2 6 L5.9 6.5 L5.4 7.8 L4.9 6.5 L3.6 6 L4.9 5.5 Z"
            fill="#e4e4e7"
            opacity="0.9"
          />
        </svg>
      );
  }
};

interface RankBadgeProps {
  elo: number;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  showLabel?: boolean;
  showElo?: boolean;
  className?: string;
}

export const RankBadge: React.FC<RankBadgeProps> = ({
  elo,
  size = 'sm',
  showLabel = true,
  showElo = false,
  className = '',
}) => {
  const rank = getRankForElo(elo);
  const iconSize =
    size === 'xs'
      ? 'w-4 h-4'
      : size === 'sm'
        ? 'w-4 h-4'
        : size === 'md'
          ? 'w-5 h-5'
          : 'w-7 h-7';

  if (!showLabel && !showElo) {
    return (
      <RankIcon
        rank={rank}
        className={`${iconSize} ${className}`}
        title={`${rank.name} · ${elo} Elo (${rank.rangeLabel})`}
      />
    );
  }

  const pillPadding =
    size === 'xs'
      ? 'px-1.5 py-0.5 text-[10px] gap-1'
      : size === 'sm'
        ? 'px-2 py-0.5 text-xs gap-1'
        : size === 'md'
          ? 'px-2.5 py-1 text-xs gap-1.5'
          : 'px-3.5 py-1.5 text-sm gap-2';

  return (
    <span
      title={`${rank.name} (${rank.rangeLabel} Elo)`}
      className={`inline-flex items-center rounded-full border font-bold shrink-0 ${rank.badgeClass} ${pillPadding} ${className}`}
    >
      <RankIcon rank={rank} className={iconSize} />
      {showLabel && <span>{rank.name}</span>}
      {showElo && <span className="font-mono opacity-80">· {elo}</span>}
    </span>
  );
};
