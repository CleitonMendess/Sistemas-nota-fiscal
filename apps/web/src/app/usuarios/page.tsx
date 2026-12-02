'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function UsuariosRedirectPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/perfil?tab=usuarios');
  }, [router]);
  return null;
}
