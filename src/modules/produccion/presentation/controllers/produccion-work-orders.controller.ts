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
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../../shared/presentation/guards/jwt-auth.guard';
import { parseIntegerQuery } from '../../../../shared/utils/parse-integer-query.util';
import {
  CancelProduccionWorkOrderUseCase,
  CloseProduccionWorkOrderUseCase,
  ConsumeProduccionWorkOrderMaterialsUseCase,
  CreateProduccionWorkOrderUseCase,
  DeleteProduccionWorkOrderUseCase,
  GetProduccionWorkOrderByIdUseCase,
  GetProduccionWorkOrderCostSummaryUseCase,
  GetProduccionWorkOrderStatsUseCase,
  ListProduccionWorkOrdersUseCase,
  ProduccionWorkOrderExpensesUseCases,
  ProduccionWorkOrderLaborLogsUseCases,
  ProduccionWorkOrderMaterialLinesUseCases,
  ProposeProduccionWorkOrderConsumptionUseCase,
  ReturnProduccionWorkOrderMaterialsUseCase,
  StartProduccionWorkOrderUseCase,
  UpdateProduccionWorkOrderStageUseCase,
  UpdateProduccionWorkOrderUseCase,
} from '../../application/use-cases/produccion-work-orders/produccion-work-orders.use-cases';
import type {
  ProduccionWorkOrderKind,
  ProduccionWorkOrderPriority,
  ProduccionWorkOrderStatus,
} from '../../domain/repositories/produccion-work-order.repository';
import {
  CloseProduccionWorkOrderDto,
  ConsumeProduccionWorkOrderMaterialsDto,
  CreateProduccionWorkOrderDto,
  CreateProduccionWorkOrderExpenseDto,
  CreateProduccionWorkOrderLaborLogDto,
  CreateProduccionWorkOrderMaterialLineDto,
  ReturnProduccionWorkOrderMaterialsDto,
  UpdateProduccionWorkOrderDto,
  UpdateProduccionWorkOrderExpenseDto,
  UpdateProduccionWorkOrderLaborLogDto,
  UpdateProduccionWorkOrderMaterialLineDto,
  UpdateProduccionWorkOrderStageDto,
} from '../dtos/produccion-work-orders/work-order.dto';

const STATUSES: readonly ProduccionWorkOrderStatus[] = [
  'PENDING',
  'IN_PROGRESS',
  'COMPLETED',
  'CANCELLED',
];
const PRIORITIES: readonly ProduccionWorkOrderPriority[] = [
  'LOW',
  'NORMAL',
  'HIGH',
  'URGENT',
];
const KINDS: readonly ProduccionWorkOrderKind[] = ['ORDER', 'STOCK'];

/** `status=PENDING,IN_PROGRESS` o `status=PENDING&status=IN_PROGRESS`. */
function parseStatuses(
  v: string | string[] | undefined,
): ProduccionWorkOrderStatus[] | undefined {
  const list = (Array.isArray(v) ? v : [v ?? ''])
    .flatMap((x) => x.split(','))
    .map((x) => x.trim().toUpperCase())
    .filter((x): x is ProduccionWorkOrderStatus =>
      (STATUSES as readonly string[]).includes(x),
    );
  return list.length ? [...new Set(list)] : undefined;
}

function pick<T extends string>(
  v: string | undefined,
  allowed: readonly T[],
): T | undefined {
  const x = v?.trim().toUpperCase();
  return x && (allowed as readonly string[]).includes(x) ? (x as T) : undefined;
}

