import { Module } from '@nestjs/common';
import { DanfePdfParserService } from './danfe-pdf-parser.service';
import { NotasController } from './notas.controller';
import { NotasService } from './notas.service';

@Module({
  controllers: [NotasController],
  providers: [NotasService, DanfePdfParserService],
})
export class NotasModule {}
