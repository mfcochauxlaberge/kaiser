import React from 'react';
import {
  BONUS_CARD_ID,
  type Card,
  type CardAppearance,
  formatCardLabelFr,
  PENALTY_CARD_ID,
  type Suit,
  SUIT_COLORS,
} from '../../shared/types';
import { SuitEmblem } from './SuitEmblem';

const TRUMP_TINT_GRADIENT: Record<Suit, string> = {
  FR: 'linear-gradient(145deg, #fffbfa 0%, #fef2f2 55%, #fee2e2 100%)',
  RU: 'linear-gradient(145deg, #fafefb 0%, #f0fdf4 55%, #dcfce7 100%)',
  DE: 'linear-gradient(145deg, #fefcf9 0%, #faf1e4 55%, #f2dec5 100%)',
  EN: 'linear-gradient(145deg, #fafcff 0%, #eff6ff 55%, #dbeafe 100%)',
};

interface PlayingCardProps {
  card: Card;
  size?: 'xs' | 'sm' | 'md' | 'fan';
  playable?: boolean;
  disabled?: boolean;
  highlighted?: boolean;
  isTrump?: boolean;
  appearance?: CardAppearance;
  className?: string;
  style?: React.CSSProperties;
  onClick?: () => void;
}

const SIZE_CLASSES = {
  xs: 'w-9 h-12 rounded-md',
  sm: 'w-[56px] h-[80px] sm:w-[70px] sm:h-[100px] rounded-xl',
  md: 'w-[62px] h-[88px] sm:w-[76px] sm:h-[108px] rounded-xl',
  fan: 'w-[58px] h-[86px] sm:w-[84px] sm:h-[120px] rounded-xl',
};