@ApiTags('Producción — Órdenes de trabajo')
@RequiresApplication('produccion')
@Controller('produccion-work-orders')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth('JWT-auth')
export class ProduccionWorkOrdersController {
  constructor(
    private readonly listUc: ListProduccionWorkOrdersUseCase,
    private readonly statsUc: GetProduccionWorkOrderStatsUseCase,
    private readonly getByIdUc: GetProduccionWorkOrderByIdUseCase,
    private readonly createUc: CreateProduccionWorkOrderUseCase,
    private readonly updateUc: UpdateProduccionWorkOrderUseCase,
    private readonly startUc: StartProduccionWorkOrderUseCase,
    private readonly updateStageUc: UpdateProduccionWorkOrderStageUseCase,
    private readonly closeUc: CloseProduccionWorkOrderUseCase,
    private readonly cancelUc: CancelProduccionWorkOrderUseCase,
    private readonly consumeUc: ConsumeProduccionWorkOrderMaterialsUseCase,
    private readonly returnUc: ReturnProduccionWorkOrderMaterialsUseCase,
    private readonly proposeUc: ProposeProduccionWorkOrderConsumptionUseCase,
    private readonly costSummaryUc: GetProduccionWorkOrderCostSummaryUseCase,
    private readonly materialLinesUc: ProduccionWorkOrderMaterialLinesUseCases,
    private readonly laborLogsUc: ProduccionWorkOrderLaborLogsUseCases,
    private readonly expensesUc: ProduccionWorkOrderExpensesUseCases,
    private readonly deleteUc: DeleteProduccionWorkOrderUseCase,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Listar órdenes de trabajo' })
  list(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('status') status?: string | string[],
    @Query('stageKey') stageKey?: string,
    @Query('stage') stage?: string,
    @Query('kind') kind?: string,
    @Query('clientId') clientId?: string,
    @Query('priority') priority?: string,
    @Query('assignedTo') assignedTo?: string,
    @Query('overdue') overdue?: string,
  ) {
    return this.listUc.execute({
      applicationSlug: applicationSlug ?? 'produccion',
      page: Math.max(1, parseIntegerQuery(page, 1, 1, 1000000)),
      limit: Math.min(100, Math.max(1, parseIntegerQuery(limit, 20, 1, 100))),
      search: search?.trim() || undefined,
      statuses: parseStatuses(status),
      stageKey: (stageKey ?? stage)?.trim() || undefined,
      kind: pick(kind, KINDS),
      clientId: clientId?.trim() || undefined,
      priority: pick(priority, PRIORITIES),
      assignedTo: assignedTo?.trim() || undefined,
      overdue: overdue === 'true' || overdue === '1',
    });
  }

  @Get('stats')
  @ApiOperation({ summary: 'Estadísticas de OT' })
  stats(@Query('applicationSlug') applicationSlug?: string) {
    return this.statsUc.execute(applicationSlug ?? 'produccion');
  }

  @Post()
  @ApiOperation({
    summary: 'Nueva OT de stock (mueble de catálogo × cantidad)',
  })
  create(
    @Body() dto: CreateProduccionWorkOrderDto,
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
  update(
    @Param('id') id: string,
    @Body() dto: UpdateProduccionWorkOrderDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.updateUc.execute(id, applicationSlug ?? 'produccion', dto);
  }

  @Post(':id/start')
  @ApiOperation({ summary: 'Iniciar producción' })
  start(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.startUc.execute(id, applicationSlug ?? 'produccion');
  }

  @Patch(':id/stages/:stageId')
  @ApiOperation({ summary: 'Actualizar etapa (asignar, completar)' })
  updateStage(
    @Param('id') id: string,
    @Param('stageId') stageId: string,
    @Body() dto: UpdateProduccionWorkOrderStageDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.updateStageUc.execute(
      id,
      stageId,
      applicationSlug ?? 'produccion',
      dto,
    );
  }

  @Post(':id/close')
  @ApiOperation({
    summary: 'Cerrar OT (etapas completas; pedido listo o ingreso a stock)',
  })
  close(
    @Param('id') id: string,
    @Body() dto: CloseProduccionWorkOrderDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.closeUc.execute(id, applicationSlug ?? 'produccion', dto);
  }

  @Post(':id/complete')
  @ApiOperation({ summary: 'Alias de close (compatibilidad)' })
  complete(
    @Param('id') id: string,
    @Body() dto: CloseProduccionWorkOrderDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.closeUc.execute(id, applicationSlug ?? 'produccion', dto);
  }

  @Post(':id/cancel')
  cancel(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.cancelUc.execute(id, applicationSlug ?? 'produccion');
  }

  @Get(':id/cost-summary')
  @ApiOperation({ summary: 'Costo estimado vs real (moneda base)' })
  costSummary(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.costSummaryUc.execute(id, applicationSlug ?? 'produccion');
  }

  @Get(':id/propose-consumption')
  @ApiOperation({ summary: 'Consumo propuesto: planificado − consumido' })
  proposeConsumption(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.proposeUc.execute(id, applicationSlug ?? 'produccion');
  }

  @Post(':id/consume-materials')
  @ApiOperation({
    summary: 'Registrar consumo de materiales (salida inventario)',
  })
  consumeMaterials(
    @Param('id') id: string,
    @Body() dto: ConsumeProduccionWorkOrderMaterialsDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.consumeUc.execute(id, applicationSlug ?? 'produccion', dto);
  }

  @Post(':id/return-materials')
  @ApiOperation({ summary: 'Devolver materiales al almacén (RETURN)' })
  returnMaterials(
    @Param('id') id: string,
    @Body() dto: ReturnProduccionWorkOrderMaterialsDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.returnUc.execute(id, applicationSlug ?? 'produccion', dto);
  }

  @Post(':id/material-lines')
  @ApiOperation({ summary: 'Agregar material a la lista de la OT' })
  addMaterialLine(
    @Param('id') id: string,
    @Body() dto: CreateProduccionWorkOrderMaterialLineDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.materialLinesUc.add(id, applicationSlug ?? 'produccion', dto);
  }

  @Patch(':id/material-lines/:lineId')
  updateMaterialLine(
    @Param('id') id: string,
    @Param('lineId') lineId: string,
    @Body() dto: UpdateProduccionWorkOrderMaterialLineDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.materialLinesUc.update(
      id,
      lineId,
      applicationSlug ?? 'produccion',
      dto,
    );
  }

  @Delete(':id/material-lines/:lineId')
  deleteMaterialLine(
    @Param('id') id: string,
    @Param('lineId') lineId: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.materialLinesUc.delete(
      id,
      lineId,
      applicationSlug ?? 'produccion',
    );
  }

  @Get(':id/labor-logs')
  @ApiOperation({ summary: 'Horas registradas en la OT' })
  listLaborLogs(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.laborLogsUc.list(id, applicationSlug ?? 'produccion');
  }

  @Post(':id/labor-logs')
  addLaborLog(
    @Param('id') id: string,
    @Body() dto: CreateProduccionWorkOrderLaborLogDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.laborLogsUc.add(id, applicationSlug ?? 'produccion', dto);
  }

  @Patch(':id/labor-logs/:logId')
  updateLaborLog(
    @Param('id') id: string,
    @Param('logId') logId: string,
    @Body() dto: UpdateProduccionWorkOrderLaborLogDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.laborLogsUc.update(
      id,
      logId,
      applicationSlug ?? 'produccion',
      dto,
    );
  }

  @Delete(':id/labor-logs/:logId')
  deleteLaborLog(
    @Param('id') id: string,
    @Param('logId') logId: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.laborLogsUc.delete(id, logId, applicationSlug ?? 'produccion');
  }

  @Get(':id/expenses')
  @ApiOperation({ summary: 'Gastos de la OT (tercerizados, flete)' })
  listExpenses(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.expensesUc.list(id, applicationSlug ?? 'produccion');
  }

  @Post(':id/expenses')
  addExpense(
    @Param('id') id: string,
    @Body() dto: CreateProduccionWorkOrderExpenseDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.expensesUc.add(id, applicationSlug ?? 'produccion', dto);
  }

  @Patch(':id/expenses/:expenseId')
  updateExpense(
    @Param('id') id: string,
    @Param('expenseId') expenseId: string,
    @Body() dto: UpdateProduccionWorkOrderExpenseDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.expensesUc.update(
      id,
      expenseId,
      applicationSlug ?? 'produccion',
      dto,
    );
  }

  @Delete(':id/expenses/:expenseId')
  deleteExpense(
    @Param('id') id: string,
    @Param('expenseId') expenseId: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.expensesUc.delete(
      id,
      expenseId,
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
