import { RequiresApplication } from '../../../../shared/presentation/decorators/application-access.decorators';
import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../../shared/presentation/guards/jwt-auth.guard';
import {
  GetProduccionCollectionsReportUseCase,
  GetProduccionInventoryReportUseCase,
  GetProduccionProductionReportUseCase,
  GetProduccionProfitabilityReportUseCase,
  GetProduccionPurchasesReportUseCase,
  GetProduccionSalesReportUseCase,
} from '../../application/use-cases/produccion-reports/produccion-reports.use-cases';

@ApiTags('Producción — Reportes')
@RequiresApplication('produccion')
@Controller('produccion-reports')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth('JWT-auth')
export class ProduccionReportsController {
  constructor(
    private readonly salesUc: GetProduccionSalesReportUseCase,
    private readonly productionUc: GetProduccionProductionReportUseCase,
    private readonly profitabilityUc: GetProduccionProfitabilityReportUseCase,
    private readonly collectionsUc: GetProduccionCollectionsReportUseCase,
    private readonly inventoryUc: GetProduccionInventoryReportUseCase,
    private readonly purchasesUc: GetProduccionPurchasesReportUseCase,
  ) {}

  @Get('sales')
  @ApiOperation({
    summary:
      'Ventas: cotizado vs aceptado por moneda, serie mensual, por cliente y por categoría',
  })
  @ApiQuery({ name: 'from', required: false, description: 'YYYY-MM-DD (Lima)' })
  @ApiQuery({ name: 'to', required: false, description: 'YYYY-MM-DD (Lima)' })
  sales(@Query('from') from?: string, @Query('to') to?: string) {
    return this.salesUc.execute(from, to);
  }

  @Get('production')
  @ApiOperation({
    summary:
      'Producción: OT terminadas por mes, días promedio por etapa, a tiempo y atrasadas',
  })
  @ApiQuery({ name: 'from', required: false, description: 'YYYY-MM-DD (Lima)' })
  @ApiQuery({ name: 'to', required: false, description: 'YYYY-MM-DD (Lima)' })
  production(@Query('from') from?: string, @Query('to') to?: string) {
    return this.productionUc.execute(from, to);
  }

  @Get('profitability')
  @ApiOperation({
    summary:
      'Rentabilidad en moneda base: por pedido (estimado vs real) y por mueble',
  })
  @ApiQuery({ name: 'from', required: false, description: 'YYYY-MM-DD (Lima)' })
  @ApiQuery({ name: 'to', required: false, description: 'YYYY-MM-DD (Lima)' })
  profitability(@Query('from') from?: string, @Query('to') to?: string) {
    return this.profitabilityUc.execute(from, to);
  }

  @Get('collections')
  @ApiOperation({
    summary:
      'Cobranzas: cobrado y pendiente por moneda, antigüedad y principales deudores',
  })
  @ApiQuery({ name: 'from', required: false, description: 'YYYY-MM-DD (Lima)' })
  @ApiQuery({ name: 'to', required: false, description: 'YYYY-MM-DD (Lima)' })
  collections(@Query('from') from?: string, @Query('to') to?: string) {
    return this.collectionsUc.execute(from, to);
  }

  @Get('inventory')
  @ApiOperation({
    summary:
      'Almacén: valorizado (costo promedio), bajo mínimo, consumo por material y rotación',
  })
  @ApiQuery({ name: 'from', required: false, description: 'YYYY-MM-DD (Lima)' })
  @ApiQuery({ name: 'to', required: false, description: 'YYYY-MM-DD (Lima)' })
  inventory(@Query('from') from?: string, @Query('to') to?: string) {
    return this.inventoryUc.execute(from, to);
  }

  @Get('purchases')
  @ApiOperation({
    summary:
      'Compras: recibido por proveedor y moneda, pendiente por recibir por moneda',
  })
  @ApiQuery({ name: 'from', required: false, description: 'YYYY-MM-DD (Lima)' })
  @ApiQuery({ name: 'to', required: false, description: 'YYYY-MM-DD (Lima)' })
  purchases(@Query('from') from?: string, @Query('to') to?: string) {
    return this.purchasesUc.execute(from, to);
  }
}
