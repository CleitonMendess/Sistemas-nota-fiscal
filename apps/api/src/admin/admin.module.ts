import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';
import { GestorGuard } from './gestor.guard';
import { OpsLogBufferService } from './ops-log-buffer.service';

@Module({
  controllers: [AdminController],
  providers: [AdminService, GestorGuard, OpsLogBufferService],
  exports: [OpsLogBufferService],
})
export class AdminModule {}
