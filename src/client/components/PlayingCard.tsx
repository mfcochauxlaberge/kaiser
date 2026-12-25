import React from 'react';
import { type Card, SUIT_SYMBOLS } from '../../shared/types';

interface PlayingCardProps {
  card: Card;
  size?: 'xs' | 'sm' | 'md' | 'fan';
  playable?: boolean;
  disabled?: boolean;
  highlighted?: boolean;
  className?: string;
  style?: React.CSSProperties;
  onClick?: () => void;
}

const SIZE_CLASSES = {
  xs: 'w-9 h-12 rounded-md text-[10px] p-1',
  sm: 'w-[54px] h-[78px] sm:w-[68px] sm:h-[96px] rounded-xl text-xs p-1.5',
  md: 'w-[60px] h-[86px] sm:w-[74px] sm:h-[106px] rounded-xl text-sm p-1.5',
  fan: 'w-[58px] h-[86px] sm:w-[82px] sm:h-[118px] rounded-xl sm:rounded-2xl text-xs sm:text-sm p-1 sm:p-2',
};

export const PlayingCard: React.FC<PlayingCardProps> = ({
  card,
  size = 'fan',
  playable = false,
  disabled = false,
  highlighted = false,
  className = '',
  style,
  onClick,
}) => {
  const isRed = card.suit === 'H' || card.suit === 'D';
  const symbol = SUIT_SYMBOLS[card.suit];
  const isFiveHearts = card.id === '5H';
  const isThreeSpades = card.id === '3S';

  const colorClass = isRed ? 'text-rose-600' : 'text-stone-800';

  const interactiveClass = playable
    ? 'cursor-pointer hover:-translate-y-4 hover:shadow-lg hover:ring-2 hover:ring-teal-500 transition-all duration-150'
    : disabled
      ? 'opacity-45 saturate-50 cursor-not-allowed pointer-events-none select-none'
      : 'select-none';

  const borderClass = highlighted
    ? 'ring-2 ring-amber-500 border-amber-400 shadow-amber-300/60'
    : isFiveHearts
      ? 'ring-2 ring-rose-400/80 border-rose-200'
      : isThreeSpades
        ? 'ring-2 ring-indigo-400/80 border-indigo-200'
        : 'border border-stone-300';

  if (size === 'xs') {
    return (
      <div
        style={style}
        title={`${card.rank}${symbol}`}
        className={`inline-flex flex-col items-center justify-center bg-white border ${borderClass} ${SIZE_CLASSES.xs} ${colorClass} font-bold shadow-xs shrink-0 ${className}`}
      >
        <span className="leading-none">{card.rank}</span>
        <span className="text-xs leading-none mt-0.5">{symbol}</span>
      </div>
    );
  }

  return (
    <button
      type="button"
      disabled={!playable}
      aria-disabled={!playable}
      onClick={playable ? onClick : undefined}
      style={style}
      title={
        isFiveHearts
          ? '5 de Cœur (+5 points)'
          : isThreeSpades
            ? '3 de Pique (-3 points)'
            : `${card.rank}${symbol}`
      }
      className={`relative flex flex-col justify-between bg-gradient-to-br from-white via-[#fffdf9] to-stone-50 card-shadow ${SIZE_CLASSES[size]} ${borderClass} ${interactiveClass} ${colorClass} ${className}`}
    >
      {/* Top-left index */}
      <div className="flex flex-col items-center leading-none self-start font-extrabold">
        <span className={size === 'sm' ? 'text-[11px] sm:text-xs' : 'text-xs sm:text-sm'}>
          {card.rank}
        </span>
        <span className={size === 'sm' ? 'text-[11px] sm:text-xs' : 'text-xs sm:text-sm'}>
          {symbol}
        </span>
      </div>

      {/* Center pip */}
      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
        <span
          className={
            size === 'sm'
              ? 'text-xl sm:text-2xl'
              : size === 'md'
                ? 'text-2xl sm:text-3xl'
                : 'text-2xl sm:text-4xl'
          }
        >
          {symbol}
        </span>
        {isFiveHearts && (
          <span className="mt-0.5 rounded-full bg-rose-500 px-1.5 py-0.5 text-[9px] font-extrabold tracking-wide text-white shadow-xs">
            +5
          </span>
        )}
        {isThreeSpades && (
          <span className="mt-0.5 rounded-full bg-indigo-700 px-1.5 py-0.5 text-[9px] font-extrabold tracking-wide text-amber-200 shadow-xs">
            -3
          </span>
        )}
      </div>

      {/* Bottom-right index */}
      <div className="flex flex-col items-center leading-none self-end rotate-180 font-extrabold">
        <span className={size === 'sm' ? 'text-[11px] sm:text-xs' : 'text-xs sm:text-sm'}>
          {card.rank}
        </span>
        <span className={size === 'sm' ? 'text-[11px] sm:text-xs' : 'text-xs sm:text-sm'}>
          {symbol}
        </span>
      </div>
    </button>
  );
};
