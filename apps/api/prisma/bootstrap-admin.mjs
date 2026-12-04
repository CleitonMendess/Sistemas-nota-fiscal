import { PrismaClient, Perfil } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  const existingAdmin = await prisma.usuario.count({
    where: { perfil: Perfil.ADMIN },
  });

  if (existingAdmin > 0) {
    console.log('[bootstrap-admin] Usuário ADMIN já existe; nada a fazer.');
    return;
  }

  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const nome = (process.env.ADMIN_NOME || 'Administrador OPME').trim();
  const senha = process.env.SENHA_ADMIN_INICIAL || '';

  if (!email || !senha || senha.length < 8) {
    console.error(
      '[bootstrap-admin] Nenhum ADMIN existe no banco e ADMIN_EMAIL / SENHA_ADMIN_INICIAL (mín. 8 chars) não foram informados.',
    );
    process.exit(1);
  }

  const senhaHash = await bcrypt.hash(senha, 10);
  await prisma.usuario.create({
    data: {
      nome,
      email,
      senhaHash,
      perfil: Perfil.ADMIN,
      isGestor: true,
      ativo: true,
    },
  });

  console.log(`[bootstrap-admin] Administrador inicial criado (${email}).`);
}

main()
  .catch((err) => {
    console.error('[bootstrap-admin] Erro:', err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
