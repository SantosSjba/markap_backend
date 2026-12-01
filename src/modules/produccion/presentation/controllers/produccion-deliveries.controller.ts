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
  UseFilters,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { FileStoragePort } from '../../../../shared/application/ports/file-storage.port';
import type { UploadedFile as MulterUploadedFile } from '../../../../shared/types/uploaded-file.types';
import { JwtAuthGuard } from '../../../../shared/presentation/guards/jwt-auth.guard';
import { parseIntegerQuery } from '../../../../shared/utils/parse-integer-query.util';
import {
  CancelProduccionDeliveryUseCase,
  CreateProduccionDeliveryUseCase,
  DeleteProduccionDeliveryUseCase,
  GetProduccionDeliveryByIdUseCase,
  ListProduccionDeliveriesUseCase,
  MarkProduccionDeliveryDeliveredUseCase,
  SetProduccionDeliverySignedGuideUseCase,
  UpdateProduccionDeliveryUseCase,
} from '../../application/use-cases/produccion-sales/produccion-deliveries.use-cases';
import type { ProduccionDeliveryStatus } from '../../domain/repositories/produccion-sales.repository';
import {
  CreateProduccionDeliveryDto,
  MarkProduccionDeliveryDeliveredDto,
  UpdateProduccionDeliveryDto,
} from '../dtos/produccion-sales/sales.dto';
import { produccionUploadOptions } from './produccion-upload.options';
import { ProduccionSignedGuideDto } from '../dtos/produccion-documents/produccion-document.dto';
import { ProduccionDecisionRequiredFilter } from '../filters/produccion-decision-required.filter';

const STATUSES: ProduccionDeliveryStatus[] = [
  'SCHEDULED',
  'DELIVERED',
  'CANCELLED',
];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

@ApiTags('Producción — Entregas')
@RequiresApplication('produccion')
@Controller('produccion-deliveries')
@UseGuards(JwtAuthGuard)
@UseFilters(ProduccionDecisionRequiredFilter)
@ApiBearerAuth('JWT-auth')
export class ProduccionDeliveriesController {
  constructor(
    private readonly listUc: ListProduccionDeliveriesUseCase,
    private readonly getByIdUc: GetProduccionDeliveryByIdUseCase,
    private readonly createUc: CreateProduccionDeliveryUseCase,
    private readonly updateUc: UpdateProduccionDeliveryUseCase,
    private readonly markDeliveredUc: MarkProduccionDeliveryDeliveredUseCase,
    private readonly cancelUc: CancelProduccionDeliveryUseCase,
    private readonly deleteUc: DeleteProduccionDeliveryUseCase,
    private readonly signedGuideUc: SetProduccionDeliverySignedGuideUseCase,
    private readonly storage: FileStoragePort,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Listar entregas' })
  list(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('orderId') orderId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('overdue') overdue?: string,
  ) {
    const st = status?.trim().toUpperCase() as ProduccionDeliveryStatus;
    const f = from?.trim().slice(0, 10);
    const t = to?.trim().slice(0, 10);
    return this.listUc.execute({
      applicationSlug: applicationSlug ?? 'produccion',
      page: Math.max(1, parseIntegerQuery(page, 1, 1, 1000000)),
      limit: Math.min(100, Math.max(1, parseIntegerQuery(limit, 20, 1, 100))),
      search: search?.trim() || undefined,
      status: STATUSES.includes(st) ? st : undefined,
      orderId: orderId?.trim() || undefined,
      from: f && DATE_RE.test(f) ? f : undefined,
      to: t && DATE_RE.test(t) ? t : undefined,
      overdue: ['true', '1'].includes(overdue?.trim().toLowerCase() ?? ''),
    });
  }

  @Post()
  @ApiOperation({ summary: 'Programar entrega (parcial) de un pedido' })
  create(
    @Body() dto: CreateProduccionDeliveryDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.createUc.execute(applicationSlug ?? 'produccion', dto);
  }

  @Get(':id')
  getById(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.getByIdUc.execute(id, applicationSlug ?? 'produccion');
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Editar entrega programada (lines reemplaza)' })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateProduccionDeliveryDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.updateUc.execute(id, applicationSlug ?? 'produccion', dto);
  }

  @Post(':id/mark-delivered')
  @ApiOperation({
    summary:
      'Marcar entregada (con saldo exige balanceOverrideReason; si falta responde 409 requiresBalanceOverride)',
  })
  markDelivered(
    @Param('id') id: string,
    @Body() dto: MarkProduccionDeliveryDeliveredDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.markDeliveredUc.execute(
      id,
      applicationSlug ?? 'produccion',
      dto,
    );
  }

  @Post(':id/signed-guide')
  @ApiOperation({
    summary:
      'Adjuntar la guía firmada: multipart (file) o JSON { archivoId }; mark-delivered la conserva',
  })
  @ApiConsumes('multipart/form-data', 'application/json')
  @UseInterceptors(FileInterceptor('file', produccionUploadOptions))
  async signedGuide(
    @Param('id') id: string,
    @Body() dto: ProduccionSignedGuideDto,
    @Query('applicationSlug') applicationSlug?: string,
    @UploadedFile() file?: MulterUploadedFile,
  ) {
    const slug = applicationSlug ?? 'produccion';
    let archivoId = dto.archivoId;
    if (file) {
      if (!file.buffer?.length) throw new BadRequestException('Archivo vacío');
      // Comprueba app, existencia y estado de la entrega antes de subir.
      await this.signedGuideUc.assertCanAttach(id, slug);
      const archivo = await this.storage.upload(
        {
          applicationSlug: slug,
          module: 'produccion-deliveries',
          entityType: 'delivery',
          entityId: id,
          category: 'SIGNED_GUIDE',
        },
        file,
      );
      archivoId = archivo.id;
    }
    return this.signedGuideUc.execute(id, slug, { archivoId });
  }

  @Post(':id/complete')
  @ApiOperation({
    summary: 'Alias de mark-delivered sin cuerpo (compatibilidad)',
  })
  complete(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.markDeliveredUc.execute(id, applicationSlug ?? 'produccion');
  }

  @Post(':id/cancel')
  cancel(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.cancelUc.execute(id, applicationSlug ?? 'produccion');
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiResponse({ status: 204 })
  delete(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.deleteUc.execute(id, applicationSlug ?? 'produccion');
  }
}
