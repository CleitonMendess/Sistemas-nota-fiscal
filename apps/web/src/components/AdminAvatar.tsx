'use client';

export interface AdminAvatarOption {
  id: 'm1' | 'm2' | 'm3' | 'm4' | 'm5' | 'm6' | 'm7' | 'w1' | 'w2' | 'w3';
  label: string;
  grupo: 'Homem' | 'Mulher';
}

export const ADMIN_AVATARS: AdminAvatarOption[] = [
  { id: 'm1', label: 'Clássico', grupo: 'Homem' },
  { id: 'm2', label: 'Óculos Redondos', grupo: 'Homem' },
  { id: 'm3', label: 'Barba Cheia', grupo: 'Homem' },
  { id: 'm4', label: 'Cacheado & Óculos', grupo: 'Homem' },
  { id: 'm5', label: 'Executivo', grupo: 'Homem' },
  { id: 'm6', label: 'Casual Moletom', grupo: 'Homem' },
  { id: 'm7', label: 'Óculos Escuros', grupo: 'Homem' },
  { id: 'w1', label: 'Coque & Óculos', grupo: 'Mulher' },
  { id: 'w2', label: 'Corte Bob', grupo: 'Mulher' },
  { id: 'w3', label: 'Cabelo Ondulado', grupo: 'Mulher' },
];

const VALID_IDS = new Set<string>(ADMIN_AVATARS.map((a) => a.id));

const SIZE_CLASSES = {
  xs: 'h-5 w-5',
  sm: 'h-7 w-7',
  md: 'h-9 w-9',
  lg: 'h-14 w-14',
} as const;

function hashKey(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

const BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH || '').replace(/\/+$/, '');

export function getAdminAvatarSrc(seed?: string | null, avatarId?: string | null): string {
  if (avatarId && VALID_IDS.has(avatarId)) {
    return `${BASE_PATH}/avatars/open-peeps/${avatarId}.svg`;
  }
  const normalized = (seed || 'admin').trim() || 'admin';
  const index = hashKey(normalized) % ADMIN_AVATARS.length;
  return `${BASE_PATH}/avatars/open-peeps/${ADMIN_AVATARS[index].id}.svg`;
}

interface AdminAvatarProps {
  userId?: string | null;
  nome?: string | null;
  avatarId?: string | null;
  isGestor?: boolean;
  size?: keyof typeof SIZE_CLASSES;
  className?: string;
}

/**
 * Avatar Open Peeps harmonizado com a paleta escura/verde-água do sistema para usuários ADMIN.
 */
export function AdminAvatar({
  userId,
  nome,
  avatarId,
  isGestor = false,
  size = 'sm',
  className = '',
}: AdminAvatarProps) {
  const src = getAdminAvatarSrc(userId || nome, avatarId);
  const ringClass = isGestor
    ? 'ring-1 ring-[#5EA89E]/75'
    : 'ring-1 ring-[#2E343B]';

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#162022] ${ringClass} ${SIZE_CLASSES[size]} ${className}`}
    >
      <img
        src={src}
        alt={nome ? `Avatar de ${nome}` : 'Avatar Admin'}
        className="h-full w-full object-cover"
        loading="lazy"
      />
    </span>
  );
}
