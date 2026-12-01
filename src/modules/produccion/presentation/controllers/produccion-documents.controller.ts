import { RequiresApplication } from '../../../../shared/presentation/decorators/application-access.decorators';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { FileStoragePort } from '../../../../shared/application/ports/file-storage.port';
import { JwtAuthGuard } from '../../../../shared/presentation/guards/jwt-auth.guard';
import type { UploadedFile as MulterUploadedFile } from '../../../../shared/types/uploaded-file.types';
import { parseIntegerQuery } from '../../../../shared/utils/parse-integer-query.util';
import {
  CreateProduccionDocumentUseCase,
  DeleteProduccionDocumentUseCase,
  GetProduccionDocumentUseCase,
  ListProduccionDocumentsUseCase,
  UpdateProduccionDocumentUseCase,
} from '../../application/use-cases/produccion-documents/produccion-documents.use-cases';
import type { ProduccionDocumentRecord } from '../../domain/repositories/produccion-document.repository';
import { produccionUploadOptions } from './produccion-upload.options';
import {
  CreateProduccionDocumentDto,
  UpdateProduccionDocumentDto,
} from '../dtos/produccion-documents/produccion-document.dto';

const clean = (v?: string) => v?.trim() || undefined;

@ApiTags('Producción — Documentos')
@RequiresApplication('produccion')
@Controller('produccion-documents')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth('JWT-auth')
export class ProduccionDocumentsController {
  constructor(
    private readonly listUc: ListProduccionDocumentsUseCase,
    private readonly getUc: GetProduccionDocumentUseCase,
    private readonly createUc: CreateProduccionDocumentUseCase,
    private readonly updateUc: UpdateProduccionDocumentUseCase,
    private readonly deleteUc: DeleteProduccionDocumentUseCase,
    private readonly storage: FileStoragePort,
  ) {}

  /** Igual que Interiorismo: URL firmada del archivo del gestor, o el enlace http(s). */
  private async withDownloadUrl(
    row: ProduccionDocumentRecord,
  ): Promise<ProduccionDocumentRecord & { downloadUrl: string | null }> {
    if (row.archivoId)
      return {
        ...row,
        downloadUrl: await this.storage.resolveDownloadUrl(row.archivoId, null),
      };
    const url = row.fileUrl?.trim() || null;
    return {
      ...row,
      downloadUrl: url && /^https?:\/\//i.test(url) ? url : null,
    };
  }

  @Get()
  @ApiOperation({ summary: 'Listar documentos con filtros por tipo y vínculo' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'docType', required: false })
  @ApiQuery({ name: 'orderId', required: false })
  @ApiQuery({ name: 'workOrderId', required: false })
  @ApiQuery({ name: 'quotationId', required: false })
  @ApiQuery({ name: 'furnitureId', required: false })
  @ApiQuery({ name: 'supplierId', required: false })
  @ApiQuery({
    name: 'clientId',
    required: false,
    description: 'Documentos de pedidos o cotizaciones del cliente',
  })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'limit', required: false })
  async list(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('docType') docType?: string,
    @Query('orderId') orderId?: string,
    @Query('workOrderId') workOrderId?: string,
    @Query('quotationId') quotationId?: string,
    @Query('furnitureId') furnitureId?: string,
    @Query('supplierId') supplierId?: string,
    @Query('clientId') clientId?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const res = await this.listUc.execute({
      applicationSlug: applicationSlug ?? 'produccion',
      page: Math.max(1, parseIntegerQuery(page, 1, 1, 1000000)),
      limit: Math.min(100, Math.max(1, parseIntegerQuery(limit, 20, 1, 100))),
      docType: clean(docType),
      orderId: clean(orderId),
      workOrderId: clean(workOrderId),
      quotationId: clean(quotationId),
      furnitureId: clean(furnitureId),
      supplierId: clean(supplierId),
      clientId: clean(clientId),
      search: clean(search),
    });
    return {
      ...res,
      data: await Promise.all(res.data.map((r) => this.withDownloadUrl(r))),
    };
  }

  @Post()
  @ApiOperation({
    summary:
      'Registrar documento: multipart (file + campos) o JSON con archivoId/fileUrl. Máximo un vínculo',
  })
  @ApiConsumes('multipart/form-data', 'application/json')
  @ApiQuery({ name: 'applicationSlug', required: false })
  @UseInterceptors(FileInterceptor('file', produccionUploadOptions))
  async create(
    @Body() dto: CreateProduccionDocumentDto,
    @Query('applicationSlug') applicationSlug?: string,
    @UploadedFile() file?: MulterUploadedFile,
  ) {
    const slug = applicationSlug ?? 'produccion';
    let archivoId = dto.archivoId;
    if (file) {
      if (!file.buffer?.length) throw new BadRequestException('Archivo vacío');
      // Valida todo antes de subir para no dejar archivos huérfanos.
      const { docType, link } = await this.createUc.validate(slug, dto);
      const archivo = await this.storage.upload(
        {
          applicationSlug: slug,
          module: 'produccion-documents',
          entityType: link ? link.key.replace(/Id$/, '') : 'general',
          entityId: link?.id ?? 'general',
          category: docType,
        },
        file,
      );
      archivoId = archivo.id;
    }
    const row = await this.createUc.execute(slug, { ...dto, archivoId });
    return this.withDownloadUrl(row);
  }

  @Get(':id')
  async getById(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.withDownloadUrl(
      await this.getUc.execute(id, applicationSlug ?? 'produccion'),
    );
  }

  @Get(':id/download')
  @ApiOperation({ summary: 'URL firmada para abrir el archivo del documento' })
  async download(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    const row = await this.withDownloadUrl(
      await this.getUc.execute(id, applicationSlug ?? 'produccion'),
    );
    return { url: row.downloadUrl };
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Editar título, tipo o notas' })
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateProduccionDocumentDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.withDownloadUrl(
      await this.updateUc.execute(id, applicationSlug ?? 'produccion', dto),
    );
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Eliminar documento' })
  @ApiResponse({ status: 204 })
  async delete(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    await this.deleteUc.execute(id, applicationSlug ?? 'produccion');
  }
}
