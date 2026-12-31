import React from 'react';
import type { TableStyle } from '../../shared/types';

export interface TableStyleOption {
  id: TableStyle;
  title: string;
  subtitle: string;
  isDefault?: boolean;
}

export const TABLE_STYLE_OPTIONS: TableStyleOption[] = [
  {
    id: 'classic',
    title: 'Classique',
    subtitle: 'Tapis sauge pâle lumineux avec bordure sable chaleureuse.',
    isDefault: true,
  },
  {
    id: 'teal',
    title: 'Sarcelle moderne',
    subtitle: 'Surface sarcelle mat au style vectoriel épuré avec anneau central minimaliste.',
  },
  {
    id: 'watercolor',
    title: 'Aquarelle botanique',
    subtitle: 'Lavis sauge aérien, bordure bois illustrée et délicats feuillages dessinés.',
  },
  {
    id: 'slate',
    title: 'Ardoise & Ocre',
    subtitle: 'Tapis bleu-ardoise doux encadré de terre cuite et motifs géométriques crème.',
  },
  {
    id: 'forest',
    title: 'Clairière illustrée',
    subtitle: 'Vert forêt mat chaleureux, filet doré aux coins et rose des vents discrète.',
  },
  {
    id: 'hockey-retro',
    title: 'Aréna rétro',
    subtitle: "Glace bleu-ardoise vintage, bandes bois caramel et emblème feuille d'érable au centre.",
  },
];

export function getTabletopSurfaceClass(
  style: TableStyle = 'classic',
  compact = false
): string {
  const borderWidth = compact ? 'border-[3px]' : 'border-[6px]';
  switch (style) {
    case 'teal':
      return `table-style-teal ${borderWidth} border-[#d4b082]`;
    case 'watercolor':
      return `table-style-watercolor ${borderWidth} border-[#d3a774]`;
    case 'slate':
      return `table-style-slate ${borderWidth} border-[#c88856]`;
    case 'forest':
      return `table-style-forest ${borderWidth} border-[#c79968]`;
    case 'hockey-retro':
      return `table-style-hockey-retro ${borderWidth} border-[#c5925d]`;
    case 'classic':
    default:
      return `friendly-table ${borderWidth} border-[#c9a982]`;
  }
}

interface TabletopDecorProps {
  style?: TableStyle;
  compact?: boolean;
  /**
   * 'all' renders both the outer frame/corners and the centered medallion (used in previews).
   * 'frame' renders only borders, corners, and full-table lines on the tabletop shell.
   * 'center' renders only the center circle/medallion & mid-axis creases inside the play zone.
   */
  layer?: 'all' | 'frame' | 'center';
  /** Expand horizontally past the tabletop's inner padding so % X-coordinates match the 'frame' layer. */
  bleedX?: boolean;
}

const WatercolorCornerSprig: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    viewBox="0 0 88 88"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    {/* Curved corner stem */}
    <path
      d="M12 72 C12 40, 14 24, 24 18 C34 12, 50 12, 76 12"
      stroke="#587453"
      strokeWidth="1.6"
      strokeLinecap="round"
    />
    {/* Delicate leaves along horizontal branch */}
    <path
      d="M36 14 C38 7, 46 6, 49 12 C45 16, 39 16, 36 14 Z"
      fill="#80a177"
      fillOpacity="0.45"
      stroke="#587453"
      strokeWidth="1.2"
    />
    <path
      d="M48 13 C52 19, 60 20, 63 14 C58 11, 52 11, 48 13 Z"
      fill="#80a177"
      fillOpacity="0.4"
      stroke="#587453"
      strokeWidth="1.2"
    />
    <path
      d="M62 12 C66 6, 73 7, 76 12 C71 16, 66 16, 62 12 Z"
      fill="#80a177"
      fillOpacity="0.45"
      stroke="#587453"
      strokeWidth="1.2"
    />
    {/* Delicate leaves along vertical branch */}
    <path
      d="M14 34 C7 36, 6 44, 12 47 C16 43, 16 37, 14 34 Z"
      fill="#80a177"
      fillOpacity="0.45"
      stroke="#587453"
      strokeWidth="1.2"
    />
    <path
      d="M13 46 C19 50, 20 58, 14 61 C11 56, 11 50, 13 46 Z"
      fill="#80a177"
      fillOpacity="0.4"
      stroke="#587453"
      strokeWidth="1.2"
    />
    <path
      d="M12 60 C6 64, 7 71, 12 74 C16 69, 16 64, 12 60 Z"
      fill="#80a177"
      fillOpacity="0.45"
      stroke="#587453"
      strokeWidth="1.2"
    />
    {/* Inner corner accent twig + tiny clover buds */}
    <path
      d="M18 22 C24 26, 28 30, 32 35"
      stroke="#587453"
      strokeWidth="1.2"
      strokeLinecap="round"
    />
    <circle cx="29" cy="25" r="2.2" fill="#9ab88f" stroke="#587453" strokeWidth="1" />
    <circle cx="24" cy="31" r="2" fill="#9ab88f" stroke="#587453" strokeWidth="1" />
    <circle cx="34" cy="36" r="1.8" fill="#c7b57c" stroke="#587453" strokeWidth="0.9" />
  </svg>
);

