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
  'wildlife',
  'gems',
  'cosmos',
  'seasons',
  'medieval',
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
