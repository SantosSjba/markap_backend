import { RequiresApplication } from '../../../../shared/presentation/decorators/application-access.decorators';
import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../../shared/presentation/guards/jwt-auth.guard';
import { GetProduccionDashboardUseCase } from '../../application/use-cases/produccion-reports/produccion-dashboard.use-case';

@ApiTags('Producción — Dashboard')
@RequiresApplication('produccion')
@Controller('produccion-dashboard')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth('JWT-auth')
export class ProduccionDashboardController {
  constructor(private readonly dashboardUc: GetProduccionDashboardUseCase) {}

  @Get()
  @ApiOperation({
    summary:
      'Dashboard: KPIs, ventas aceptadas por mes, OT por etapa, alertas y actividad reciente',
  })
  dashboard() {
    return this.dashboardUc.execute();
  }
}
