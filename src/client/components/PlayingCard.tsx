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

const NEUTRAL_CARD_BORDER = '#c7b89c';

// Opaque OKLCH-equalized borders (identical perceptual lightness L=0.67 & chroma C=0.072)
// so red borders never optically flare or look thicker than green, brown, or blue.
const TRUMP_BORDER_COLORS: Record<Suit, string> = {
  FR: '#be847d',
  RU: '#75a27e',
  DE: '#b88a69',
  EN: '#7f95c2',
};

// Opaque OKLCH-equalized inner hairline colors (L=0.79, C=0.050) across 0 and 1–7 cards
const INNER_HAIRLINE_COLORS: Record<Suit, string> = {
  FR: '#d9afa9',
  RU: '#a5c4aa',
  DE: '#d4b39c',
  EN: '#abbbdc',
};

const HIGH_CONTRAST_PALETTE: Record<
  Suit,
  { main: string; dark: string; border: string; inner: string; trumpBg: string; trumpBorder: string }
> = {
  FR: {
    main: '#dc2626',
    dark: '#991b1b',
    border: '#dc2626',
    inner: '#fca5a5',
    trumpBg: 'linear-gradient(145deg, #fff5f5 0%, #fee2e2 55%, #fecaca 100%)',
    trumpBorder: '#b91c1c',
  },
  RU: {
    main: '#16a34a',
    dark: '#14532d',
    border: '#16a34a',
    inner: '#86efac',
    trumpBg: 'linear-gradient(145deg, #f0fdf4 0%, #dcfce7 55%, #bbf7d0 100%)',
    trumpBorder: '#15803d',
  },
  DE: {
    main: '#78350f',
    dark: '#451a03',
    border: '#78350f',
    inner: '#d6a97a',
    trumpBg: 'linear-gradient(145deg, #fffbeb 0%, #f5e1c8 55%, #e8c49a 100%)',
    trumpBorder: '#5c280a',
  },
  EN: {
    main: '#2563eb',
    dark: '#1e3a8a',
    border: '#2563eb',
    inner: '#93c5fd',
    trumpBg: 'linear-gradient(145deg, #eff6ff 0%, #dbeafe 55%, #bfdbfe 100%)',
    trumpBorder: '#1d4ed8',
  },
};

const TRADITIONAL_PALETTE: Record<
  Suit,
  { main: string; dark: string; inner: string; trumpBorder: string }
> = {
  FR: { main: '#dc2626', dark: '#991b1b', inner: '#e5b8b8', trumpBorder: '#dc2626' },
  RU: { main: '#15803d', dark: '#14532d', inner: '#b2d4bc', trumpBorder: '#15803d' },
  DE: { main: '#6b3e1b', dark: '#3e210b', inner: '#d1b59d', trumpBorder: '#6b3e1b' },
  EN: { main: '#1d4ed8', dark: '#1e3a8a', inner: '#b3c6e8', trumpBorder: '#1d4ed8' },
};

const TRUMP_FULLBLEED_WASH: Record<Suit, string> = {
  FR: 'linear-gradient(145deg, rgba(254, 226, 226, 0.22) 0%, rgba(255, 255, 255, 0.04) 50%, rgba(254, 202, 202, 0.22) 100%)',
  RU: 'linear-gradient(145deg, rgba(220, 252, 231, 0.22) 0%, rgba(255, 255, 255, 0.04) 50%, rgba(187, 247, 208, 0.22) 100%)',
  DE: 'linear-gradient(145deg, rgba(242, 222, 197, 0.24) 0%, rgba(255, 255, 255, 0.04) 50%, rgba(232, 204, 170, 0.24) 100%)',
  EN: 'linear-gradient(145deg, rgba(219, 234, 254, 0.22) 0%, rgba(255, 255, 255, 0.04) 50%, rgba(191, 219, 254, 0.22) 100%)',
};

