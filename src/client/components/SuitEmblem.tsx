import React from 'react';
import { type CardAppearance, type Suit, SUIT_COLORS } from '../../shared/types';

interface SuitEmblemProps {
  suit: Suit;
  appearance?: CardAppearance;
  className?: string;
  colorOverride?: string;
}

export const SuitEmblem: React.FC<SuitEmblemProps> = ({
  suit,
  appearance = 'classic',
  className = 'w-4 h-4',
  colorOverride,
}) => {
  if (appearance === 'hockey' || appearance === 'elements') {
    const folder = appearance === 'hockey' ? 'hockey' : 'elements';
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

  const fill = colorOverride ?? SUIT_COLORS[suit].main;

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
        <circle cx="16" cy="16.5" r="3.4" fill="#fdf8ec" />
      </svg>
    );
  }

  if (suit === 'DE') {
    // Maltese / Iron cross (Brun)
    return (
      <svg viewBox="0 0 32 32" className={className} fill={fill} aria-hidden="true">
        <path d="M11 4h10l-2.3 9.7L28 11v10l-9.3-2.7L21 28H11l2.3-9.7L4 21V11l9.3 2.7L11 4z" />
        <circle cx="16" cy="16" r="2.8" fill="#fdf8ec" />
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
