import { RequiresApplication } from '../../../../shared/presentation/decorators/application-access.decorators';
import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import {
  FurnitureCategoriesDto,
  ProduccionNumberingDto,
  ProduccionUnitsDto,
  ProductionStagesDto,
} from '../../../../shared/presentation/dtos/configuracion/produccion-config-requests.dto';
import {
  ProduccionDocumentTypesDto,
  ProduccionMaterialCategoriesDto,
  ProduccionPaymentMethodsDto,
  ProduccionSettingsDto,
} from '../dtos/produccion-config/produccion-config.dto';
import { JwtAuthGuard } from '../../../../shared/presentation/guards/jwt-auth.guard';
import { ProduccionConfigOperationsService } from '../../application/services/produccion-config-operations.service';

@ApiTags('Producción — Configuración')
@RequiresApplication('produccion')
@Controller('produccion-config')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth('JWT-auth')
export class ProduccionConfigController {
  constructor(
    private readonly produccionConfig: ProduccionConfigOperationsService,
  ) {}

  @Get('bootstrap')
  @ApiOperation({
    summary:
      'Parametrización: categorías, etapas, unidades, numeración y defaults',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  bootstrap(@Query('applicationSlug') applicationSlug?: string) {
    return this.produccionConfig.bootstrap(applicationSlug);
  }

  @Put('settings')
  @ApiOperation({
    summary:
      'Parámetros por defecto (moneda base, IGV, desperdicio, utilidad, adelanto, vigencia y plazo)',
  })
  updateSettings(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body()
    body: ProduccionSettingsDto,
  ) {
    return this.produccionConfig.updateSettings(applicationSlug, body);
  }

  @Put('furniture-categories')
  replaceCategories(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: FurnitureCategoriesDto,
  ) {
    return this.produccionConfig.replaceFurnitureCategories(
      applicationSlug,
      body,
    );
  }

  @Put('material-categories')
  replaceMaterialCategories(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: ProduccionMaterialCategoriesDto,
  ) {
    return this.produccionConfig.replaceMaterialCategories(
      applicationSlug,
      body,
    );
  }

  @Put('production-stages')
  replaceStages(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: ProductionStagesDto,
  ) {
    return this.produccionConfig.replaceProductionStages(applicationSlug, body);
  }

  @Put('units')
  replaceUnits(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: ProduccionUnitsDto,
  ) {
    return this.produccionConfig.replaceUnits(applicationSlug, body);
  }

  @Get('document-types')
  @ApiOperation({ summary: 'Tipos de documento' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  listDocumentTypes(@Query('applicationSlug') applicationSlug?: string) {
    return this.produccionConfig.listDocumentTypes(applicationSlug);
  }

  @Put('document-types')
  @ApiOperation({ summary: 'Reemplazar tipos de documento' })
  replaceDocumentTypes(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: ProduccionDocumentTypesDto,
  ) {
    return this.produccionConfig.replaceDocumentTypes(applicationSlug, body);
  }

  @Get('payment-methods')
  @ApiOperation({ summary: 'Métodos de pago' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  listPaymentMethods(@Query('applicationSlug') applicationSlug?: string) {
    return this.produccionConfig.listPaymentMethods(applicationSlug);
  }

  @Put('payment-methods')
  @ApiOperation({ summary: 'Reemplazar métodos de pago' })
  replacePaymentMethods(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: ProduccionPaymentMethodsDto,
  ) {
    return this.produccionConfig.replacePaymentMethods(applicationSlug, body);
  }

  @Patch('numbering/:seriesKey')
  @ApiOperation({
    summary: 'Ajustar prefijo/correlativo de una serie documental',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  patchNumbering(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('seriesKey') seriesKey: string,
    @Body()
    body: ProduccionNumberingDto,
  ) {
    return this.produccionConfig.patchNumbering(
      applicationSlug,
      seriesKey,
      body,
    );
  }

  @Get('numbering/:seriesKey/preview')
  @ApiQuery({ name: 'applicationSlug', required: false })
  previewCode(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('seriesKey') seriesKey: string,
  ) {
    return this.produccionConfig.previewCode(applicationSlug, seriesKey);
  }
}