export const PlayingCard: React.FC<PlayingCardProps> = ({
  card,
  size = 'fan',
  playable = false,
  disabled = false,
  highlighted = false,
  isTrump = false,
  appearance = 'classic',
  className = '',
  style,
  onClick,
}) => {
  const palette = SUIT_COLORS[card.suit];
  const cardBackground = isTrump ? TRUMP_TINT_GRADIENT[card.suit] : '#fdf8ec';
  const cardBorder = isTrump ? `1.5px solid ${palette.main}66` : '1.5px solid #c7b89c';
  const isLeader = card.rank === '0';
  const isBonus = card.id === BONUS_CARD_ID; // Maréchal / Canadiens (+5)
  const isPenalty = card.id === PENALTY_CARD_ID; // Chancelier / Bruins (-3)
  const isFullBleedZero = isLeader && appearance === 'elements';
  const isPokemon = appearance === 'pokemon';
  const portraitSrc =
    appearance === 'hockey'
      ? `/hockey/${card.suit.toLowerCase()}.png`
      : appearance === 'pokemon'
        ? `/pokemon/char_${card.suit.toLowerCase()}.png`
        : appearance === 'elements'
          ? `/elements/zero_${card.suit.toLowerCase()}.jpg`
          : `/portraits/${card.suit.toLowerCase()}.png`;
  const numberFontFamily = isPokemon
    ? "'Pokemon Solid', 'Plus Jakarta Sans', sans-serif"
    : "Georgia, 'Times New Roman', serif";
  const pokemonDigitStyle: React.CSSProperties | undefined = isPokemon
    ? {
        color: palette.main,
        WebkitTextStroke: `0.65px ${palette.dark}`,
        paintOrder: 'stroke fill',
        letterSpacing: '0.04em',
      }
    : undefined;

  const tooltip = isBonus
    ? `${formatCardLabelFr(card, appearance)} : +5 points`
    : isPenalty
      ? `${formatCardLabelFr(card, appearance)} : -3 points`
      : formatCardLabelFr(card, appearance);

  const interactiveClass = playable
    ? 'cursor-pointer hover:-translate-y-4 hover:shadow-lg hover:ring-2 hover:ring-teal-600 transition-all duration-150'
    : disabled
      ? 'opacity-45 saturate-50 cursor-not-allowed pointer-events-none select-none'
      : 'select-none';

  const highlightClass = highlighted ? 'ring-2 ring-amber-500 shadow-amber-300/70' : '';

  // Compact mini card for Trick History (Levées)
  if (size === 'xs') {
    if (isLeader) {
      return (
        <div
          style={{
            background: isFullBleedZero ? '#1d1915' : cardBackground,
            border: `1.5px solid ${palette.main}`,
            ...style,
          }}
          title={tooltip}
          className={`relative inline-flex items-center justify-center overflow-hidden shadow-xs shrink-0 ${SIZE_CLASSES.xs} ${highlightClass} ${className}`}
        >
          <img
            src={portraitSrc}
            alt={tooltip}
            className={
              isFullBleedZero
                ? 'w-full h-full object-cover pointer-events-none'
                : 'w-[88%] h-[88%] object-contain pointer-events-none'
            }
          />
          {(isBonus || isPenalty) && (
            <span
              className={`absolute bottom-0.5 left-1/2 -translate-x-1/2 px-1 rounded-full text-[7px] font-extrabold font-sans leading-tight ${
                isBonus ? 'bg-[#b91c1c] text-white' : 'bg-[#4a280e] text-amber-200'
              }`}
            >
              {isBonus ? '+5' : '-3'}
            </span>
          )}
        </div>
      );
    }

    return (
      <div
        style={{
          background: cardBackground,
          border: isTrump ? `1px solid ${palette.main}99` : '1px solid #c7b89c',
          color: palette.dark,
          fontFamily: numberFontFamily,
          ...style,
        }}
        title={tooltip}
        className={`relative inline-flex flex-col items-center justify-center font-bold shadow-xs shrink-0 ${SIZE_CLASSES.xs} ${highlightClass} ${className}`}
      >
        <span
          style={pokemonDigitStyle}
          className={isPokemon ? 'text-[11px] leading-none font-normal' : 'text-[11px] leading-none'}
        >
          {card.rank}
        </span>
        <SuitEmblem suit={card.suit} appearance={appearance} className="w-3.5 h-3.5 mt-0.5" />
      </div>
    );
  }

  const badgeHtml =
    isBonus || isPenalty ? (
      <div className="absolute bottom-1 sm:bottom-1.5 left-1/2 -translate-x-1/2 z-20 pointer-events-none">
        <span
          className={`px-1.5 py-0.5 rounded-full text-[9px] sm:text-[10px] font-extrabold font-sans leading-none shadow-xs ${
            isBonus
              ? 'bg-[#b91c1c] text-white ring-1 ring-amber-200'
              : 'bg-[#4a280e] text-amber-200 ring-1 ring-amber-300/80'
          }`}
        >
          {isBonus ? '+5' : '-3'}
        </span>
      </div>
    ) : null;

  // Card "0": Pure hand-drawn portrait / logo / full-bleed artwork, NO corner logos, NO "0" digit!
  if (isLeader) {
    return (
      <button
        type="button"
        disabled={!playable}
        aria-disabled={!playable}
        onClick={playable ? onClick : undefined}
        title={tooltip}
        style={{
          background: isFullBleedZero ? '#1d1915' : cardBackground,
          border: `2px solid ${palette.main}`,
          ...(isFullBleedZero && isTrump
            ? { boxShadow: `0 0 0 2px ${palette.main}88, 0 6px 14px rgba(0,0,0,0.22)` }
            : {}),
          ...style,
        }}
        className={`relative overflow-hidden card-shadow ${SIZE_CLASSES[size]} ${highlightClass} ${interactiveClass} ${className}`}
      >
        {isFullBleedZero ? (
          <>
            <img
              src={portraitSrc}
              alt={tooltip}
              draggable={false}
              className="absolute inset-0 w-full h-full object-cover object-center pointer-events-none"
            />
            <div
              className="absolute inset-0 rounded-[inherit] pointer-events-none z-10"
              style={{ boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.28)' }}
            />
          </>
        ) : (
          <>
            {/* Delicate inner vintage hairline border */}
            <div
              className="absolute inset-1 sm:inset-1.5 rounded-lg pointer-events-none z-10"
              style={{ border: `1px solid ${palette.main}66` }}
            />
            {/* Transparent hand-drawn portrait */}
            <img
              src={portraitSrc}
              alt={tooltip}
              draggable={false}
              className="absolute inset-1.5 sm:inset-2 w-[calc(100%-12px)] sm:w-[calc(100%-16px)] h-[calc(100%-12px)] sm:h-[calc(100%-16px)] object-contain object-center pointer-events-none"
            />
          </>
        )}
        {badgeHtml}
      </button>
    );
  }

  // Numbered cards 1 to 7: Vintage parchment, serif digits, emblem strictly dead-center
  return (
    <button
      type="button"
      disabled={!playable}
      aria-disabled={!playable}
      onClick={playable ? onClick : undefined}
      title={tooltip}
      style={{
        background: cardBackground,
        border: cardBorder,
        color: palette.dark,
        fontFamily: numberFontFamily,
        ...style,
      }}
      className={`relative overflow-hidden card-shadow ${SIZE_CLASSES[size]} ${highlightClass} ${interactiveClass} ${className}`}
    >
      {/* Inner vintage hairline frame */}
      <div
        className="absolute inset-1 sm:inset-1.5 rounded-lg pointer-events-none"
        style={{ border: `1px solid ${palette.main}55` }}
      />

      {/* Top-left index */}
      <div className="absolute top-1.5 left-1.5 sm:top-2 sm:left-2 flex flex-col items-center leading-none z-10">
        <span
          style={pokemonDigitStyle}
          className={
            isPokemon
              ? size === 'sm'
                ? 'text-[12px] sm:text-sm font-normal leading-none'
                : 'text-[13px] sm:text-base font-normal leading-none'
              : size === 'sm'
                ? 'text-xs sm:text-sm font-bold'
                : 'text-xs sm:text-base font-bold'
          }
        >
          {card.rank}
        </span>
        <SuitEmblem
          suit={card.suit}
          appearance={appearance}
          className={size === 'sm' ? 'w-2.5 h-2.5 sm:w-3 sm:h-3 mt-0.5' : 'w-3 h-3 sm:w-3.5 sm:h-3.5 mt-0.5'}
        />
      </div>

      {/* Dead-center suit emblem — NEVER shifts */}
      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none">
        <SuitEmblem
          suit={card.suit}
          appearance={appearance}
          className={
            appearance === 'hockey' || appearance === 'elements' || appearance === 'pokemon'
              ? size === 'sm'
                ? 'w-8 h-8 sm:w-9 sm:h-9'
                : size === 'md'
                  ? 'w-9 h-9 sm:w-10 sm:h-10'
                  : 'w-9 h-9 sm:w-12 sm:h-12'
              : size === 'sm'
                ? 'w-7 h-7 sm:w-8 sm:h-8'
                : size === 'md'
                  ? 'w-8 h-8 sm:w-9 sm:h-9'
                  : 'w-7 h-7 sm:w-10 sm:h-10'
          }
        />
      </div>

      {badgeHtml}

      {/* Bottom-right index */}
      <div className="absolute bottom-1.5 right-1.5 sm:bottom-2 sm:right-2 flex flex-col items-center leading-none rotate-180 z-10">
        <span
          style={pokemonDigitStyle}
          className={
            isPokemon
              ? size === 'sm'
                ? 'text-[12px] sm:text-sm font-normal leading-none'
                : 'text-[13px] sm:text-base font-normal leading-none'
              : size === 'sm'
                ? 'text-xs sm:text-sm font-bold'
                : 'text-xs sm:text-base font-bold'
          }
        >
          {card.rank}
        </span>
        <SuitEmblem
          suit={card.suit}
          appearance={appearance}
          className={size === 'sm' ? 'w-2.5 h-2.5 sm:w-3 sm:h-3 mt-0.5' : 'w-3 h-3 sm:w-3.5 sm:h-3.5 mt-0.5'}
        />
      </div>
    </button>
  );
};
