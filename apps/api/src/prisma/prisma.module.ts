import { Global, Module } from '@nestjs/common';
import { AuditService } from '../common/audit/audit.service';
import { PhiCryptoService } from '../common/crypto/phi-crypto.service';
import { IdempotencyService } from '../common/idempotency/idempotency.service';
import { PrismaService } from './prisma.service';

@Global()
@Module({
  providers: [PrismaService, PhiCryptoService, AuditService, IdempotencyService],
  exports: [PrismaService, PhiCryptoService, AuditService, IdempotencyService],
})
export class PrismaModule {}
