import { RequiresApplication } from '../../../../shared/presentation/decorators/application-access.decorators';
import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../../shared/presentation/guards/jwt-auth.guard';
import { ContabilidadConfigOperationsService } from '../../application/services/contabilidad-config-operations.service';
import {
  ContabilidadSetupDto,
  PatchDocumentSeriesDto,
  UpdateCompanyProfileDto,
  UpdateContabilidadSettingsDto,
} from '../dtos/contabilidad/contabilidad-config.dto';

@ApiTags('Contabilidad — Configuración')
@RequiresApplication('contabilidad')
@Controller('contabilidad-config')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth('JWT-auth')
export class ContabilidadConfigController {
  constructor(
    private readonly contabilidadConfig: ContabilidadConfigOperationsService,
  ) {}

  @Get('bootstrap')
  @ApiOperation({
    summary:
      'Contexto contable (solo lectura): empresa, entidades legales, periodos del año y series. Indica setupRequired si falta la configuración inicial',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'legalEntityId', required: false })
  @ApiQuery({
    name: 'year',
    required: false,
    description: 'Año fiscal para generar periodos',
  })
  bootstrap(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('legalEntityId') legalEntityId?: string,
    @Query('year') year?: string,
  ) {
    const parsedYear =
      year !== undefined && year !== '' ? Number(year) : undefined;
    return this.contabilidadConfig.bootstrap(
      applicationSlug,
      legalEntityId,
      parsedYear,
    );
  }

  @Post('setup')
  @ApiOperation({
    summary:
      'Configuración inicial (idempotente): catálogos, PCGE, tesorería, tributos y periodos del año anterior, actual y siguiente',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  setup(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: ContabilidadSetupDto,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    return this.contabilidadConfig.setup(
      applicationSlug,
      body.legalEntityId || undefined,
      body.year ? Number(body.year) : undefined,
      req.user?.sub ?? null,
    );
  }

  @Get('document-series')
  @ApiOperation({
    summary:
      'Series SUNAT configuradas con el siguiente número (sin reservarlo)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  listDocumentSeries(
    @Query('applicationSlug') applicationSlug: string | undefined,
  ) {
    return this.contabilidadConfig.listDocumentSeries(applicationSlug);
  }

  @Put('company')
  @ApiOperation({
    summary:
      'Datos de la empresa contable (RUC, razón social, domicilio fiscal)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  updateCompany(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: UpdateCompanyProfileDto,
  ) {
    return this.contabilidadConfig.updateCompanyProfile(applicationSlug, body);
  }

  @Put('settings')
  @ApiOperation({
    summary: 'Parámetros tributarios y contables (IGV, régimen, agentes SUNAT)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  updateSettings(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: UpdateContabilidadSettingsDto,
  ) {
    return this.contabilidadConfig.updateSettings(applicationSlug, body);
  }

  @Patch('document-series/:seriesKey')
  @ApiOperation({
    summary: 'Ajustar serie SUNAT y/o correlativo de comprobantes',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  patchDocumentSeries(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('seriesKey') seriesKey: string,
    @Body() body: PatchDocumentSeriesDto,
  ) {
    return this.contabilidadConfig.patchDocumentSeries(
      applicationSlug,
      seriesKey,
      body,
    );
  }

  @Get('document-series/:seriesKey/preview')
  @ApiQuery({ name: 'applicationSlug', required: false })
  previewDocumentNumber(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('seriesKey') seriesKey: string,
  ) {
    return this.contabilidadConfig.previewDocumentNumber(
      applicationSlug,
      seriesKey,
    );
  }
}