interface PlayingCardProps {
  card: Card;
  size?: 'xs' | 'sm' | 'md' | 'fan' | 'trick' | 'claim';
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
  fan: 'w-[var(--fan-w,84px)] h-[var(--fan-h,120px)] rounded-xl',
  trick: 'w-[var(--trick-w,70px)] h-[var(--trick-h,100px)] rounded-xl',
  claim: 'w-[var(--claim-w,68px)] h-[var(--claim-h,96px)] rounded-xl',
};

const ILLUSTRATED_HERO_APPEARANCES = new Set<CardAppearance>([
  'fruits',
  'wildlife',
  'gems',
  'cosmos',
  'seasons',
  'medieval',
]);

const LARGE_EMBLEM_APPEARANCES = new Set<CardAppearance>([
  'elements',
  'pokemon',
  'fruits',
  'wildlife',
  'gems',
  'cosmos',
  'seasons',
  'medieval',
]);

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
  const isHighContrast = appearance === 'high-contrast';
  const isTraditional = appearance === 'traditional';
  const palette = isHighContrast
    ? {
        main: HIGH_CONTRAST_PALETTE[card.suit].main,
        dark: HIGH_CONTRAST_PALETTE[card.suit].dark,
      }
    : isTraditional
      ? {
          main: TRADITIONAL_PALETTE[card.suit].main,
          dark: TRADITIONAL_PALETTE[card.suit].dark,
        }
      : SUIT_COLORS[card.suit];

  const cardBackground = isHighContrast
    ? isTrump
      ? HIGH_CONTRAST_PALETTE[card.suit].trumpBg
      : '#ffffff'
    : isTraditional
      ? isTrump
        ? TRUMP_TINT_GRADIENT[card.suit]
        : '#ffffff'
      : isTrump
        ? TRUMP_TINT_GRADIENT[card.suit]
        : '#fdf8ec';

  const borderColor = isHighContrast
    ? isTrump
      ? HIGH_CONTRAST_PALETTE[card.suit].trumpBorder
      : HIGH_CONTRAST_PALETTE[card.suit].border
    : isTraditional
      ? isTrump
        ? TRADITIONAL_PALETTE[card.suit].trumpBorder
        : '#d4cdc0'
      : isTrump
        ? TRUMP_BORDER_COLORS[card.suit]
        : NEUTRAL_CARD_BORDER;

  const cardBorder = isHighContrast ? `2px solid ${borderColor}` : `1.5px solid ${borderColor}`;
  const miniCardBorder = isHighContrast ? `1.5px solid ${borderColor}` : `1px solid ${borderColor}`;
  const innerHairlineBorder = isHighContrast
    ? `1.5px solid ${HIGH_CONTRAST_PALETTE[card.suit].inner}`
    : isTraditional
      ? `1px solid ${TRADITIONAL_PALETTE[card.suit].inner}`
      : `1px solid ${INNER_HAIRLINE_COLORS[card.suit]}`;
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
          : ILLUSTRATED_HERO_APPEARANCES.has(appearance)
            ? `/${appearance}/zero_${card.suit.toLowerCase()}.png`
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
            background: cardBackground,
            backgroundClip: 'padding-box',
            border: miniCardBorder,
            ...style,
          }}
          title={tooltip}
          className={`relative inline-flex items-center justify-center overflow-hidden shadow-xs shrink-0 ${SIZE_CLASSES.xs} ${highlightClass} ${className}`}
        >
          {isTraditional ? (
            <div className="relative w-full h-full flex items-center justify-center">
              <SuitEmblem suit={card.suit} appearance="traditional" className="w-5 h-5" />
            </div>
          ) : (
            <img
              src={portraitSrc}
              alt={tooltip}
              className={
                isFullBleedZero
                  ? 'w-full h-full object-cover pointer-events-none'
                  : 'w-[88%] h-[88%] object-contain pointer-events-none'
              }
            />
          )}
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
          backgroundClip: 'padding-box',
          border: miniCardBorder,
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

  const isFluidSize = size === 'fan' || size === 'trick' || size === 'claim';
  const fluidWidthVar =
    size === 'fan'
      ? 'var(--fan-w, 84px)'
      : size === 'claim'
        ? 'var(--claim-w, 68px)'
        : 'var(--trick-w, 70px)';
  const fluidDigitFontSize = isFluidSize ? `clamp(12px, calc(${fluidWidthVar} * 0.21), 26px)` : undefined;
  const fluidCornerEmblemStyle: React.CSSProperties | undefined = isFluidSize
    ? {
        width: `clamp(10px, calc(${fluidWidthVar} * 0.17), 22px)`,
        height: `clamp(10px, calc(${fluidWidthVar} * 0.17), 22px)`,
      }
    : undefined;
  const fluidCenterEmblemStyle: React.CSSProperties | undefined = isFluidSize
    ? {
        width: LARGE_EMBLEM_APPEARANCES.has(appearance)
          ? `clamp(32px, calc(${fluidWidthVar} * 0.56), 74px)`
          : `clamp(28px, calc(${fluidWidthVar} * 0.48), 64px)`,
        height: LARGE_EMBLEM_APPEARANCES.has(appearance)
          ? `clamp(32px, calc(${fluidWidthVar} * 0.56), 74px)`
          : `clamp(28px, calc(${fluidWidthVar} * 0.48), 64px)`,
      }
    : undefined;

  const badgeHtml =
    isBonus || isPenalty ? (
      <div className="absolute bottom-1 sm:bottom-1.5 left-1/2 -translate-x-1/2 z-20 pointer-events-none">
        <span
          style={
            isFluidSize
              ? { fontSize: `clamp(9px, calc(${fluidWidthVar} * 0.13), 14px)` }
              : undefined
          }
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
          background: cardBackground,
          backgroundClip: 'padding-box',
          border: cardBorder,
          ...style,
        }}
        className={`block relative overflow-hidden card-shadow ${SIZE_CLASSES[size]} ${highlightClass} ${interactiveClass} ${className}`}
      >
        {isFullBleedZero ? (
          <>
            <img
              src={portraitSrc}
              alt={tooltip}
              draggable={false}
              className="absolute inset-0 w-full h-full object-cover object-center pointer-events-none"
            />
            {isTrump && (
              <div
                className="absolute inset-0 pointer-events-none z-10"
                style={{ background: TRUMP_FULLBLEED_WASH[card.suit] }}
              />
            )}
            <div
              className="absolute inset-1 sm:inset-1.5 rounded-lg pointer-events-none z-10"
              style={{
                border: isTrump
                  ? '1px solid rgba(255, 250, 240, 0.78)'
                  : '1px solid rgba(253, 248, 236, 0.48)',
              }}
            />
          </>
        ) : (
          <>
            {/* Delicate inner vintage hairline border */}
            <div
              className="absolute inset-1 sm:inset-1.5 rounded-lg pointer-events-none z-10"
              style={{ border: innerHairlineBorder }}
            />
            {isTraditional ? (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <svg
                  viewBox="0 0 80 112"
                  className="absolute inset-0 w-full h-full pointer-events-none"
                  fill="none"
                  aria-hidden="true"
                >
                  <rect
                    x="6"
                    y="6"
                    width="68"
                    height="100"
                    rx="8"
                    stroke={palette.main}
                    strokeWidth="1.2"
                    strokeDasharray="3 2"
                    opacity="0.45"
                  />
                  <circle
                    cx="40"
                    cy="54"
                    r="24"
                    fill={palette.main}
                    opacity="0.09"
                    stroke={palette.main}
                    strokeWidth="1.2"
                    strokeOpacity="0.35"
                  />
                  <path
                    d="M27 24 L33 17 L40 22 L47 17 L53 24 Z"
                    fill={palette.main}
                    opacity="0.85"
                  />
                </svg>
                <div className="relative z-10 -mt-1" style={fluidCenterEmblemStyle}>
                  <SuitEmblem
                    suit={card.suit}
                    appearance="traditional"
                    className={
                      isFluidSize
                        ? 'w-full h-full'
                        : size === 'sm'
                          ? 'w-8 h-8 sm:w-9 sm:h-9'
                          : 'w-9 h-9 sm:w-10 sm:h-10'
                    }
                  />
                </div>
              </div>
            ) : (
              /* Transparent hand-drawn portrait */
              <img
                src={portraitSrc}
                alt={tooltip}
                draggable={false}
                className="absolute inset-1.5 sm:inset-2 w-[calc(100%-12px)] sm:w-[calc(100%-16px)] h-[calc(100%-12px)] sm:h-[calc(100%-16px)] object-contain object-center pointer-events-none"
              />
            )}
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
        backgroundClip: 'padding-box',
        border: cardBorder,
        color: palette.dark,
        fontFamily: numberFontFamily,
        ...style,
      }}
      className={`block relative overflow-hidden card-shadow ${SIZE_CLASSES[size]} ${highlightClass} ${interactiveClass} ${className}`}
    >
      {/* Inner vintage hairline frame */}
      <div
        className="absolute inset-1 sm:inset-1.5 rounded-lg pointer-events-none"
        style={{ border: innerHairlineBorder }}
      />

      {/* Top-left index */}
      <div className="absolute top-1.5 left-1.5 sm:top-2 sm:left-2 flex flex-col items-center leading-none z-10">
        <span
          style={{
            ...pokemonDigitStyle,
            ...(fluidDigitFontSize ? { fontSize: fluidDigitFontSize } : {}),
          }}
          className={
            isPokemon
              ? 'font-normal leading-none'
              : isHighContrast
                ? 'font-extrabold leading-none'
                : 'font-bold leading-none'
          }
        >
          {card.rank}
        </span>
        <span style={fluidCornerEmblemStyle} className="inline-flex items-center justify-center mt-0.5">
          <SuitEmblem
            suit={card.suit}
            appearance={appearance}
            className={
              isFluidSize
                ? 'w-full h-full'
                : size === 'sm'
                  ? 'w-2.5 h-2.5 sm:w-3 sm:h-3'
                  : 'w-3 h-3 sm:w-3.5 sm:h-3.5'
            }
          />
        </span>
      </div>

      {/* Dead-center suit emblem — NEVER shifts */}
      <div
        style={fluidCenterEmblemStyle}
        className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none flex items-center justify-center"
      >
        <SuitEmblem
          suit={card.suit}
          appearance={appearance}
          className={
            isFluidSize
              ? 'w-full h-full'
              : LARGE_EMBLEM_APPEARANCES.has(appearance)
                ? size === 'sm'
                  ? 'w-8 h-8 sm:w-9 sm:h-9'
                  : 'w-9 h-9 sm:w-10 sm:h-10'
                : size === 'sm'
                  ? 'w-7 h-7 sm:w-8 sm:h-8'
                  : 'w-8 h-8 sm:w-9 sm:h-9'
          }
        />
      </div>

      {badgeHtml}

      {/* Bottom-right index */}
      <div className="absolute bottom-1.5 right-1.5 sm:bottom-2 sm:right-2 flex flex-col items-center leading-none rotate-180 z-10">
        <span
          style={{
            ...pokemonDigitStyle,
            ...(fluidDigitFontSize ? { fontSize: fluidDigitFontSize } : {}),
          }}
          className={
            isPokemon
              ? 'font-normal leading-none'
              : isHighContrast
                ? 'font-extrabold leading-none'
                : 'font-bold leading-none'
          }
        >
          {card.rank}
        </span>
        <span style={fluidCornerEmblemStyle} className="inline-flex items-center justify-center mt-0.5">
          <SuitEmblem
            suit={card.suit}
            appearance={appearance}
            className={
              isFluidSize
                ? 'w-full h-full'
                : size === 'sm'
                  ? 'w-2.5 h-2.5 sm:w-3 sm:h-3'
                  : 'w-3 h-3 sm:w-3.5 sm:h-3.5'
            }
          />
        </span>
      </div>
    </button>
  );
};