const SlateCornerOrnament: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    {/* Notched geometric corner lines */}
    <path
      d="M6 62 L6 22 L22 6 L62 6"
      stroke="#e7d3b3"
      strokeWidth="1.8"
      strokeLinecap="square"
    />
    <path
      d="M12 62 L12 25 L25 12 L62 12"
      stroke="#e7d3b3"
      strokeWidth="1.1"
      strokeOpacity="0.65"
    />
    {/* Stylized corner diamond arrow */}
    <path
      d="M6 6 L16 6 L11 11 L6 16 Z"
      fill="#e7d3b3"
      fillOpacity="0.72"
    />
  </svg>
);

const ForestCornerFiligree: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    viewBox="0 0 72 72"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    {/* Double vintage border corner with stepped filigree */}
    <path
      d="M8 70 L8 22 L16 22 L22 16 L22 8 L70 8"
      stroke="#e5d3a7"
      strokeWidth="1.5"
      strokeLinecap="square"
    />
    <path
      d="M14 70 L14 27 L27 14 L70 14"
      stroke="#e5d3a7"
      strokeWidth="1"
      strokeOpacity="0.7"
    />
    {/* Corner diamond jewel */}
    <polygon
      points="12,12 18,15 15,21 9,18"
      transform="rotate(-15 13 16)"
      fill="#e5d3a7"
      fillOpacity="0.35"
      stroke="#e5d3a7"
      strokeWidth="1.1"
    />
    <circle cx="8" cy="8" r="2.2" fill="#e5d3a7" fillOpacity="0.78" />
  </svg>
);

