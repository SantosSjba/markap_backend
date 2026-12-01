import { RequiresApplication } from '../../../../shared/presentation/decorators/application-access.decorators';
import {
  Body,
  Controller,
  Get,
  Param,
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
import { ContabilidadClosingOperationsService } from '../../application/services/contabilidad-closing-operations.service';
import {
  ClosePeriodDto,
  ReopenPeriodDto,
} from '../dtos/contabilidad/contabilidad-closing.dto';

@ApiTags('Contabilidad — Cierre de periodos')
@RequiresApplication('contabilidad')
@Controller('contabilidad-closing')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth('JWT-auth')
export class ContabilidadClosingController {
  constructor(private readonly closing: ContabilidadClosingOperationsService) {}

  @Get(':periodId/preview')
  @ApiOperation({ summary: 'Checklist y vista previa antes del cierre' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  getPreview(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('periodId') periodId: string,
  ) {
    return this.closing.getClosingPreview(applicationSlug, periodId);
  }

  @Post(':periodId/close')
  @ApiOperation({
    summary:
      'Cerrar periodo tras validar el checklist (diciembre: cierre del ejercicio y apertura)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  closePeriod(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('periodId') periodId: string,
    @Body() body: ClosePeriodDto,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    return this.closing.closePeriod(applicationSlug, periodId, {
      revalueFx: body?.revalueFx === true,
      userId: req.user?.sub ?? null,
    });
  }

  @Post(':periodId/reopen')
  @ApiOperation({
    summary:
      'Reabrir periodo con motivo (solo si no hay periodos posteriores cerrados)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  reopenPeriod(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('periodId') periodId: string,
    @Body() body: ReopenPeriodDto,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    return this.closing.reopenPeriod(
      applicationSlug,
      periodId,
      body.reason,
      req.user?.sub ?? null,
    );
  }

  @Get(':periodId/fx-revaluation')
  @ApiOperation({
    summary: 'Calcular la diferencia de cambio al cierre (sin registrar)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  previewFxRevaluation(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('periodId') periodId: string,
  ) {
    return this.closing.previewFxRevaluation(applicationSlug, periodId);
  }

  @Post(':periodId/fx-revaluation')
  @ApiOperation({
    summary: 'Registrar el asiento de diferencia de cambio (676/776)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  postFxRevaluation(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('periodId') periodId: string,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    return this.closing.postFxRevaluation(
      applicationSlug,
      periodId,
      req.user?.sub ?? null,
    );
  }
}
