import React from 'react';
import { type CardAppearance, type Suit, SUIT_COLORS } from '../../shared/types';

interface SuitEmblemProps {
  suit: Suit;
  appearance?: CardAppearance;
  className?: string;
  colorOverride?: string;
}

const HIGH_CONTRAST_SUIT_COLORS: Record<Suit, string> = {
  FR: '#dc2626',
  RU: '#16a34a',
  DE: '#78350f',
  EN: '#2563eb',
};

const TRADITIONAL_SUIT_COLORS: Record<Suit, string> = {
  FR: '#dc2626',
  RU: '#15803d',
  DE: '#6b3e1b',
  EN: '#1d4ed8',
};

const IMAGE_EMBLEM_APPEARANCES = new Set<CardAppearance>([
  'elements',
  'pokemon',
  'fruits',
]);

export const SuitEmblem: React.FC<SuitEmblemProps> = ({
  suit,
  appearance = 'classic',
  className = 'w-4 h-4',
  colorOverride,
}) => {
  if (IMAGE_EMBLEM_APPEARANCES.has(appearance)) {
    const folder = appearance;
    return (
      <img
        src={`/${folder}/${suit.toLowerCase()}.png`}
        alt=""
        draggable={false}
        aria-hidden="true"
        className={`${className} object-contain pointer-events-none select-none`}
      />
    );
  }

  const fill =
    colorOverride ??
    (appearance === 'high-contrast'
      ? HIGH_CONTRAST_SUIT_COLORS[suit]
      : appearance === 'traditional'
        ? TRADITIONAL_SUIT_COLORS[suit]
        : SUIT_COLORS[suit].main);

  if (appearance === 'traditional') {
    if (suit === 'FR') {
      // Cœur (Rouge)
      return (
        <svg viewBox="0 0 32 32" className={className} fill={fill} aria-hidden="true">
          <path d="M16 28.5C15.5 28.5 15 28.3 14.6 27.9C9.1 22.8 3.5 17.8 3.5 11.7C3.5 7.2 7 4 11.2 4C13.6 4 15.2 5.2 16 6.7C16.8 5.2 18.4 4 20.8 4C25 4 28.5 7.2 28.5 11.7C28.5 17.8 22.9 22.8 17.4 27.9C17 28.3 16.5 28.5 16 28.5Z" />
        </svg>
      );
    }
    if (suit === 'DE') {
      // Pique (Brun)
      return (
        <svg viewBox="0 0 32 32" className={className} fill={fill} aria-hidden="true">
          <path d="M16 3C16 3 4.5 12.2 4.5 18.4C4.5 22.1 7.3 24.6 10.6 24.6C12.5 24.6 14 23.7 14.9 22.4C14.7 25 13.7 27.1 11.5 28.8H20.5C18.3 27.1 17.3 25 17.1 22.4C18 23.7 19.5 24.6 21.4 24.6C24.7 24.6 27.5 22.1 27.5 18.4C27.5 12.2 16 3 16 3Z" />
        </svg>
      );
    }
    if (suit === 'RU') {
      // Trèfle (Vert) — centre plein et pied évasé classique
      return (
        <svg viewBox="0 0 32 32" className={className} fill={fill} aria-hidden="true">
          <circle cx="16" cy="9.8" r="5.8" />
          <circle cx="10.2" cy="17.6" r="5.6" />
          <circle cx="21.8" cy="17.6" r="5.6" />
          <circle cx="16" cy="16" r="4" />
          <path d="M14.6 17.5H17.4C17.4 22.2 18.4 25.8 20.6 28.5H11.4C13.6 25.8 14.6 22.2 14.6 17.5Z" />
        </svg>
      );
    }
    // EN: Carreau (Bleu)
    return (
      <svg viewBox="0 0 32 32" className={className} fill={fill} aria-hidden="true">
        <path d="M16 2.5C19.2 8.2 23.2 12.4 28.5 16C23.2 19.6 19.2 23.8 16 29.5C12.8 23.8 8.8 19.6 3.5 16C8.8 12.4 12.8 8.2 16 2.5Z" />
      </svg>
    );
  }

  const innerDotFill = appearance === 'high-contrast' ? '#ffffff' : '#fdf8ec';

  if (appearance === 'hockey') {
    if (suit === 'FR') {
      // Simplified flat Canadiens "C" + "H" monogram (Rouge)
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
          <path
            d="M27 11.2C24.8 7.6 20.6 5.5 15.8 5.5C8.6 5.5 3.5 10.1 3.5 16C3.5 21.9 8.6 26.5 15.8 26.5C20.6 26.5 24.8 24.4 27 20.8L23.2 18.4C21.8 20.6 19.1 22 15.9 22C11.3 22 8.2 19.4 8.2 16C8.2 12.6 11.3 10 15.9 10C19.1 10 21.8 11.4 23.2 13.6L27 11.2Z"
            fill={fill}
          />
          <path
            d="M12.2 11.8H14.8V14.8H17.8V11.8H20.4V20.2H17.8V17.2H14.8V20.2H12.2V11.8Z"
            fill={fill}
          />
        </svg>
      );
    }

    if (suit === 'RU') {
      // Simplified flat Roman centurion helmet silhouette (Vert — Sénateurs)
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
          <path
            d="M6.5 8.5C9.5 4.2 15.5 3 20.8 5.2C25 7 27.5 11.2 27.2 16.5C25.5 15 24.4 13.4 23.8 11.6C22.4 9.5 19.8 8.2 16.6 8.2C12.8 8.2 9.8 9.2 6.5 8.5Z"
            fill={fill}
          />
          <path
            d="M10.2 11.5C11.4 9.9 13.8 9.2 16.6 9.2C20.5 9.2 23.2 11.8 23.2 15.8V20.2L25.5 22.8L21.5 25.5H17.5V21.5C17.5 19.7 16.3 18.5 14.5 18.5H12.8V25.5H9.5V16.2C9.5 14.3 9.7 12.6 10.2 11.5Z"
            fill={fill}
          />
          <rect x="8.5" y="13.8" width="11" height="2.2" rx="1.1" fill="#fdf8ec" />
        </svg>
      );
    }

    if (suit === 'DE') {
      // Simplified flat spoked wheel + bold "B" (Brun — Bruins)
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
          <circle cx="16" cy="16" r="12.2" stroke={fill} strokeWidth="2.8" />
          <line x1="16" y1="3.8" x2="16" y2="28.2" stroke={fill} strokeWidth="2.2" />
          <line x1="3.8" y1="16" x2="28.2" y2="16" stroke={fill} strokeWidth="2.2" />
          <line x1="7.4" y1="7.4" x2="24.6" y2="24.6" stroke={fill} strokeWidth="2" />
          <line x1="24.6" y1="7.4" x2="7.4" y2="24.6" stroke={fill} strokeWidth="2" />
          <circle cx="16" cy="16" r="7.5" fill="#fdf8ec" />
          <path
            d="M12.2 10.6H17.2C19.3 10.6 20.6 11.7 20.6 13.3C20.6 14.4 20 15.2 19 15.6C20.2 16 21 17 21 18.3C21 20.2 19.5 21.4 17.2 21.4H12.2V10.6ZM14.8 14.8H16.8C17.5 14.8 18 14.4 18 13.8C18 13.2 17.5 12.8 16.8 12.8H14.8V14.8ZM14.8 19.2H17C17.8 19.2 18.3 18.8 18.3 18.1C18.3 17.4 17.8 17 17 17H14.8V19.2Z"
            fill={fill}
          />
        </svg>
      );
    }

    // EN: Simplified flat Maple Leaf silhouette (Bleu — Maple Leafs)
    return (
      <svg viewBox="0 0 32 32" className={className} fill={fill} aria-hidden="true">
        <path d="M16 2.5L18.6 8.2L22.2 6.8L20.8 13.2L25.6 11.4L24.5 14.8L28.5 16.2L22.5 20.8L23.5 23.4L17.2 22.5V29.5H14.8V22.5L8.5 23.4L9.5 20.8L3.5 16.2L7.5 14.8L6.4 11.4L11.2 13.2L9.8 6.8L13.4 8.2L16 2.5Z" />
      </svg>
    );
  }

  if (appearance === 'wildlife') {
    if (suit === 'FR') {
      // Cardinal — silhouette de profil avec huppe (Rouge)
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
          <path
            d="M12.5 4.2L15.4 9.2C18.6 10.2 21.8 13.2 23.8 17.5L28.2 23.8L25.2 25.4L19.8 20.8C17.4 22.6 14 23.2 11 22.2C7.8 21.1 6.4 17.8 7.5 14.2L7.9 12.6L4.2 11.4L7.8 9.4C8.4 7.4 10.3 5.5 12.5 4.2Z"
            fill={fill}
          />
          <path d="M12.2 22.4V27.2H9.6M15.8 22.4V27.2H18.4" stroke={fill} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="10.8" cy="11" r="1.2" fill={innerDotFill} />
        </svg>
      );
    }
    if (suit === 'RU') {
      // Grenouille — silhouette simplifiée de face/dessus (Vert)
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
          <circle cx="10.8" cy="9.5" r="3.4" fill={fill} />
          <circle cx="21.2" cy="9.5" r="3.4" fill={fill} />
          <ellipse cx="16" cy="17.2" rx="8.6" ry="7.4" fill={fill} />
          <path
            d="M8.5 17.5C5.2 17.8 3.6 20.4 4.5 23.5C5.2 25.8 7.8 26.8 10.6 26.2L11.2 23.4M23.5 17.5C26.8 17.8 28.4 20.4 27.5 23.5C26.8 25.8 24.2 26.8 21.4 26.2L20.8 23.4"
            stroke={fill}
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="10.8" cy="9.3" r="1.35" fill={innerDotFill} />
          <circle cx="21.2" cy="9.3" r="1.35" fill={innerDotFill} />
          <path d="M12.2 14.8C13.6 16.2 18.4 16.2 19.8 14.8" stroke={innerDotFill} strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    }
    if (suit === 'DE') {
      // Castor — tête de castor simplifiée avec petites oreilles, joues rondes et deux grandes incisives (Brun)
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
          {/* Petites oreilles rondes */}
          <circle cx="8.6" cy="9.2" r="3.1" fill={fill} />
          <circle cx="23.4" cy="9.2" r="3.1" fill={fill} />
          <circle cx="8.6" cy="9.2" r="1.2" fill={innerDotFill} />
          <circle cx="23.4" cy="9.2" r="1.2" fill={innerDotFill} />
          {/* Tête et joues rondes */}
          <path
            d="M5.2 17.4C5.2 11.4 9.8 7.4 16 7.4C22.2 7.4 26.8 11.4 26.8 17.4C26.8 21.6 23.6 24.4 19.6 24.8H12.4C8.4 24.4 5.2 21.6 5.2 17.4Z"
            fill={fill}
          />
          {/* Yeux */}
          <circle cx="11.6" cy="14" r="1.35" fill={innerDotFill} />
          <circle cx="20.4" cy="14" r="1.35" fill={innerDotFill} />
          {/* Museau / joues claires */}
          <ellipse cx="13.1" cy="19.6" rx="3.2" ry="2.3" fill={innerDotFill} />
          <ellipse cx="18.9" cy="19.6" rx="3.2" ry="2.3" fill={innerDotFill} />
          {/* Truffe */}
          <ellipse cx="16" cy="17.6" rx="2.3" ry="1.5" fill={fill} />
          {/* Deux grandes incisives caractéristiques du castor */}
          <rect x="13.1" y="21.4" width="2.55" height="6.2" rx="0.8" fill={innerDotFill} stroke={fill} strokeWidth="1.2" />
          <rect x="16.35" y="21.4" width="2.55" height="6.2" rx="0.8" fill={innerDotFill} stroke={fill} strokeWidth="1.2" />
        </svg>
      );
    }
    // EN: Geai bleu — oiseau huppé élancé (Bleu)
    return (
      <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
        <path
          d="M11.6 4.8L14.8 8.6C18.5 8.8 22.2 11.6 24.4 16L29 22.6L25.6 24.8L20.4 19.6C17.8 21.5 14.2 22 11.2 20.6C8.1 19.1 7 15.8 8.2 12.6L3.6 11L8.4 9.2C9.2 7.4 10.3 6 11.6 4.8Z"
          fill={fill}
        />
        <path d="M13 13.6L21.5 16.8" stroke={innerDotFill} strokeWidth="1.7" strokeLinecap="round" />
        <circle cx="11" cy="10.8" r="1.2" fill={innerDotFill} />
        <path d="M13 21.2V26.4H10.5M16.4 21.2V26.4H18.8" stroke={fill} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  if (appearance === 'gems') {
    if (suit === 'FR') {
      // Rubis — taille ovale facettée (Rouge)
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
          <path d="M16 3L25.2 9.5L26.2 22.5L16 29L5.8 22.5L6.8 9.5L16 3Z" fill={fill} />
          <path d="M16 8.2L21.2 12.2L21.6 19.8L16 23.8L10.4 19.8L10.8 12.2L16 8.2Z" stroke={innerDotFill} strokeWidth="1.4" />
          <path d="M16 3V8.2M25.2 9.5L21.2 12.2M26.2 22.5L21.6 19.8M16 29V23.8M5.8 22.5L10.4 19.8M6.8 9.5L10.8 12.2" stroke={innerDotFill} strokeWidth="1.3" />
        </svg>
      );
    }
    if (suit === 'RU') {
      // Émeraude — taille rectangulaire à degrés (Vert)
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
          <path d="M10.5 3.5H21.5L26.5 8.5V23.5L21.5 28.5H10.5L5.5 23.5V8.5L10.5 3.5Z" fill={fill} />
          <rect x="10.2" y="8.4" width="11.6" height="15.2" rx="1.4" stroke={innerDotFill} strokeWidth="1.5" />
          <path d="M10.5 3.5L11.2 8.4M21.5 3.5L20.8 8.4M26.5 8.5L21.8 9.6M26.5 23.5L21.8 22.4M21.5 28.5L20.8 23.6M10.5 28.5L11.2 23.6M5.5 23.5L10.2 22.4M5.5 8.5L10.2 9.6" stroke={innerDotFill} strokeWidth="1.2" />
        </svg>
      );
    }
    if (suit === 'DE') {
      // Ambre — losange facetté (Brun)
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
          <path d="M16 2.6L26.8 16L16 29.4L5.2 16L16 2.6Z" fill={fill} />
          <path d="M16 8.2L21.8 16L16 23.8L10.2 16L16 8.2Z" stroke={innerDotFill} strokeWidth="1.4" />
          <path d="M16 2.6V29.4M5.2 16H26.8" stroke={innerDotFill} strokeWidth="1.2" opacity="0.9" />
        </svg>
      );
    }
    // EN: Saphir — taille goutte/poire facettée (Bleu)
    return (
      <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
        <path d="M16 3C16 3 25.8 13.8 25.8 19.8C25.8 25.2 21.4 29 16 29C10.6 29 6.2 25.2 6.2 19.8C6.2 13.8 16 3 16 3Z" fill={fill} />
        <path d="M16 9.5L21 18.8L16 24.4L11 18.8L16 9.5Z" stroke={innerDotFill} strokeWidth="1.4" />
        <path d="M16 3V9.5M16 24.4V29M11 18.8L6.5 19.8M21 18.8L25.5 19.8" stroke={innerDotFill} strokeWidth="1.2" />
      </svg>
    );
  }

  if (appearance === 'cosmos') {
    if (suit === 'FR') {
      // Mars — planète rouge avec cratères (Rouge)
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
          <circle cx="16" cy="16" r="11.8" fill={fill} />
          <circle cx="11.5" cy="12.2" r="2.7" stroke={innerDotFill} strokeWidth="1.6" />
          <circle cx="20.4" cy="18.5" r="3.4" stroke={innerDotFill} strokeWidth="1.6" />
          <circle cx="17.8" cy="9.8" r="1.4" fill={innerDotFill} />
          <circle cx="11.2" cy="21.4" r="1.6" fill={innerDotFill} />
        </svg>
      );
    }
    if (suit === 'RU') {
      // Comète — noyau et traînée courbée (Vert)
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
          <path
            d="M8.5 23.5C6.2 21.2 6.6 17.5 9.6 14.5C14.2 9.9 21.4 6.6 28.2 4.8C24.8 10.6 21.8 17.8 17.4 22.4C14.4 25.4 10.8 25.8 8.5 23.5Z"
            fill={fill}
          />
          <circle cx="10.8" cy="21.2" r="3.4" fill={innerDotFill} />
          <circle cx="10.8" cy="21.2" r="1.8" fill={fill} />
          <path d="M16 14.6L23 9.2" stroke={innerDotFill} strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    }
    if (suit === 'DE') {
      // Astéroïde — roche irrégulière cratérisée (Brun)
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
          <path
            d="M12.2 4.8L21.8 4.2L27.8 10.6L26.2 20.8L19.4 27.6L9.4 26.8L4.2 19.6L5.8 10.2L12.2 4.8Z"
            fill={fill}
          />
          <circle cx="12.5" cy="12.4" r="2.6" fill={innerDotFill} />
          <circle cx="20.6" cy="15.8" r="3.1" fill={innerDotFill} />
          <circle cx="14.2" cy="21.6" r="1.9" fill={innerDotFill} />
          <circle cx="20.6" cy="15.8" r="1.4" fill={fill} />
          <circle cx="12.5" cy="12.4" r="1.1" fill={fill} />
        </svg>
      );
    }
    // EN: Neptune — planète bleue pleine avec anneau incliné devant/derrière (Bleu)
    return (
      <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
        <g transform="rotate(-24 16 16)">
          {/* Back half of ring */}
          <path
            d="M2.5 16A13.5 4.2 0 0 1 29.5 16"
            stroke={fill}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          {/* Solid planet sphere */}
          <circle cx="16" cy="16" r="8.6" fill={fill} />
          {/* Subtle atmospheric band highlight */}
          <path
            d="M9.6 13.2C12.2 12 16.4 11.6 22.4 13.2"
            stroke={innerDotFill}
            strokeWidth="1.25"
            strokeLinecap="round"
            opacity="0.85"
          />
          {/* Front half of ring with clean parchment separation */}
          <path
            d="M2.5 16A13.5 4.2 0 0 0 29.5 16"
            stroke={innerDotFill}
            strokeWidth="4.2"
            strokeLinecap="round"
          />
          <path
            d="M2.5 16A13.5 4.2 0 0 0 29.5 16"
            stroke={fill}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </g>
      </svg>
    );
  }

  if (appearance === 'seasons') {
    if (suit === 'FR') {
      // Feuille d'érable simplifiée (Rouge)
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
          <path
            d="M16 3L18.4 8.6L22 7.2L20.8 13.2L26.2 11.6L24.8 15.4L28.4 17.2L22.2 21.4L23.2 24L17.2 22.8V29.2H14.8V22.8L8.8 24L9.8 21.4L3.6 17.2L7.2 15.4L5.8 11.6L11.2 13.2L10 7.2L13.6 8.6L16 3Z"
            fill={fill}
          />
          <path d="M16 9.5V21.5M16 16.5L11.5 14M16 16.5L20.5 14" stroke={innerDotFill} strokeWidth="1.3" strokeLinecap="round" />
        </svg>
      );
    }
    if (suit === 'RU') {
      // Fougère stylisée (Vert)
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
          <path d="M16 4V28.5" stroke={fill} strokeWidth="2.2" strokeLinecap="round" />
          <path d="M16 3.6C18.2 5.6 18.2 8.2 16 10C13.8 8.2 13.8 5.6 16 3.6Z" fill={fill} />
          <path d="M15.4 11.8C11.2 9.2 7.8 9.8 6.4 12.4C9.2 13.6 12.4 13.8 15.4 11.8Z" fill={fill} />
          <path d="M16.6 11.8C20.8 9.2 24.2 9.8 25.6 12.4C22.8 13.6 19.6 13.8 16.6 11.8Z" fill={fill} />
          <path d="M15.4 17.6C10.2 14.8 6.2 15.8 4.8 18.8C8.2 20 12 20.1 15.4 17.6Z" fill={fill} />
          <path d="M16.6 17.6C21.8 14.8 25.8 15.8 27.2 18.8C23.8 20 20 20.1 16.6 17.6Z" fill={fill} />
          <path d="M15.4 23.4C11 21.2 7.6 22 6.6 24.6C9.6 25.6 12.6 25.4 15.4 23.4Z" fill={fill} />
          <path d="M16.6 23.4C21 21.2 24.4 22 25.4 24.6C22.4 25.6 19.4 25.4 16.6 23.4Z" fill={fill} />
        </svg>
      );
    }
    if (suit === 'DE') {
      // Pomme de pin géométrique (Brun)
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
          <path d="M16 3.5V7" stroke={fill} strokeWidth="2.4" strokeLinecap="round" />
          <path
            d="M16 6.2C21.6 6.2 25.4 12 24.8 18.6C24.3 24.2 20.4 28.4 16 28.4C11.6 28.4 7.7 24.2 7.2 18.6C6.6 12 10.4 6.2 16 6.2Z"
            fill={fill}
          />
          <path
            d="M9.6 12.6L21.8 22.8M8.2 18.4L18.4 27M13.2 8.2L23.8 17.2M22.4 12.6L10.2 22.8M23.8 18.4L13.6 27M18.8 8.2L8.2 17.2"
            stroke={innerDotFill}
            strokeWidth="1.45"
            strokeLinecap="round"
          />
        </svg>
      );
    }
    // EN: Flocon de neige géométrique à 6 branches (Bleu)
    return (
      <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
        <path
          d="M16 3V29M4.7 9.5L27.3 22.5M27.3 9.5L4.7 22.5"
          stroke={fill}
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <path
          d="M13 6.2L16 9.2L19 6.2M13 25.8L16 22.8L19 25.8M6.2 13.8L10.2 12.6L9.1 8.6M25.8 18.2L21.8 19.4L22.9 23.4M22.9 8.6L21.8 12.6L25.8 13.8M9.1 23.4L10.2 19.4L6.2 18.2"
          stroke={fill}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="16" cy="16" r="2.6" fill={innerDotFill} stroke={fill} strokeWidth="1.6" />
      </svg>
    );
  }

  if (appearance === 'medieval') {
    if (suit === 'FR') {
      // Dragon — tête héraldique simplifiée (Rouge)
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
          <path
            d="M22.8 4.2L18.6 9.4L25.8 7.8L21.6 13.2L26.8 14.4L22.4 18.4C23.2 21.8 22.6 25.2 20.6 28.2H12.4C14.2 25 14.4 21.4 13.4 18.8L6.2 19.8L10.2 16.4L4.2 15.8L6.6 11.4L12.6 9.6L14.2 6.8L17.4 7.8L22.8 4.2Z"
            fill={fill}
          />
          <circle cx="13.4" cy="12.6" r="1.4" fill={innerDotFill} />
        </svg>
      );
    }
    if (suit === 'RU') {
      // Potion — fiole d'alchimiste simplifiée (Vert)
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
          <rect x="13" y="3.5" width="6" height="3.2" rx="1" fill={fill} />
          <path
            d="M11.6 7.5H20.4V9.8H18.8V12.6C22.8 13.8 25.6 17.2 25.6 21.2C25.6 25.6 21.4 28.6 16 28.6C10.6 28.6 6.4 25.6 6.4 21.2C6.4 17.2 9.2 13.8 13.2 12.6V9.8H11.6V7.5Z"
            fill={fill}
          />
          <path d="M10.4 19.6C12.2 18.4 14.4 18.8 16 19.8C17.6 20.8 19.8 21 21.8 19.6" stroke={innerDotFill} strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="13" cy="23.4" r="1.3" fill={innerDotFill} />
          <circle cx="18.4" cy="24.2" r="1" fill={innerDotFill} />
        </svg>
      );
    }
    if (suit === 'DE') {
      // Coffre — coffre médiéval simplifié (Brun)
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
          <path
            d="M5 13.5C5 9.2 8.4 6.5 12.5 6.5H19.5C23.6 6.5 27 9.2 27 13.5V25C27 26.2 26 27.2 24.8 27.2H7.2C6 27.2 5 26.2 5 25V13.5Z"
            fill={fill}
          />
          <path d="M5 15.2H27" stroke={innerDotFill} strokeWidth="2" />
          <path d="M10.5 6.5V27.2M21.5 6.5V27.2" stroke={innerDotFill} strokeWidth="1.8" />
          <rect x="13.8" y="13.2" width="4.4" height="5.4" rx="1.2" fill={innerDotFill} />
          <circle cx="16" cy="15.8" r="1.1" fill={fill} />
        </svg>
      );
    }
    // EN: Cristal magique — cristal facetté pointu (Bleu)
    return (
      <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
        <path d="M16 2.8L23 11.4L20.8 28.4H11.2L9 11.4L16 2.8Z" fill={fill} />
        <path d="M7.5 14.5L10.4 27.8H6.4L4.6 19.6L7.5 14.5Z" fill={fill} opacity="0.88" />
        <path d="M24.5 14.5L27.4 19.6L25.6 27.8H21.6L24.5 14.5Z" fill={fill} opacity="0.88" />
        <path d="M16 2.8V28.4M9 11.4L16 14.6L23 11.4" stroke={innerDotFill} strokeWidth="1.4" strokeLinejoin="round" />
      </svg>
    );
  }

  if (suit === 'FR') {
    // Fleur-de-lis (Rouge)
    return (
      <svg viewBox="0 0 32 32" className={className} fill={fill} aria-hidden="true">
        <path d="M16 3c-2.1 3.1-2.9 6.1-2.9 9 0 1.8.6 3.4 1.2 4.7h-2c.6-2.4-.4-5.1-2.7-6.2-2-1-4.3-.2-5.2 1.7-.9 1.9.1 4.2 2 4.9 1.3.5 2.6.2 3.5-.5-.2 1.1-.1 2.3.4 3.4H7.8v2.4h5c-.3 1.7-1.4 3.3-3 4.3l1.2 1.9c1.9-.9 3.5-2.4 4.3-4.3.3.7.7 1.3.7 2 0-.7.4-1.3.7-2 .8 1.9 2.4 3.4 4.3 4.3l1.2-1.9c-1.6-1-2.7-2.6-3-4.3h5V20h-2.5c.5-1.1.6-2.3.4-3.4.9.7 2.2 1 3.5.5 1.9-.7 2.9-3 2-4.9-.9-1.9-3.2-2.7-5.2-1.7-2.3 1.1-3.3 3.8-2.7 6.2h-2c.6-1.3 1.2-2.9 1.2-4.7 0-2.9-.8-5.9-2.9-9z" />
      </svg>
    );
  }

  if (suit === 'RU') {
    // Imperial 8-point star (Vert)
    return (
      <svg viewBox="0 0 32 32" className={className} fill={fill} aria-hidden="true">
        <path d="M16 2.5l2.8 7.2 7.5-2.4-2.4 7.5 7.2 2.8-7.2 2.8 2.4 7.5-7.5-2.4L16 30.5l-2.8-7.2-7.5 2.4 2.4-7.5-7.2-2.8 7.2-2.8-2.4-7.5 7.5 2.4L16 2.5z" />
        <circle cx="16" cy="16.5" r="3.4" fill={innerDotFill} />
      </svg>
    );
  }

  if (suit === 'DE') {
    // Maltese / Iron cross (Brun)
    return (
      <svg viewBox="0 0 32 32" className={className} fill={fill} aria-hidden="true">
        <path d="M11 4h10l-2.3 9.7L28 11v10l-9.3-2.7L21 28H11l2.3-9.7L4 21V11l9.3 2.7L11 4z" />
        <circle cx="16" cy="16" r="2.8" fill={innerDotFill} />
      </svg>
    );
  }

  // EN: Royal Crown (Bleu)
  return (
    <svg viewBox="0 0 32 32" className={className} fill={fill} aria-hidden="true">
      <path d="M4.5 21.5l2-10.5 5.2 4.8L16 8l4.3 7.8 5.2-4.8 2 10.5H4.5zm1.5 2.5h20a1.5 1.5 0 010 3H6a1.5 1.5 0 010-3z" />
    </svg>
  );
};
