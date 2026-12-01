import { RequiresApplication } from '../../../../shared/presentation/decorators/application-access.decorators';
import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiProduces,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import {
  JwtAuthGuard,
  type AuthenticatedRequest,
} from '../../../../shared/presentation/guards/jwt-auth.guard';
import { parseIntegerQuery } from '../../../../shared/utils/parse-integer-query.util';
import { ContabilidadPleOperationsService } from '../../application/services/contabilidad-ple-operations.service';
import type { UploadedFile as MulterUploadedFile } from '../../../../shared/types/uploaded-file.types';
import {
  PleBookCodesDto,
  SireGenerateDto,
} from '../dtos/contabilidad/contabilidad-ple.dto';

@ApiTags('Contabilidad — PLE / Libros electrónicos')
@RequiresApplication('contabilidad')
@Controller('contabilidad-ple')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth('JWT-auth')
export class ContabilidadPleController {
  constructor(private readonly ple: ContabilidadPleOperationsService) {}

  @Get('books')
  @ApiOperation({ summary: 'Catálogo de libros PLE disponibles' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  listBooks(@Query('applicationSlug') applicationSlug?: string) {
    return this.ple.listBooks(applicationSlug);
  }

  @Get('mandatory-profile')
  @ApiOperation({
    summary: 'Libros obligatorios según régimen tributario de la empresa',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  getMandatoryProfile(@Query('applicationSlug') applicationSlug?: string) {
    return this.ple.getMandatoryProfile(applicationSlug);
  }

  @Get('export-logs')
  @ApiOperation({ summary: 'Historial de exportaciones PLE' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'periodId', required: false })
  @ApiQuery({ name: 'limit', required: false })
  listExportLogs(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('periodId') periodId?: string,
    @Query('limit') limit?: string,
  ) {
    const parsedLimit = limit
      ? parseIntegerQuery(limit, 20, 1, 100)
      : undefined;
    return this.ple.listExportLogs(applicationSlug, periodId, parsedLimit);
  }

  @Get('consulta/libro-mayor')
  @ApiOperation({ summary: 'Consulta libro mayor (movimientos por cuenta)' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  getLibroMayor(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('periodId') periodId?: string,
    @Query('accountId') accountId?: string,
  ) {
    return this.ple.getLibroMayor(applicationSlug, periodId, accountId);
  }

  @Get('consulta/registro-ventas')
  @ApiOperation({
    summary:
      'Registro de ventas del periodo (comprobantes, notas de crédito y débito)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'periodId', required: true })
  getSalesRegister(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('periodId') periodId?: string,
  ) {
    return this.ple.getRegister(applicationSlug, periodId, 'SALES');
  }

  @Get('consulta/registro-compras')
  @ApiOperation({
    summary:
      'Registro de compras del periodo (comprobantes, notas de crédito y débito)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'periodId', required: true })
  getPurchaseRegister(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('periodId') periodId?: string,
  ) {
    return this.ple.getRegister(applicationSlug, periodId, 'PURCHASES');
  }

  @Post(':periodId/generate')
  @ApiOperation({
    summary: 'Generar uno o más libros PLE con validación previa',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  generateBooks(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('periodId') periodId: string,
    @Body() body: PleBookCodesDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.ple.generateBooks(
      applicationSlug,
      periodId,
      body.bookCodes ?? [],
      req.user?.sub,
    );
  }

  @Post(':periodId/download-zip')
  @ApiOperation({
    summary: 'Generar y descargar ZIP con todos los libros del periodo',
  })
  @ApiProduces('application/zip')
  @ApiQuery({ name: 'applicationSlug', required: false })
  async downloadZip(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('periodId') periodId: string,
    @Body() body: PleBookCodesDto,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    const { buffer, fileName } = await this.ple.downloadZip(
      applicationSlug,
      periodId,
      body.bookCodes ?? [],
      req.user?.sub,
    );
    res
      .setHeader('Content-Type', 'application/zip')
      .setHeader('Content-Disposition', `attachment; filename="${fileName}"`)
      .send(buffer);
  }

  @Post(':periodId/sire/:book/generate')
  @ApiOperation({
    summary:
      'SIRE: generar archivo de reemplazo (02) o ajuste posterior (03) del RVIE / RCE',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  generateSireFile(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('periodId') periodId: string,
    @Param('book') book: string,
    @Body() body: SireGenerateDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.ple.generateSireFile(
      applicationSlug,
      periodId,
      book,
      body.opportunity ?? '02',
      body.correlative,
      req.user?.sub,
    );
  }

  @Post(':periodId/sire/:book/download')
  @ApiOperation({
    summary:
      'SIRE: descargar el archivo TXT de reemplazo / ajuste (nombre de 35 caracteres)',
  })
  @ApiProduces('text/plain')
  @ApiQuery({ name: 'applicationSlug', required: false })
  async downloadSireFile(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('periodId') periodId: string,
    @Param('book') book: string,
    @Body() body: SireGenerateDto,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    const file = await this.ple.generateSireFile(
      applicationSlug,
      periodId,
      book,
      body.opportunity ?? '02',
      body.correlative,
      req.user?.sub,
    );
    res
      .setHeader('Content-Type', 'text/plain; charset=utf-8')
      .setHeader(
        'Content-Disposition',
        `attachment; filename="${file.fileName}"`,
      )
      .send(file.content);
  }

  @Post(':periodId/sire/:book/compare')
  @ApiOperation({
    summary:
      'SIRE: comparar la propuesta descargada de SUNAT (TXT o ZIP) con los registros del periodo',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024 } }),
  )
  compareSireProposal(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('periodId') periodId: string,
    @Param('book') book: string,
    @UploadedFile() file?: MulterUploadedFile,
  ) {
    return this.ple.compareSireProposal(
      applicationSlug,
      periodId,
      book,
      file?.buffer,
    );
  }

  @Get(':periodId/:bookCode/download')
  @ApiOperation({ summary: 'Descargar archivo PLE como texto plano' })
  @ApiProduces('text/plain')
  @ApiQuery({ name: 'applicationSlug', required: false })
  async downloadBook(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('periodId') periodId: string,
    @Param('bookCode') bookCode: string,
    @Res() res: Response,
  ) {
    const file = await this.ple.generateBook(
      applicationSlug,
      periodId,
      bookCode,
    );
    res
      .setHeader('Content-Type', 'text/plain; charset=utf-8')
      .setHeader(
        'Content-Disposition',
        `attachment; filename="${file.fileName}"`,
      )
      .send(file.content);
  }

  @Get(':periodId/:bookCode')
  @ApiOperation({ summary: 'Generar un libro PLE (JSON con contenido pipe)' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  generateBook(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('periodId') periodId: string,
    @Param('bookCode') bookCode: string,
  ) {
    return this.ple.generateBook(applicationSlug, periodId, bookCode);
  }
}
