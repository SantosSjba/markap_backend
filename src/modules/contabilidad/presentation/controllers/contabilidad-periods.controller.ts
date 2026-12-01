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
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { JwtAuthGuard } from '../../../../shared/presentation/guards/jwt-auth.guard';
import { ContabilidadPeriodOperationsService } from '../../application/services/contabilidad-period-operations.service';
import {
  CreateYearPeriodsDto,
  SetPeriodStatusDto,
} from '../dtos/contabilidad/contabilidad-closing.dto';
import {
  CreateContabilidadCostCenterDto,
  UpdateContabilidadCostCenterDto,
} from '../dtos/contabilidad/contabilidad-cost-centers.dto';

@ApiTags('Contabilidad — Periodos y centros de costo')
@RequiresApplication('contabilidad')
@Controller()
@UseGuards(JwtAuthGuard)
@ApiBearerAuth('JWT-auth')
export class ContabilidadPeriodsController {
  constructor(
    private readonly operations: ContabilidadPeriodOperationsService,
  ) {}

  @Get('contabilidad-periods')
  @ApiOperation({
    summary:
      'Listar periodos del año (solo lectura; crear con POST contabilidad-periods/year)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'year', required: false })
  @ApiQuery({ name: 'legalEntityId', required: false })
  listPeriods(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('year') year?: string,
    @Query('legalEntityId') legalEntityId?: string,
  ) {
    const y = year ? Number(year) : undefined;
    return this.operations.listPeriods(applicationSlug, y, legalEntityId);
  }

  @Post('contabilidad-periods/year')
  @ApiOperation({ summary: 'Crear los 12 periodos de un año (los que falten)' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  createYearPeriods(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: CreateYearPeriodsDto,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    return this.operations.createYearPeriods(
      applicationSlug,
      Number(body.year),
      body.legalEntityId ?? undefined,
      req.user?.sub ?? null,
    );
  }

  @Patch('contabilidad-periods/:id/status')
  @ApiOperation({
    summary:
      'Cerrar o reabrir periodo (aplica el checklist de cierre; reabrir exige motivo)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  setPeriodStatus(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('id') id: string,
    @Body() body: SetPeriodStatusDto,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    return this.operations.setPeriodStatus(
      applicationSlug,
      id,
      body.status,
      req.user?.sub ?? null,
      body.reason ?? undefined,
    );
  }

  @Get('contabilidad-cost-centers')
  @ApiOperation({ summary: 'Listar centros de costo' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'search', required: false })
  listCostCenters(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('search') search?: string,
  ) {
    return this.operations.listCostCenters(applicationSlug, search);
  }

  @Post('contabilidad-cost-centers')
  @ApiOperation({ summary: 'Crear centro de costo' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  createCostCenter(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: CreateContabilidadCostCenterDto,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    return this.operations.createCostCenter(
      applicationSlug,
      body,
      req.user?.sub ?? null,
    );
  }

  @Post('contabilidad-cost-centers/defaults')
  @ApiOperation({
    summary: 'Crear los centros de costo por defecto (si no hay ninguno)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  createDefaultCostCenters(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    return this.operations.createDefaultCostCenters(
      applicationSlug,
      req.user?.sub ?? null,
    );
  }

  @Patch('contabilidad-cost-centers/:id')
  @ApiOperation({ summary: 'Actualizar centro de costo' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  updateCostCenter(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('id') id: string,
    @Body() body: UpdateContabilidadCostCenterDto,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    return this.operations.updateCostCenter(
      applicationSlug,
      id,
      body,
      req.user?.sub ?? null,
    );
  }

  @Patch('contabilidad-cost-centers/:id/deactivate')
  @ApiOperation({ summary: 'Desactivar centro de costo' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  deactivateCostCenter(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('id') id: string,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    return this.operations.deactivateCostCenter(
      applicationSlug,
      id,
      req.user?.sub ?? null,
    );
  }
}
