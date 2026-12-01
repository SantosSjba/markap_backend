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
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { GetProduccionOrderStatsUseCase } from '../../application/use-cases/produccion-reports/produccion-stats.use-cases';
import { JwtAuthGuard } from '../../../../shared/presentation/guards/jwt-auth.guard';
import { parseIntegerQuery } from '../../../../shared/utils/parse-integer-query.util';
import {
  AddProduccionOrderLineUseCase,
  CancelProduccionOrderUseCase,
  ConfirmProduccionOrderUseCase,
  CreateProduccionOrderPaymentUseCase,
  CreateProduccionOrderUseCase,
  CreateWorkOrderFromProduccionOrderUseCase,
  DeleteProduccionOrderLineUseCase,
  DeleteProduccionOrderUseCase,
  GetProduccionOrderByIdUseCase,
  GetProduccionOrderMaterialRequirementsUseCase,
  ListProduccionOrderPaymentsUseCase,
  ListProduccionOrdersUseCase,
  MarkProduccionOrderReadyUseCase,
  SuggestProduccionOrderPurchasesUseCase,
  UpdateProduccionOrderLineUseCase,
  UpdateProduccionOrderPaymentUseCase,
  UpdateProduccionOrderUseCase,
  VoidProduccionOrderPaymentUseCase,
} from '../../application/use-cases/produccion-sales/produccion-orders.use-cases';
import type { ProduccionCurrencyCode } from '../../domain/repositories/produccion-config.repository';
import type { ProduccionOrderStatus } from '../../domain/repositories/produccion-sales.repository';
import {
  AddProduccionOrderLineDto,
  CancelProduccionOrderDto,
  CreateProduccionOrderDto,
  CreateProduccionOrderPaymentDto,
  UpdateProduccionOrderDto,
  UpdateProduccionOrderLineDto,
  UpdateProduccionOrderPaymentDto,
  VoidProduccionOrderPaymentDto,
} from '../dtos/produccion-sales/sales.dto';
import { ProduccionDecisionRequiredFilter } from '../filters/produccion-decision-required.filter';

const STATUSES: ProduccionOrderStatus[] = [
  'PENDING',
  'CONFIRMED',
  'IN_PRODUCTION',
  'READY',
  'DELIVERED',
  'CANCELLED',
];
const CURRENCIES: ProduccionCurrencyCode[] = ['PEN', 'USD', 'EUR'];

