import { RequiresApplication } from '../../../../shared/presentation/decorators/application-access.decorators';
import {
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
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProduces,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { GetProduccionQuotationStatsUseCase } from '../../application/use-cases/produccion-reports/produccion-stats.use-cases';
import { JwtAuthGuard } from '../../../../shared/presentation/guards/jwt-auth.guard';
import { parseIntegerQuery } from '../../../../shared/utils/parse-integer-query.util';
import {
  AcceptProduccionQuotationUseCase,
  AddProduccionQuotationLineUseCase,
  ConvertProduccionQuotationToOrderUseCase,
  CreateProduccionQuotationUseCase,
  CreateProduccionQuotationVersionUseCase,
  DeleteProduccionQuotationLineUseCase,
  DeleteProduccionQuotationUseCase,
  GetProduccionQuotationByIdUseCase,
  GetProduccionQuotationVersionsUseCase,
  ListProduccionQuotationsUseCase,
  RejectProduccionQuotationUseCase,
  ReorderProduccionQuotationLinesUseCase,
  SendProduccionQuotationUseCase,
  UpdateProduccionQuotationLineUseCase,
  UpdateProduccionQuotationUseCase,
} from '../../application/use-cases/produccion-sales/produccion-quotations.use-cases';
import { RenderProduccionQuotationHtmlUseCase } from '../../application/use-cases/produccion-sales/render-produccion-quotation-html.use-case';
import type { ProduccionCurrencyCode } from '../../domain/repositories/produccion-config.repository';
import type { ProduccionQuotationViewStatus } from '../../domain/repositories/produccion-sales.repository';
import {
  AcceptProduccionQuotationDto,
  AddProduccionQuotationLineDto,
  CreateProduccionQuotationDto,
  RejectProduccionQuotationDto,
  ReorderProduccionQuotationLinesDto,
  UpdateProduccionQuotationDto,
  UpdateProduccionQuotationLineDto,
} from '../dtos/produccion-sales/quotation.dto';

const STATUSES: ProduccionQuotationViewStatus[] = [
  'DRAFT',
  'SENT',
  'ACCEPTED',
  'REJECTED',
  'EXPIRED',
];
const CURRENCIES: ProduccionCurrencyCode[] = ['PEN', 'USD', 'EUR'];

@ApiTags('Producción — Cotizaciones')
@RequiresApplication('produccion')
@Controller('produccion-quotations')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth('JWT-auth')
export class ProduccionQuotationsController {
  constructor(
    private readonly listUc: ListProduccionQuotationsUseCase,
    private readonly getByIdUc: GetProduccionQuotationByIdUseCase,
    private readonly createUc: CreateProduccionQuotationUseCase,
    private readonly updateUc: UpdateProduccionQuotationUseCase,
    private readonly addLineUc: AddProduccionQuotationLineUseCase,
    private readonly updateLineUc: UpdateProduccionQuotationLineUseCase,
    private readonly deleteLineUc: DeleteProduccionQuotationLineUseCase,
    private readonly reorderLinesUc: ReorderProduccionQuotationLinesUseCase,
    private readonly sendUc: SendProduccionQuotationUseCase,
    private readonly acceptUc: AcceptProduccionQuotationUseCase,
    private readonly rejectUc: RejectProduccionQuotationUseCase,
    private readonly newVersionUc: CreateProduccionQuotationVersionUseCase,
    private readonly convertUc: ConvertProduccionQuotationToOrderUseCase,
    private readonly deleteUc: DeleteProduccionQuotationUseCase,
    private readonly renderPdfUc: RenderProduccionQuotationHtmlUseCase,
    private readonly statsUc: GetProduccionQuotationStatsUseCase,
    private readonly versionsUc: GetProduccionQuotationVersionsUseCase,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Listar cotizaciones' })
  list(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('clientId') clientId?: string,
    @Query('currency') currency?: string,
    @Query('furnitureId') furnitureId?: string,
  ) {
    const st = status?.trim().toUpperCase() as ProduccionQuotationViewStatus;
    const cur = currency?.trim().toUpperCase() as ProduccionCurrencyCode;
    return this.listUc.execute({
      applicationSlug: applicationSlug ?? 'produccion',
      page: Math.max(1, parseIntegerQuery(page, 1, 1, 1000000)),
      limit: Math.min(100, Math.max(1, parseIntegerQuery(limit, 20, 1, 100))),
      search: search?.trim() || undefined,
      status: STATUSES.includes(st) ? st : undefined,
      clientId: clientId?.trim() || undefined,
      currency: CURRENCIES.includes(cur) ? cur : undefined,
      furnitureId: furnitureId?.trim() || undefined,
    });
  }

  @Get('stats')
  @ApiOperation({
    summary:
      'KPIs: abiertas, enviadas, aceptadas en el periodo, tasa de aceptación y cartera por moneda',
  })
  @ApiQuery({ name: 'from', required: false, description: 'YYYY-MM-DD (Lima)' })
  @ApiQuery({ name: 'to', required: false, description: 'YYYY-MM-DD (Lima)' })
  stats(@Query('from') from?: string, @Query('to') to?: string) {
    return this.statsUc.execute(from, to);
  }

  @Post()
  create(
    @Body() dto: CreateProduccionQuotationDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.createUc.execute(applicationSlug ?? 'produccion', dto);
  }

  @Get(':id/versions')
  @ApiOperation({ summary: 'Cadena completa de versiones de la cotización' })
  versions(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.versionsUc.execute(id, applicationSlug ?? 'produccion');
  }

  @Get(':id/pdf')
  @ApiOperation({
    summary: 'Vista imprimible HTML de cotización (exportar a PDF)',
  })
  @ApiProduces('text/html')
  @ApiQuery({ name: 'applicationSlug', required: false })
  async quotationPdfHtml(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Res() res: Response,
  ) {
    const html = await this.renderPdfUc.execute(
      id,
      applicationSlug ?? 'produccion',
    );
    res.type('html').send(html);
  }

  @Get(':id')
  getById(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.getByIdUc.execute(id, applicationSlug ?? 'produccion');
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateProduccionQuotationDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.updateUc.execute(id, applicationSlug ?? 'produccion', dto);
  }

  @Post(':id/lines/reorder')
  @ApiOperation({ summary: 'Reordenar líneas de la cotización' })
  reorderLines(
    @Param('id') id: string,
    @Body() dto: ReorderProduccionQuotationLinesDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.reorderLinesUc.execute(
      id,
      applicationSlug ?? 'produccion',
      dto.lineIds,
    );
  }

  @Post(':id/lines')
  @ApiOperation({
    summary: 'Agregar línea (CATALOG o CUSTOM: crea la ficha a medida)',
  })
  addLine(
    @Param('id') id: string,
    @Body() dto: AddProduccionQuotationLineDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.addLineUc.execute(id, applicationSlug ?? 'produccion', dto);
  }

  @Patch(':id/lines/:lineId')
  @ApiOperation({ summary: 'Editar línea de la cotización' })
  updateLine(
    @Param('id') id: string,
    @Param('lineId') lineId: string,
    @Body() dto: UpdateProduccionQuotationLineDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.updateLineUc.execute(
      id,
      lineId,
      applicationSlug ?? 'produccion',
      dto,
    );
  }

  @Delete(':id/lines/:lineId')
  @ApiOperation({ summary: 'Eliminar línea de la cotización' })
  deleteLine(
    @Param('id') id: string,
    @Param('lineId') lineId: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.deleteLineUc.execute(
      id,
      lineId,
      applicationSlug ?? 'produccion',
    );
  }

  @Post(':id/send')
  @ApiOperation({ summary: 'Enviar cotización al cliente' })
  send(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.sendUc.execute(id, applicationSlug ?? 'produccion');
  }

  @Post(':id/accept')
  @ApiOperation({
    summary:
      'Aceptar cotización: congela costos y opcionalmente crea el pedido',
  })
  accept(
    @Param('id') id: string,
    @Body() dto: AcceptProduccionQuotationDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.acceptUc.execute(id, applicationSlug ?? 'produccion', dto);
  }

  @Post(':id/reject')
  @ApiOperation({ summary: 'Rechazar cotización con motivo' })
  reject(
    @Param('id') id: string,
    @Body() dto: RejectProduccionQuotationDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.rejectUc.execute(id, applicationSlug ?? 'produccion', dto);
  }

  @Post(':id/new-version')
  @ApiOperation({
    summary: 'Nueva versión en borrador (clona las fichas a medida)',
  })
  newVersion(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.newVersionUc.execute(id, applicationSlug ?? 'produccion');
  }

  @Post(':id/convert-to-order')
  @ApiOperation({ summary: 'Generar pedido desde cotización aceptada' })
  convertToOrder(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.convertUc.execute(id, applicationSlug ?? 'produccion');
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
