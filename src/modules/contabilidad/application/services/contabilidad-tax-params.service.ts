import { Inject, Injectable } from '@nestjs/common';
import type { ContabilidadTaxParameterTables } from '../../domain/constants/contabilidad-tax-parameters.defaults';
import type { ContabilidadConfigRepository } from '../../domain/repositories/contabilidad-config.repository';
import { CONTABILIDAD_CONFIG_REPOSITORY } from '../../domain/repositories/contabilidad-config.repository';
import type { ContabilidadTaxParametersRepository } from '../../domain/repositories/contabilidad-tax-parameters.repository';
import { CONTABILIDAD_TAX_PARAMETERS_REPOSITORY } from '../../domain/repositories/contabilidad-tax-parameters.repository';
import {
  computeIgvFromBase,
  taxParamsAt,
  type ContabilidadIgvAmounts,
  type ContabilidadTaxParamsSnapshot,
} from '../../domain/utils/contabilidad-tax-params.util';

/**
 * Punto único para obtener los parámetros tributarios vigentes a una fecha
 * (UIT, IGV/IPM, régimen de renta) según la configuración de la empresa.
 * Ventas, compras y tesorería (oleada 2) deben usar este servicio en lugar de
 * `Number(settings.igvPercent) || 18`.
 */
@Injectable()
export class ContabilidadTaxParamsService {
  constructor(
    @Inject(CONTABILIDAD_TAX_PARAMETERS_REPOSITORY)
    private readonly parameters: ContabilidadTaxParametersRepository,
    @Inject(CONTABILIDAD_CONFIG_REPOSITORY)
    private readonly config: ContabilidadConfigRepository,
  ) {}

  loadTables(): Promise<ContabilidadTaxParameterTables> {
    return this.parameters.loadTables();
  }

  /** Parámetros vigentes a `date` (AAAA-MM-DD o Date) para la empresa. */
  async taxParamsAt(
    applicationId: string,
    date: string | Date,
  ): Promise<ContabilidadTaxParamsSnapshot> {
    const [tables, settings] = await Promise.all([
      this.parameters.loadTables(),
      this.config.getSettings(applicationId),
    ]);
    return taxParamsAt(tables, date, {
      igvRateMode: settings.igvRateMode,
      customIgvPercent: settings.igvPercent,
      taxRegime: settings.taxRegime,
    });
  }

  /** Tasa total IGV + IPM (%) vigente a la fecha; 0 configurado se respeta. */
  async igvPercentAt(
    applicationId: string,
    date: string | Date,
  ): Promise<number> {
    return (await this.taxParamsAt(applicationId, date)).igv.totalPercent;
  }

  /** IGV/IPM de una base imponible a la fecha de emisión. */
  async computeIgvAt(
    applicationId: string,
    date: string | Date,
    base: number,
  ): Promise<ContabilidadIgvAmounts & { ratePercent: number }> {
    const params = await this.taxParamsAt(applicationId, date);
    return {
      ...computeIgvFromBase(base, params.igv),
      ratePercent: params.igv.totalPercent,
    };
  }
}