@ApiTags('Producción — Pedidos')
@RequiresApplication('produccion')
@Controller('produccion-orders')
@UseGuards(JwtAuthGuard)
@UseFilters(ProduccionDecisionRequiredFilter)
@ApiBearerAuth('JWT-auth')
export class ProduccionOrdersController {
  constructor(
    private readonly listUc: ListProduccionOrdersUseCase,
    private readonly getByIdUc: GetProduccionOrderByIdUseCase,
    private readonly createUc: CreateProduccionOrderUseCase,
    private readonly updateUc: UpdateProduccionOrderUseCase,
    private readonly addLineUc: AddProduccionOrderLineUseCase,
    private readonly updateLineUc: UpdateProduccionOrderLineUseCase,
    private readonly deleteLineUc: DeleteProduccionOrderLineUseCase,
    private readonly confirmUc: ConfirmProduccionOrderUseCase,
    private readonly createWorkOrderUc: CreateWorkOrderFromProduccionOrderUseCase,
    private readonly markReadyUc: MarkProduccionOrderReadyUseCase,
    private readonly cancelUc: CancelProduccionOrderUseCase,
    private readonly deleteUc: DeleteProduccionOrderUseCase,
    private readonly listPaymentsUc: ListProduccionOrderPaymentsUseCase,
    private readonly createPaymentUc: CreateProduccionOrderPaymentUseCase,
    private readonly updatePaymentUc: UpdateProduccionOrderPaymentUseCase,
    private readonly voidPaymentUc: VoidProduccionOrderPaymentUseCase,
    private readonly requirementsUc: GetProduccionOrderMaterialRequirementsUseCase,
    private readonly purchaseSuggestionUc: SuggestProduccionOrderPurchasesUseCase,
    private readonly statsUc: GetProduccionOrderStatsUseCase,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Listar pedidos' })
  list(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('clientId') clientId?: string,
    @Query('currency') currency?: string,
    @Query('furnitureId') furnitureId?: string,
    @Query('overdue') overdue?: string,
  ) {
    const st = status?.trim().toUpperCase() as ProduccionOrderStatus;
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
      overdue: ['true', '1'].includes(overdue?.trim().toLowerCase() ?? ''),
    });
  }

  @Post()
  @ApiOperation({ summary: 'Crear pedido directo (sin cotización)' })
  create(
    @Body() dto: CreateProduccionOrderDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.createUc.execute(applicationSlug ?? 'produccion', dto);
  }

  @Get('stats')
  @ApiOperation({
    summary:
      'KPIs: activos, en producción, listos, atrasados y por cobrar por moneda',
  })
  stats() {
    return this.statsUc.execute();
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
    @Body() dto: UpdateProduccionOrderDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.updateUc.execute(id, applicationSlug ?? 'produccion', dto);
  }

  @Post(':id/lines')
  @ApiOperation({ summary: 'Agregar línea (solo pedido pendiente)' })
  addLine(
    @Param('id') id: string,
    @Body() dto: AddProduccionOrderLineDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.addLineUc.execute(id, applicationSlug ?? 'produccion', dto);
  }

  @Patch(':id/lines/:lineId')
  updateLine(
    @Param('id') id: string,
    @Param('lineId') lineId: string,
    @Body() dto: UpdateProduccionOrderLineDto,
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

  @Post(':id/confirm')
  @ApiOperation({
    summary: 'Confirmar pedido (congela costos estimados y costo de stock)',
  })
  confirm(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.confirmUc.execute(id, applicationSlug ?? 'produccion');
  }

  @Post(':id/create-work-order')
  @ApiOperation({ summary: 'Generar orden de trabajo desde pedido' })
  createWorkOrder(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.createWorkOrderUc.execute(id, applicationSlug ?? 'produccion');
  }

  @Post(':id/mark-ready')
  @ApiOperation({ summary: 'Marcar pedido listo para entrega' })
  markReady(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.markReadyUc.execute(id, applicationSlug ?? 'produccion');
  }

  @Post(':id/cancel')
  @ApiOperation({
    summary:
      'Cancelar pedido (con cobros exige refundDecision; si falta responde 409 requiresRefundDecision)',
  })
  cancel(
    @Param('id') id: string,
    @Body() dto: CancelProduccionOrderDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.cancelUc.execute(id, applicationSlug ?? 'produccion', dto);
  }

  @Get(':id/payments')
  @ApiOperation({ summary: 'Pagos del pedido con balance' })
  listPayments(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.listPaymentsUc.execute(id, applicationSlug ?? 'produccion');
  }

  @Post(':id/payments')
  @ApiOperation({ summary: 'Registrar pago (en la moneda del pedido)' })
  createPayment(
    @Param('id') id: string,
    @Body() dto: CreateProduccionOrderPaymentDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.createPaymentUc.execute(
      id,
      applicationSlug ?? 'produccion',
      dto,
    );
  }

  @Patch(':id/payments/:paymentId')
  updatePayment(
    @Param('id') id: string,
    @Param('paymentId') paymentId: string,
    @Body() dto: UpdateProduccionOrderPaymentDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.updatePaymentUc.execute(
      id,
      paymentId,
      applicationSlug ?? 'produccion',
      dto,
    );
  }

  @Post(':id/payments/:paymentId/void')
  @ApiOperation({ summary: 'Anular pago (queda como VOID, no se borra)' })
  voidPayment(
    @Param('id') id: string,
    @Param('paymentId') paymentId: string,
    @Body() dto: VoidProduccionOrderPaymentDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.voidPaymentUc.execute(
      id,
      paymentId,
      applicationSlug ?? 'produccion',
      dto,
    );
  }

  @Get(':id/material-requirements')
  @ApiOperation({
    summary:
      'Requerimiento de materiales: necesario, stock, comprometido y faltante',
  })
  materialRequirements(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.requirementsUc.execute(id, applicationSlug ?? 'produccion');
  }

  @Post(':id/purchase-suggestion')
  @ApiOperation({
    summary: 'Crear OC en borrador por proveedor para el faltante',
  })
  purchaseSuggestion(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.purchaseSuggestionUc.execute(
      id,
      applicationSlug ?? 'produccion',
    );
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
