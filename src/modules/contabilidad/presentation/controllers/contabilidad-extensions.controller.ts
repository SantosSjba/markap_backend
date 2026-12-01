import { RequiresApplication } from '../../../../shared/presentation/decorators/application-access.decorators';
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import {
  JwtAuthGuard,
  type AuthenticatedRequest,
} from '../../../../shared/presentation/guards/jwt-auth.guard';
import { ContabilidadExtensionsOperationsService } from '../../application/services/contabilidad-extensions-operations.service';
import {
  CreateElectronicDocumentLogDto,
  CreateJournalTemplateDto,
  UpdateJournalTemplateDto,
  UpsertExchangeRateDto,
  UpsertIncomeTaxPeriodDto,
} from '../dtos/contabilidad/contabilidad-extensions.dto';

@ApiTags('Contabilidad — Extensiones')
@RequiresApplication('contabilidad')
@Controller('contabilidad-extensions')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth('JWT-auth')
export class ContabilidadExtensionsController {
  constructor(
    private readonly extensions: ContabilidadExtensionsOperationsService,
  ) {}

  @Get('exchange-rates')
  @ApiOperation({ summary: 'Listar tipos de cambio por rango de fechas' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  listExchangeRates(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('currencyCode') currencyCode?: string,
  ) {
    return this.extensions.listExchangeRates(applicationSlug, {
      dateFrom,
      dateTo,
      currencyCode,
    });
  }

  @Get('exchange-rates/resolve')
  @ApiOperation({
    summary:
      'Tipo de cambio para una fecha (o el último publicado) según la naturaleza: compra para activos/ventas/cobranzas, venta para pasivos/compras/pagos/IGV',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'currencyCode', required: true })
  @ApiQuery({ name: 'date', required: true })
  @ApiQuery({ name: 'nature', required: false })
  resolveExchangeRate(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('currencyCode') currencyCode?: string,
    @Query('date') date?: string,
    @Query('nature') nature?: string,
  ) {
    return this.extensions.resolveExchangeRate(
      applicationSlug,
      currencyCode,
      date,
      nature,
    );
  }

  @Post('exchange-rates')
  @ApiOperation({
    summary: 'Crear o actualizar tipo de cambio (3 decimales; compra ≤ venta)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  upsertExchangeRate(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: UpsertExchangeRateDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.extensions.upsertExchangeRate(
      applicationSlug,
      body,
      req?.user?.sub ?? null,
    );
  }

  @Delete('exchange-rates/:id')
  @ApiOperation({
    summary:
      'Eliminar un tipo de cambio (auditado; los documentos conservan el tipo guardado)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  deleteExchangeRate(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.extensions.deleteExchangeRate(
      applicationSlug,
      id,
      req?.user?.sub ?? null,
    );
  }

  @Get('journal-templates')
  @ApiOperation({ summary: 'Listar plantillas de asiento' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  listJournalTemplates(@Query('applicationSlug') applicationSlug?: string) {
    return this.extensions.listJournalTemplates(applicationSlug);
  }

  @Get('journal-templates/:id')
  @ApiOperation({ summary: 'Detalle de plantilla de asiento' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  getJournalTemplate(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('id') id: string,
  ) {
    return this.extensions.getJournalTemplate(applicationSlug, id);
  }

  @Post('journal-templates')
  @ApiOperation({ summary: 'Crear plantilla de asiento' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  createJournalTemplate(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: CreateJournalTemplateDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.extensions.createJournalTemplate(
      applicationSlug,
      body,
      req?.user?.sub ?? null,
    );
  }

  @Patch('journal-templates/:id')
  @ApiOperation({ summary: 'Actualizar plantilla de asiento' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  updateJournalTemplate(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('id') id: string,
    @Body() body: UpdateJournalTemplateDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.extensions.updateJournalTemplate(
      applicationSlug,
      id,
      body,
      req?.user?.sub ?? null,
    );
  }

  @Delete('journal-templates/:id')
  @ApiOperation({ summary: 'Eliminar plantilla de asiento' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  deleteJournalTemplate(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.extensions.deleteJournalTemplate(
      applicationSlug,
      id,
      req?.user?.sub ?? null,
    );
  }

  @Post('journal-templates/:id/apply')
  @ApiOperation({
    summary:
      'Aplicar plantilla — devuelve estructura de líneas para asiento borrador',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  applyJournalTemplate(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('id') id: string,
  ) {
    return this.extensions.applyJournalTemplate(applicationSlug, id);
  }

  @Post('inventory-snapshots/generate')
  @ApiOperation({
    summary:
      'Generar snapshot de inventarios y balances desde balance de comprobación',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'periodId', required: true })
  generateInventorySnapshot(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Query('periodId') periodId: string,
  ) {
    return this.extensions.generateInventorySnapshot(applicationSlug, periodId);
  }

  @Get('inventory-snapshots')
  @ApiOperation({ summary: 'Listar snapshots de inventarios y balances' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'periodId', required: true })
  listInventorySnapshots(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('periodId') periodId?: string,
  ) {
    return this.extensions.listInventorySnapshots(
      applicationSlug,
      periodId ?? '',
    );
  }

  @Get('electronic-document-logs')
  @ApiOperation({
    summary:
      'Listar trazabilidad CPE (estado, respuesta SUNAT, simulado, fecha de emisión y plazo de envío)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'periodId', required: false })
  @ApiQuery({ name: 'documentKind', required: false })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'sourceType', required: false })
  @ApiQuery({ name: 'sourceId', required: false })
  listElectronicDocumentLogs(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('periodId') periodId?: string,
    @Query('documentKind') documentKind?: string,
    @Query('search') search?: string,
    @Query('sourceType') sourceType?: string,
    @Query('sourceId') sourceId?: string,
  ) {
    return this.extensions.listElectronicDocumentLogs(applicationSlug, {
      periodId: periodId || undefined,
      documentKind: documentKind || undefined,
      search,
      sourceType: sourceType || undefined,
      sourceId: sourceId || undefined,
    });
  }

  @Post('electronic-document-logs')
  @ApiOperation({ summary: 'Registrar metadatos CPE' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  createElectronicDocumentLog(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: CreateElectronicDocumentLogDto,
  ) {
    return this.extensions.createElectronicDocumentLog(applicationSlug, body);
  }

  @Get('income-tax-summary')
  @ApiOperation({
    summary: 'Estimación renta del periodo (EEFF + cuenta 4012)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'periodId', required: true })
  getIncomeTaxSummary(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('periodId') periodId?: string,
  ) {
    return this.extensions.getIncomeTaxSummary(applicationSlug, periodId ?? '');
  }

  @Get('income-tax-detail')
  @ApiOperation({
    summary:
      'Detalle IR: ajustes, retenciones, pagos a cuenta y tendencia anual',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'periodId', required: true })
  getIncomeTaxDetail(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('periodId') periodId?: string,
  ) {
    return this.extensions.getIncomeTaxDetail(applicationSlug, periodId ?? '');
  }

  @Put('income-tax-period')
  @ApiOperation({
    summary: 'Guardar ajustes y pago a cuenta del periodo (borrador IR)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'periodId', required: true })
  upsertIncomeTaxPeriod(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Query('periodId') periodId: string,
    @Body() body: UpsertIncomeTaxPeriodDto,
  ) {
    return this.extensions.upsertIncomeTaxPeriod(
      applicationSlug,
      periodId,
      body,
    );
  }

  @Get('income-tax-export')
  @ApiOperation({ summary: 'Export borrador declaración renta (JSON)' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'periodId', required: true })
  exportIncomeTaxDraft(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('periodId') periodId?: string,
  ) {
    return this.extensions.exportIncomeTaxDraft(
      applicationSlug,
      periodId ?? '',
    );
  }
}
