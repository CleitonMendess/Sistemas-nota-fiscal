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