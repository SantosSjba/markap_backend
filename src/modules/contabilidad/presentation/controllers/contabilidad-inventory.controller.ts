import { RequiresApplication } from '../../../../shared/presentation/decorators/application-access.decorators';
import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import {
  JwtAuthGuard,
  type AuthenticatedRequest,
} from '../../../../shared/presentation/guards/jwt-auth.guard';
import { ContabilidadInventoryOperationsService } from '../../application/services/contabilidad-inventory-operations.service';
import {
  AnnulInventoryMovementDto,
  CreateInventoryItemDto,
  CreateInventoryMovementDto,
  UpdateInventoryItemDto,
} from '../dtos/contabilidad/contabilidad-inventory.dto';

const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

@ApiTags('Contabilidad — Inventario permanente')
@RequiresApplication('contabilidad')
@Controller('contabilidad-inventory')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth('JWT-auth')
export class ContabilidadInventoryController {
  constructor(
    private readonly inventory: ContabilidadInventoryOperationsService,
  ) {}

  @Get('catalog')
  @ApiOperation({
    summary:
      'Etiquetas: tipos, motivos, tabla 12, tabla 5, métodos y contrapartidas',
  })
  getCatalog() {
    return this.inventory.getCatalog();
  }

  @Get('items')
  @ApiOperation({ summary: 'Listar ítems de inventario' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'legalEntityId', required: false })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'accountId', required: false })
  @ApiQuery({ name: 'activeOnly', required: false, type: Boolean })
  @ApiQuery({
    name: 'stockStatus',
    required: false,
    enum: ['OUT', 'LOW', 'OK'],
    description: 'OUT sin stock · LOW bajo mínimo · OK con stock',
  })
  listItems(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('search') search?: string,
    @Query('accountId') accountId?: string,
    @Query('activeOnly') activeOnly?: string,
    @Query('legalEntityId') legalEntityId?: string,
    @Query('stockStatus') stockStatus?: string,
  ) {
    const status = stockStatus?.trim().toUpperCase();
    return this.inventory.listItems(applicationSlug, {
      legalEntityId: legalEntityId?.trim() || undefined,
      search,
      accountId,
      activeOnly: activeOnly !== 'false',
      stockStatus:
        status === 'OUT' || status === 'LOW' || status === 'OK'
          ? status
          : undefined,
    });
  }

  @Get('items/:id')
  @ApiOperation({ summary: 'Detalle de ítem' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  getItem(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('id') id: string,
  ) {
    return this.inventory.getItem(applicationSlug, id);
  }

  @Post('items')
  @ApiOperation({ summary: 'Registrar ítem de inventario' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  createItem(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: CreateInventoryItemDto,
  ) {
    return this.inventory.createItem(applicationSlug, body);
  }

  @Patch('items/:id')
  @ApiOperation({
    summary:
      'Actualizar ítem (método de costeo y cuenta bloqueados si hay movimientos)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  updateItem(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('id') id: string,
    @Body() body: UpdateInventoryItemDto,
  ) {
    return this.inventory.updateItem(applicationSlug, id, body);
  }

  @Get('movements')
  @ApiOperation({ summary: 'Listar movimientos de inventario' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'legalEntityId', required: false })
  @ApiQuery({ name: 'periodId', required: false })
  @ApiQuery({ name: 'itemId', required: false })
  @ApiQuery({ name: 'movementType', required: false })
  @ApiQuery({ name: 'reason', required: false })
  @ApiQuery({ name: 'status', required: false })
  @ApiQuery({ name: 'dateFrom', required: false })
  @ApiQuery({ name: 'dateTo', required: false })
  listMovements(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('periodId') periodId?: string,
    @Query('itemId') itemId?: string,
    @Query('movementType') movementType?: string,
    @Query('legalEntityId') legalEntityId?: string,
    @Query('reason') reason?: string,
    @Query('status') status?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    return this.inventory.listMovements(applicationSlug, {
      legalEntityId: legalEntityId?.trim() || undefined,
      periodId: periodId?.trim() || undefined,
      itemId: itemId?.trim() || undefined,
      movementType: movementType?.trim() || undefined,
      reason: reason?.trim() || undefined,
      status: status?.trim() || undefined,
      dateFrom: dateFrom?.trim() || undefined,
      dateTo: dateTo?.trim() || undefined,
    });
  }

  @Post('movements')
  @ApiOperation({
    summary:
      'Registrar movimiento (fecha en periodo abierto, orden cronológico) con asiento PCGE automático',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  createMovement(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: CreateInventoryMovementDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.inventory.createMovement(applicationSlug, body, req.user?.sub);
  }

  @Post('movements/:id/annul')
  @ApiOperation({
    summary:
      'Anular el último movimiento vigente del ítem y revertir su asiento (kárdex y diario quedan sincronizados)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  annulMovement(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('id') id: string,
    @Body() body: AnnulInventoryMovementDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.inventory.annulMovement(
      applicationSlug,
      id,
      body,
      req.user?.sub,
    );
  }

  @Get('items/:id/kardex')
  @ApiOperation({
    summary: 'Kárdex valorizado del ítem con saldo inicial y final',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'periodId', required: false })
  @ApiQuery({ name: 'dateFrom', required: false })
  @ApiQuery({ name: 'dateTo', required: false })
  getKardex(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('id') id: string,
    @Query('periodId') periodId?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    return this.inventory.getKardex(applicationSlug, id, {
      periodId,
      dateFrom,
      dateTo,
    });
  }

  @Get('valued-balance')
  @ApiOperation({
    summary:
      'Inventario valorizado al cierre del periodo, con cuadre contra las cuentas 20–28',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'periodId', required: false })
  @ApiQuery({ name: 'legalEntityId', required: false })
  @ApiQuery({ name: 'asOf', required: false })
  getValuedBalance(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('periodId') periodId?: string,
    @Query('legalEntityId') legalEntityId?: string,
    @Query('asOf') asOf?: string,
  ) {
    return this.inventory.getValuedBalance(applicationSlug, {
      periodId,
      legalEntityId,
      asOf,
    });
  }

  @Get('valued-balance/export/excel')
  @ApiOperation({ summary: 'Exportar inventario valorizado a Excel' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'periodId', required: false })
  @ApiQuery({ name: 'legalEntityId', required: false })
  @ApiQuery({ name: 'asOf', required: false })
  async exportValuedBalance(
    @Res() res: Response,
    @Query('applicationSlug') applicationSlug?: string,
    @Query('periodId') periodId?: string,
    @Query('legalEntityId') legalEntityId?: string,
    @Query('asOf') asOf?: string,
  ) {
    const { buffer, fileName } = await this.inventory.exportValuedBalance(
      applicationSlug,
      { periodId, legalEntityId, asOf },
    );
    res.setHeader('Content-Type', XLSX_MIME);
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.send(buffer);
  }

  @Get('format-13-1')
  @ApiOperation({
    summary:
      'Registro de inventario permanente valorizado (formato 13.1) del periodo',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'periodId', required: true })
  @ApiQuery({ name: 'itemId', required: false })
  getFormat131(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('periodId') periodId?: string,
    @Query('itemId') itemId?: string,
  ) {
    return this.inventory.getFormat131(applicationSlug, periodId, itemId);
  }

  @Get('format-13-1/export/excel')
  @ApiOperation({ summary: 'Exportar el formato 13.1 a Excel' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'periodId', required: true })
  @ApiQuery({ name: 'itemId', required: false })
  async exportFormat131(
    @Res() res: Response,
    @Query('applicationSlug') applicationSlug?: string,
    @Query('periodId') periodId?: string,
    @Query('itemId') itemId?: string,
  ) {
    const { buffer, fileName } = await this.inventory.exportFormat131(
      applicationSlug,
      periodId,
      itemId,
    );
    res.setHeader('Content-Type', XLSX_MIME);
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.send(buffer);
  }
}
