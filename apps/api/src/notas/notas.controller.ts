import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import {
  ConferirNotaInput,
  conferirNotaSchema,
  CreateNotaInput,
  createNotaSchema,
  CreateObservacaoInput,
  createObservacaoSchema,
  ExcluirNotaInput,
  excluirNotaSchema,
  ListNotasQuery,
  listNotasQuerySchema,
  Perfil,
  ReenvioNotaInput,
  reenvioNotaSchema,
  UpdateGlosaInput,
  updateGlosaSchema,
  UpdateNotaInput,
  updateNotaSchema,
  UpdateNotaStatusInput,
  updateNotaStatusSchema,
} from '@opme/shared';
import { Request, Response } from 'express';
import { AuthUser, CurrentUser, Roles } from '../auth/auth.decorators';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { getClientIp, parseIfMatchVersion } from '../common/http/request-context';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { NotasService } from './notas.service';

@Controller('notas')
@UseGuards(JwtAuthGuard, RolesGuard)
export class NotasController {
  constructor(private readonly service: NotasService) {}

  @Post('importar-pdf')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 10 * 1024 * 1024 },
    }),
  )
  importPdf(
    @UploadedFile() file: { buffer: Buffer; originalname: string; size: number },
    @Body('autoImport') autoImportRaw: string | undefined,
    @Body('fornecedorId') fornecedorId: string | undefined,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    const autoImport = autoImportRaw === 'true' || autoImportRaw === '1';
    return this.service.importPdf(
      file,
      { autoImport, fornecedorId: fornecedorId || undefined },
      user,
      getClientIp(req),
    );
  }

  @Post('importar-lote')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    FilesInterceptor('files', 25, {
      limits: { fileSize: 10 * 1024 * 1024 },
    }),
  )
  importBatch(
    @UploadedFiles() files: Array<{ buffer: Buffer; originalname: string; size: number }>,
    @Body('fornecedorId') fornecedorId: string | undefined,
    @Body('classificacaoNota') classificacaoNota: string | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.service.importBatch(
      files ?? [],
      {
        fornecedorId: fornecedorId || undefined,
        classificacaoNota: classificacaoNota || undefined,
      },
      user,
      idempotencyKey,
      getClientIp(req),
    );
  }

  @Post()
  async create(
    @Body(new ZodValidationPipe(createNotaSchema)) body: CreateNotaInput,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const result = await this.service.create(body, user, idempotencyKey, getClientIp(req));
    return res.status(result.status).json(result.body);
  }

  @Get()
  list(
    @Query(new ZodValidationPipe(listNotasQuerySchema)) query: ListNotasQuery,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.list(query, user);
  }

  @Get(':id')
  findById(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.service.findById(id, user, getClientIp(req));
  }

  @Get(':id/pdf')
  async downloadPdf(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Res() res: Response,
  ) {
    const { absPath, filename } = await this.service.getPdfForDownload(id, user);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${filename.replace(/"/g, '')}"`);
    return res.sendFile(absPath);
  }

  @Get(':id/historico')
  history(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.service.getHistory(id, user);
  }

  @Get(':id/historico-operacional')
  operationalHistory(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.service.getOperationalHistory(id, user);
  }

  @Get(':id/observacoes')
  observacoes(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.service.listObservacoes(id, user);
  }

  @Post(':id/observacoes')
  @HttpCode(HttpStatus.CREATED)
  addObservacao(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(createObservacaoSchema)) body: CreateObservacaoInput,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.service.addObservacao(id, body, user, getClientIp(req));
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateNotaSchema)) body: UpdateNotaInput,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    const version = parseIfMatchVersion(ifMatch);
    return this.service.update(id, body, version, user, getClientIp(req));
  }

  @Post(':id/reenvio')
  async reenvio(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(reenvioNotaSchema)) body: ReenvioNotaInput,
    @Headers('if-match') ifMatch: string | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const version = parseIfMatchVersion(ifMatch);
    const result = await this.service.reenvio(
      id,
      body,
      version,
      user,
      idempotencyKey,
      getClientIp(req),
    );
    return res.status(result.status).json(result.body);
  }

  @Patch(':id/glosa')
  @Roles(Perfil.ADMIN)
  updateGlosa(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateGlosaSchema)) body: UpdateGlosaInput,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    const version = parseIfMatchVersion(ifMatch);
    return this.service.updateGlosa(id, body, version, user);
  }

  @Patch(':id/status')
  @Roles(Perfil.ADMIN)
  async updateStatus(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateNotaStatusSchema)) body: UpdateNotaStatusInput,
    @Headers('if-match') ifMatch: string | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const version = parseIfMatchVersion(ifMatch);
    const result = await this.service.updateStatus(
      id,
      body,
      version,
      user,
      idempotencyKey,
      getClientIp(req),
    );
    return res.status(result.status).json(result.body);
  }

  @Post(':id/conferir')
  @Roles(Perfil.ADMIN)
  @HttpCode(HttpStatus.OK)
  conferir(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(conferirNotaSchema)) body: ConferirNotaInput,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.service.conferirGestor(id, body, user, getClientIp(req));
  }

  @Post(':id/excluir')
  @HttpCode(HttpStatus.OK)
  excluir(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(excluirNotaSchema)) body: ExcluirNotaInput,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.service.excluir(id, body, user, getClientIp(req));
  }
}
