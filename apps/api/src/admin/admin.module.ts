import { Global, Module } from '@nestjs/common';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';
import { GestorGuard } from './gestor.guard';
import { OpsLogBufferService } from './ops-log-buffer.service';
import { WebLogsController } from './web-logs.controller';

@Global()
@Module({
  controllers: [AdminController, WebLogsController],
  providers: [AdminService, GestorGuard, OpsLogBufferService],
  exports: [OpsLogBufferService],
})
export class AdminModule {}
