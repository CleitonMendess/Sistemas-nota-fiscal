'use client';

interface LogoIconProps {
  className?: string;
  /** Cor do contorno do documento (default: currentColor — herda do contexto). */
  stroke?: string;
  /** Cor da cruz médica (accent). */
  accent?: string;
}

/**
 * Ícone da logo OPME NFE — documento com cruz médica.
 * Baseado em gemini-svg.svg (64×64), com cores adaptáveis ao tema.
 */
export function LogoIcon({
  className = 'h-8 w-8',
  stroke = 'currentColor',
  accent = '#0284C7',
}: LogoIconProps) {
  return (
    <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
      <path
        d="M14 8C14 5.79086 15.7909 4 18 4H38L50 16V56C50 58.2091 48.2091 60 46 60H18C15.7909 60 14 58.2091 14 56V8Z"
        stroke={stroke}
        strokeWidth="3.5"
        strokeLinejoin="round"
      />
      <path d="M37 4V17H50" stroke={stroke} strokeWidth="3.5" strokeLinejoin="round" />
      <path
        d="M30 20H34V26H40V30H34V36H30V30H24V26H30V20Z"
        fill={accent}
      />
      <line x1="22" y1="44" x2="42" y2="44" stroke={stroke} strokeWidth="3" strokeLinecap="round" />
      <line
        x1="22"
        y1="51"
        x2="34"
        y2="51"
        stroke={stroke}
        strokeWidth="3"
        strokeLinecap="round"
        opacity="0.55"
      />
    </svg>
  );
}

interface LogoWordmarkProps {
  className?: string;
  stroke?: string;
  accent?: string;
  divider?: string;
}

/**
 * Logo horizontal OPME | NF-e baseada em gemini-svg (1).svg (280×64).
 */
export function LogoWordmark({
  className = 'h-7 w-auto',
  stroke = '#F1F2F4',
  accent = '#38BDF8',
  divider = '#334155',
}: LogoWordmarkProps) {
  return (
    <svg viewBox="0 0 280 64" fill="none" className={className} aria-label="OPME NF-e">
      <g transform="translate(8, 6)">
        <path
          d="M6 4C6 1.79086 7.79086 0 10 0H32L44 12V48C44 50.2091 42.2091 52 40 52H10C7.79086 52 6 50.2091 6 48V4Z"
          stroke={stroke}
          strokeWidth="3"
          strokeLinejoin="round"
        />
        <path d="M31 0V13H44" stroke={stroke} strokeWidth="3" strokeLinejoin="round" />
        <path d="M23 16H27V22H33V26H27V32H23V26H17V22H23V16Z" fill={accent} />
        <line x1="15" y1="39" x2="35" y2="39" stroke={stroke} strokeWidth="2.5" strokeLinecap="round" />
        <line
          x1="15"
          y1="45"
          x2="27"
          y2="45"
          stroke={stroke}
          strokeWidth="2.5"
          strokeLinecap="round"
          opacity="0.55"
        />
      </g>
      <text
        x="66"
        y="42"
        fontFamily="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
        fontSize="28"
        fontWeight="800"
        letterSpacing="-0.8"
        fill={stroke}
      >
        OPME
      </text>
      <text
        x="154"
        y="42"
        fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
        fontSize="22"
        fontWeight="600"
        letterSpacing="0.5"
        fill={accent}
      >
        NF-e
      </text>
      <line x1="147" y1="20" x2="147" y2="44" stroke={divider} strokeWidth="2" />
    </svg>
  );
}