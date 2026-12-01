import type { ContabilidadTaxParameterTables } from '../constants/contabilidad-tax-parameters.defaults';

export const CONTABILIDAD_TAX_PARAMETERS_REPOSITORY = Symbol(
  'ContabilidadTaxParametersRepository',
);

export interface ContabilidadTaxParametersRepository {
  /** Tablas UIT / IGV-IPM / regímenes. Si una tabla está vacía usa la semilla por defecto. */
  loadTables(): Promise<ContabilidadTaxParameterTables>;
}