const RetroFaceoffCircle: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    viewBox="0 0 100 100"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    {/* Outer face-off ring */}
    <circle cx="50" cy="50" r="38" stroke="#a7d2e8" strokeWidth="1.7" />
    {/* Top & bottom hash marks */}
    <line x1="44" y1="7" x2="44" y2="12.5" stroke="#a7d2e8" strokeWidth="1.7" strokeLinecap="round" />
    <line x1="56" y1="7" x2="56" y2="12.5" stroke="#a7d2e8" strokeWidth="1.7" strokeLinecap="round" />
    <line x1="44" y1="87.5" x2="44" y2="93" stroke="#a7d2e8" strokeWidth="1.7" strokeLinecap="round" />
    <line x1="56" y1="87.5" x2="56" y2="93" stroke="#a7d2e8" strokeWidth="1.7" strokeLinecap="round" />
    {/* Center face-off dot */}
    <circle cx="50" cy="50" r="3.4" fill="#a7d2e8" fillOpacity="0.85" />
    {/* 4 inner L-brackets */}
    <path d="M36 45 H44 V38" stroke="#a7d2e8" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M64 45 H56 V38" stroke="#a7d2e8" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M36 55 H44 V62" stroke="#a7d2e8" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M64 55 H56 V62" stroke="#a7d2e8" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const TabletopDecor: React.FC<TabletopDecorProps> = ({
  style = 'classic',
  compact = false,
  layer = 'all',
  bleedX = false,
}) => {
  if (style === 'classic') {
    return null;
  }

  const showFrame = layer === 'all' || layer === 'frame';
  const showCenter = layer === 'all' || layer === 'center';
  const wrapperPosition = bleedX
    ? 'absolute inset-y-0 -left-1.5 -right-1.5 sm:-left-4 sm:-right-4'
    : 'absolute inset-0';
  const overflowClass = layer === 'center' ? 'overflow-visible' : 'overflow-hidden';

  if (style === 'teal') {
    return (
      <div
        className={`${wrapperPosition} pointer-events-none z-0 ${overflowClass} select-none`}
        aria-hidden="true"
      >
        {/* Crisp cream inner hairline frame */}
        {showFrame && (
          <div
            className={`absolute border border-[#ebe0cc]/45 ${
              compact ? 'inset-1.5 rounded-[10px]' : 'inset-3 sm:inset-4 rounded-[1.35rem]'
            }`}
          />
        )}

        {/* Centered clean geometric ring + 4 cardinal ticks */}
        {showCenter && (
          <div className="absolute inset-0 flex items-center justify-center">
            <svg
              viewBox="0 0 260 260"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              className={
                compact
                  ? 'w-[72%] max-w-[92px] max-h-[82%] aspect-square opacity-70'
                  : 'w-[72%] max-w-[350px] max-h-[92%] aspect-square opacity-55'
              }
            >
              <circle cx="130" cy="130" r="100" stroke="#ebe0cc" strokeWidth="1.5" />
              <line x1="130" y1="14" x2="130" y2="38" stroke="#ebe0cc" strokeWidth="1.5" strokeLinecap="round" />
              <line x1="130" y1="222" x2="130" y2="246" stroke="#ebe0cc" strokeWidth="1.5" strokeLinecap="round" />
              <line x1="14" y1="130" x2="38" y2="130" stroke="#ebe0cc" strokeWidth="1.5" strokeLinecap="round" />
              <line x1="222" y1="130" x2="246" y2="130" stroke="#ebe0cc" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </div>
        )}
      </div>
    );
  }

  if (style === 'watercolor') {
    const cornerSize = compact ? 'w-7 h-7' : 'w-16 h-16 sm:w-24 sm:h-24';
    const cornerOffset = compact ? 'inset-1' : 'inset-2.5 sm:inset-3.5';

    return (
      <div
        className={`${wrapperPosition} pointer-events-none z-0 ${overflowClass} select-none`}
        aria-hidden="true"
      >
        {showFrame && (
          <>
            {/* Subtle watercolor ink inner margin */}
            <div
              className={`absolute border border-[#617e5a]/25 ${
                compact ? 'inset-1.5 rounded-[10px]' : 'inset-3 sm:inset-4 rounded-[1.35rem]'
              }`}
            />

            {/* 4 hand-drawn botanical corner flourishes */}
            <div className={`absolute ${cornerOffset}`}>
              <WatercolorCornerSprig className={`absolute top-0 left-0 ${cornerSize} opacity-75`} />
              <WatercolorCornerSprig
                className={`absolute top-0 right-0 ${cornerSize} opacity-75 -scale-x-100`}
              />
              <WatercolorCornerSprig
                className={`absolute bottom-0 left-0 ${cornerSize} opacity-75 -scale-y-100`}
              />
              <WatercolorCornerSprig
                className={`absolute bottom-0 right-0 ${cornerSize} opacity-75 -scale-x-100 -scale-y-100`}
              />
            </div>
          </>
        )}

        {/* Centered soft botanical wreath */}
        {showCenter && (
          <div className="absolute inset-0 flex items-center justify-center">
            <svg
              viewBox="0 0 280 280"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              className={
                compact
                  ? 'w-[76%] max-w-[98px] max-h-[84%] aspect-square opacity-65'
                  : 'w-[76%] max-w-[375px] max-h-[96%] aspect-square opacity-50'
              }
            >
              <circle
                cx="140"
                cy="140"
                r="112"
                stroke="#5c7a56"
                strokeWidth="1.25"
                strokeOpacity="0.65"
              />
              <circle
                cx="140"
                cy="140"
                r="107"
                stroke="#6c8b64"
                strokeWidth="0.9"
                strokeDasharray="6 9"
                strokeOpacity="0.55"
              />
              {Array.from({ length: 16 }).map((_, i) => {
                const angle = i * 22.5;
                const isClover = i % 4 === 0;
                return (
                  <g key={angle} transform={`rotate(${angle} 140 140)`}>
                    {isClover ? (
                      <g transform="translate(140, 28)">
                        <circle cx="-3.5" cy="-2" r="3.4" fill="#88ab7d" fillOpacity="0.55" stroke="#587453" strokeWidth="0.9" />
                        <circle cx="3.5" cy="-2" r="3.4" fill="#88ab7d" fillOpacity="0.55" stroke="#587453" strokeWidth="0.9" />
                        <circle cx="0" cy="3.2" r="3.4" fill="#88ab7d" fillOpacity="0.55" stroke="#587453" strokeWidth="0.9" />
                        <circle cx="0" cy="0" r="1.4" fill="#d9c68d" />
                      </g>
                    ) : (
                      <g transform="translate(140, 28)">
                        <path
                          d="M-8 1 C-4 -6, 3 -6, 7 -1 C3 4, -4 4, -8 1 Z"
                          fill="#84a67a"
                          fillOpacity="0.45"
                          stroke="#587453"
                          strokeWidth="0.9"
                        />
                        <path
                          d="M2 3 C6 8, 12 8, 14 2 C10 -1, 5 0, 2 3 Z"
                          fill="#97b78d"
                          fillOpacity="0.38"
                          stroke="#587453"
                          strokeWidth="0.85"
                        />
                      </g>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
        )}
      </div>
    );
  }

  if (style === 'slate') {
    const cornerSize = compact ? 'w-6 h-6' : 'w-16 h-16';
    const pad = compact ? 'inset-1.5' : 'inset-3 sm:inset-4';

    return (
      <div
        className={`${wrapperPosition} pointer-events-none z-0 ${overflowClass} select-none`}
        aria-hidden="true"
      >
        {/* Geometric framed edges + notched corners */}
        {showFrame && (
          <div className={`absolute ${pad} opacity-65`}>
            {/* Straight connecting inner frame lines (1px = 1 viewBox unit at w-16) */}
            <div
              className="absolute top-[5.5px] left-[61px] right-[61px] h-[1.5px] bg-[#e7d3b3]"
              style={compact ? { top: 2, left: 22, right: 22, height: 1 } : undefined}
            />
            <div
              className="absolute bottom-[5.5px] left-[61px] right-[61px] h-[1.5px] bg-[#e7d3b3]"
              style={compact ? { bottom: 2, left: 22, right: 22, height: 1 } : undefined}
            />
            <div
              className="absolute left-[5.5px] top-[61px] bottom-[61px] w-[1.5px] bg-[#e7d3b3]"
              style={compact ? { left: 2, top: 22, bottom: 22, width: 1 } : undefined}
            />
            <div
              className="absolute right-[5.5px] top-[61px] bottom-[61px] w-[1.5px] bg-[#e7d3b3]"
              style={compact ? { right: 2, top: 22, bottom: 22, width: 1 } : undefined}
            />
            {!compact && (
              <>
                <div className="absolute top-[11.5px] left-[61px] right-[61px] h-px bg-[#e7d3b3]/65" />
                <div className="absolute bottom-[11.5px] left-[61px] right-[61px] h-px bg-[#e7d3b3]/65" />
                <div className="absolute left-[11.5px] top-[61px] bottom-[61px] w-px bg-[#e7d3b3]/65" />
                <div className="absolute right-[11.5px] top-[61px] bottom-[61px] w-px bg-[#e7d3b3]/65" />
              </>
            )}

            <SlateCornerOrnament className={`absolute top-0 left-0 ${cornerSize}`} />
            <SlateCornerOrnament className={`absolute top-0 right-0 ${cornerSize} -scale-x-100`} />
            <SlateCornerOrnament className={`absolute bottom-0 left-0 ${cornerSize} -scale-y-100`} />
            <SlateCornerOrnament
              className={`absolute bottom-0 right-0 ${cornerSize} -scale-x-100 -scale-y-100`}
            />
          </div>
        )}

        {/* Centered clean ring + nested diamond emblem */}
        {showCenter && (
          <div className="absolute inset-0 flex items-center justify-center">
            <svg
              viewBox="0 0 260 260"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              className={
                compact
                  ? 'w-[66%] max-w-[88px] max-h-[80%] aspect-square opacity-75'
                  : 'w-[68%] max-w-[330px] max-h-[90%] aspect-square opacity-55'
              }
            >
              <circle cx="130" cy="130" r="96" stroke="#e7d3b3" strokeWidth="1.5" />
              <circle cx="130" cy="130" r="24" stroke="#e7d3b3" strokeWidth="1.3" strokeOpacity="0.8" />
              <rect
                x="113"
                y="113"
                width="34"
                height="34"
                transform="rotate(45 130 130)"
                stroke="#e7d3b3"
                strokeWidth="1.5"
              />
              <rect
                x="120"
                y="120"
                width="20"
                height="20"
                transform="rotate(45 130 130)"
                stroke="#e7d3b3"
                strokeWidth="1.2"
                strokeOpacity="0.75"
              />
            </svg>
          </div>
        )}
      </div>
    );
  }

  if (style === 'hockey-retro') {
    const faceoffSize = compact ? 'w-7 h-7' : 'w-20 h-20 sm:w-32 sm:h-32 md:w-36 md:h-36';
    const creaseSize = compact ? 'w-2.5 h-5' : 'w-6 h-12 sm:w-8 sm:h-16';
    const dotSize = compact ? 'w-1 h-1' : 'w-2.5 h-2.5';

    return (
      <div
        className={`${wrapperPosition} pointer-events-none z-0 ${overflowClass} select-none`}
        aria-hidden="true"
      >
        {showFrame && (
          <>
            {/* Subtle top-to-bottom vintage red center line */}
            <div
              className={`absolute top-0 bottom-0 left-1/2 -translate-x-1/2 bg-[#d86c6c]/45 ${
                compact ? 'w-[1.5px]' : 'w-[3px]'
              }`}
            />

            {/* Two icy sky-blue zone lines */}
            <div
              className={`absolute top-0 bottom-0 left-[33%] bg-[#9bcbe4]/50 ${
                compact ? 'w-[1.5px]' : 'w-[3.5px]'
              }`}
            />
            <div
              className={`absolute top-0 bottom-0 right-[33%] bg-[#9bcbe4]/50 ${
                compact ? 'w-[1.5px]' : 'w-[3.5px]'
              }`}
            />

            {/* Left & right red goal lines */}
            <div
              className={`absolute top-0 bottom-0 left-[8.5%] bg-[#d86c6c]/40 ${
                compact ? 'w-px' : 'w-[2px]'
              }`}
            />
            <div
              className={`absolute top-0 bottom-0 right-[8.5%] bg-[#d86c6c]/40 ${
                compact ? 'w-px' : 'w-[2px]'
              }`}
            />

            {/* 4 End-zone face-off circles */}
            <RetroFaceoffCircle
              className={`absolute top-[11%] left-[12.5%] opacity-50 ${faceoffSize} ${
                compact ? '' : 'hidden sm:block'
              }`}
            />
            <RetroFaceoffCircle
              className={`absolute bottom-[11%] left-[12.5%] opacity-50 ${faceoffSize} ${
                compact ? '' : 'hidden sm:block'
              }`}
            />
            <RetroFaceoffCircle
              className={`absolute top-[11%] right-[12.5%] opacity-50 ${faceoffSize} ${
                compact ? '' : 'hidden sm:block'
              }`}
            />
            <RetroFaceoffCircle
              className={`absolute bottom-[11%] right-[12.5%] opacity-50 ${faceoffSize} ${
                compact ? '' : 'hidden sm:block'
              }`}
            />
          </>
        )}

        {showCenter && (
          <>
            {/* Left & right goal creases aligned with center play axis */}
            <svg
              viewBox="0 0 28 60"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              className={`absolute left-[8.5%] top-1/2 -translate-y-1/2 ${creaseSize}`}
            >
              <path
                d="M1 8 H10 C20 8 26 18 26 30 C26 42 20 52 10 52 H1 Z"
                fill="#9fd0e8"
                fillOpacity="0.42"
                stroke="#d86c6c"
                strokeWidth="2"
                strokeOpacity="0.65"
              />
            </svg>
            <svg
              viewBox="0 0 28 60"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              className={`absolute right-[8.5%] top-1/2 -translate-y-1/2 -scale-x-100 ${creaseSize}`}
            >
              <path
                d="M1 8 H10 C20 8 26 18 26 30 C26 42 20 52 10 52 H1 Z"
                fill="#9fd0e8"
                fillOpacity="0.42"
                stroke="#d86c6c"
                strokeWidth="2"
                strokeOpacity="0.65"
              />
            </svg>

            {/* 4 Neutral-zone face-off dots framing the center face-off circle */}
            <div
              className={`absolute top-[20%] left-[37.5%] rounded-full bg-[#d86c6c]/60 ${dotSize}`}
            />
            <div
              className={`absolute bottom-[20%] left-[37.5%] rounded-full bg-[#d86c6c]/60 ${dotSize}`}
            />
            <div
              className={`absolute top-[20%] right-[37.5%] rounded-full bg-[#d86c6c]/60 ${dotSize}`}
            />
            <div
              className={`absolute bottom-[20%] right-[37.5%] rounded-full bg-[#d86c6c]/60 ${dotSize}`}
            />

            {/* Center face-off circle + vintage maple leaf KAISER emblem */}
            <div className="absolute inset-0 flex items-center justify-center">
              <svg
                viewBox="0 0 240 240"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                className={
                  compact
                    ? 'w-[46%] max-w-[68px] max-h-[76%] aspect-square'
                    : 'w-[58%] max-w-[270px] max-h-[82%] aspect-square'
                }
              >
                {/* Subtle ice disc fill so center red line softens inside emblem */}
                <circle cx="120" cy="120" r="96" fill="#527a90" fillOpacity="0.45" />
                {/* Center crimson face-off circle */}
                <circle
                  cx="120"
                  cy="120"
                  r="96"
                  stroke="#d86c6c"
                  strokeWidth="2.8"
                  strokeOpacity="0.65"
                />
                <circle
                  cx="120"
                  cy="120"
                  r="86"
                  stroke="#b7d9eb"
                  strokeWidth="1"
                  strokeOpacity="0.28"
                />
                {/* Stylized vintage maple leaf silhouette */}
                <path
                  d="M120 44 L131 74 L145 67 L139 95 L164 82 L159 97 L179 98 L161 118 L168 128 L136 136 L138 151 L124 146 L124 184 L116 184 L116 146 L102 151 L104 136 L72 128 L79 118 L61 98 L81 97 L76 82 L101 95 L95 67 L109 74 Z"
                  fill="#dcecf4"
                  fillOpacity="0.2"
                  stroke="#dcecf4"
                  strokeWidth="1.6"
                  strokeOpacity="0.34"
                  strokeLinejoin="round"
                />
                {!compact && (
                  <text
                    x="120"
                    y="129"
                    textAnchor="middle"
                    fill="#edf5f9"
                    fillOpacity="0.44"
                    stroke="#39586b"
                    strokeWidth="2.5"
                    strokeOpacity="0.35"
                    paintOrder="stroke"
                    fontFamily="Fraunces, Georgia, serif"
                    fontWeight="800"
                    fontSize="28"
                    letterSpacing="3"
                  >
                    KAISER
                  </text>
                )}
              </svg>
            </div>
          </>
        )}
      </div>
    );
  }

  // style === 'forest'
  const cornerSize = compact ? 'w-6 h-6' : 'w-[72px] h-[72px]';
  const pad = compact ? 'inset-1.5' : 'inset-3 sm:inset-4';

  return (
    <div
      className={`${wrapperPosition} pointer-events-none z-0 ${overflowClass} select-none`}
      aria-hidden="true"
    >
      {/* Double pale-gold corner filigree frame (1px = 1 viewBox unit at 72px) */}
      {showFrame && (
        <div className={`absolute ${pad} opacity-65`}>
          <div
            className="absolute top-[7.25px] left-[69px] right-[69px] h-[1.5px] bg-[#e5d3a7]"
            style={compact ? { top: 2.5, left: 22, right: 22, height: 1 } : undefined}
          />
          <div
            className="absolute bottom-[7.25px] left-[69px] right-[69px] h-[1.5px] bg-[#e5d3a7]"
            style={compact ? { bottom: 2.5, left: 22, right: 22, height: 1 } : undefined}
          />
          <div
            className="absolute left-[7.25px] top-[69px] bottom-[69px] w-[1.5px] bg-[#e5d3a7]"
            style={compact ? { left: 2.5, top: 22, bottom: 22, width: 1 } : undefined}
          />
          <div
            className="absolute right-[7.25px] top-[69px] bottom-[69px] w-[1.5px] bg-[#e5d3a7]"
            style={compact ? { right: 2.5, top: 22, bottom: 22, width: 1 } : undefined}
          />

          {!compact && (
            <>
              <div className="absolute top-[13.5px] left-[69px] right-[69px] h-px bg-[#e5d3a7]/70" />
              <div className="absolute bottom-[13.5px] left-[69px] right-[69px] h-px bg-[#e5d3a7]/70" />
              <div className="absolute left-[13.5px] top-[69px] bottom-[69px] w-px bg-[#e5d3a7]/70" />
              <div className="absolute right-[13.5px] top-[69px] bottom-[69px] w-px bg-[#e5d3a7]/70" />
            </>
          )}

          <ForestCornerFiligree className={`absolute top-0 left-0 ${cornerSize}`} />
          <ForestCornerFiligree className={`absolute top-0 right-0 ${cornerSize} -scale-x-100`} />
          <ForestCornerFiligree className={`absolute bottom-0 left-0 ${cornerSize} -scale-y-100`} />
          <ForestCornerFiligree
            className={`absolute bottom-0 right-0 ${cornerSize} -scale-x-100 -scale-y-100`}
          />
        </div>
      )}

      {/* Subtle centered 8-point compass rose medallion */}
      {showCenter && (
        <div className="absolute inset-0 flex items-center justify-center">
          <svg
            viewBox="0 0 260 260"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className={
              compact
                ? 'w-[70%] max-w-[92px] max-h-[82%] aspect-square opacity-30'
                : 'w-[66%] max-w-[330px] max-h-[90%] aspect-square opacity-22'
            }
          >
            <circle cx="130" cy="130" r="88" stroke="#e5d3a7" strokeWidth="1.6" />
            <circle cx="130" cy="130" r="76" stroke="#e5d3a7" strokeWidth="1" strokeDasharray="3 5" />
            {/* 4 diagonal compass points */}
            {[45, 135, 225, 315].map((rot) => (
              <polygon
                key={rot}
                points="130,34 140,118 130,130 120,118"
                transform={`rotate(${rot} 130 130)`}
                fill="#e5d3a7"
                fillOpacity="0.35"
                stroke="#e5d3a7"
                strokeWidth="1"
              />
            ))}
            {/* 4 cardinal compass points */}
            {[0, 90, 180, 270].map((rot) => (
              <polygon
                key={rot}
                points="130,16 143,114 130,130 117,114"
                transform={`rotate(${rot} 130 130)`}
                fill="#e5d3a7"
                fillOpacity="0.55"
                stroke="#e5d3a7"
                strokeWidth="1.2"
              />
            ))}
            <circle cx="130" cy="130" r="24" fill="#325943" stroke="#e5d3a7" strokeWidth="1.8" />
            <circle cx="130" cy="130" r="14" stroke="#e5d3a7" strokeWidth="1.2" />
          </svg>
        </div>
      )}
    </div>
  );
};
