import { mapOperationError } from '../../../../shared/application/errors/map-operation-error';
import { PersistenceErrorPort } from '../../../../shared/application/ports/persistence-error.port';

import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { EntityNotFoundException } from '../../../../shared/domain/exceptions/domain.exception';
import type { ApplicationRepository } from '../../../identity/domain/repositories/application.repository';
import { APPLICATION_REPOSITORY } from '../../../identity/domain/repositories/application.repository';
import {
  CONTABILIDAD_PLE_BOOKS,
  isValidPleBookCode,
} from '../../domain/constants/contabilidad-ple.defaults';
import type { ContabilidadConfigRepository } from '../../domain/repositories/contabilidad-config.repository';
import { CONTABILIDAD_CONFIG_REPOSITORY } from '../../domain/repositories/contabilidad-config.repository';
import type {
  ContabilidadPleRepository,
  ContabilidadSireBook,
} from '../../domain/repositories/contabilidad-ple.repository';
import { CONTABILIDAD_PLE_REPOSITORY } from '../../domain/repositories/contabilidad-ple.repository';
import { ContabilidadTaxParamsService } from './contabilidad-tax-params.service';

const CONTABILIDAD_SLUG = 'contabilidad';

function assertContabilidadSlug(slug: string | undefined | null) {
  if (slug?.trim() !== CONTABILIDAD_SLUG) {
    throw new BadRequestException(
      'Esta operación solo aplica a Contabilidad (applicationSlug=contabilidad).',
    );
  }
}

@Injectable()
export class ContabilidadPleOperationsService {
  constructor(
    private readonly persistenceErrors: PersistenceErrorPort,

    @Inject(CONTABILIDAD_PLE_REPOSITORY)
    private readonly ple: ContabilidadPleRepository,
    @Inject(CONTABILIDAD_CONFIG_REPOSITORY)
    private readonly config: ContabilidadConfigRepository,
    @Inject(APPLICATION_REPOSITORY)
    private readonly applications: ApplicationRepository,
    private readonly taxParams: ContabilidadTaxParamsService,
  ) {}

  /**
   * Los registros 14.1 / 8.1 solo se generan en PLE para contribuyentes NO
   * obligados a SIRE; los obligados usan RVIE / RCE.
   */
  private async assertBooksAllowed(applicationId: string, bookCodes: string[]) {
    const settings = await this.config.getSettings(applicationId);
    if (!settings.sireObligated) return;
    const blocked = CONTABILIDAD_PLE_BOOKS.filter(
      (b) => b.replacedBySire && bookCodes.includes(b.code),
    );
    if (blocked.length) {
      throw new BadRequestException(
        `La empresa está obligada a SIRE: ${blocked
          .map((b) => b.sunatStructure)
          .join(
            ' y ',
          )} se presentan como RVIE / RCE (sección SIRE), no como PLE.`,
      );
    }
  }

  private assertSireBook(book: string): ContabilidadSireBook {
    const upper = (book ?? '').trim().toUpperCase();
    if (upper !== 'RVIE' && upper !== 'RCE') {
      throw new BadRequestException('Registro SIRE no válido (RVIE o RCE).');
    }
    return upper;
  }

  /** Archivo de reemplazo (02) o ajuste posterior (03) del RVIE / RCE. */
  async generateSireFile(
    applicationSlug: string | undefined,
    periodId: string,
    book: string,
    opportunity: string,
    correlative?: number,
    userId?: string | null,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    if (!periodId) throw new BadRequestException('periodId requerido');
    const sireBook = this.assertSireBook(book);
    const cc = (opportunity ?? '02').trim();
    if (cc !== '02' && cc !== '03') {
      throw new BadRequestException(
        'Código de oportunidad no válido: 02 (reemplazo) o 03 (ajuste posterior).',
      );
    }
    if (
      correlative !== undefined &&
      (!Number.isInteger(correlative) || correlative < 0 || correlative > 99)
    ) {
      throw new BadRequestException('El correlativo debe estar entre 00 y 99.');
    }
    const company = await this.resolveCompany(applicationId);
    try {
      return await this.ple.generateSireFile(
        applicationId,
        periodId,
        sireBook,
        cc,
        company,
        { correlative, userId: userId ?? null },
      );
    } catch (e) {
      return mapOperationError(e, this.persistenceErrors);
    }
  }

  /** Compara la propuesta descargada de SUNAT (TXT o ZIP) con los registros. */
  async compareSireProposal(
    applicationSlug: string | undefined,
    periodId: string,
    book: string,
    upload: Buffer | undefined,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    if (!periodId) throw new BadRequestException('periodId requerido');
    if (!upload?.length) {
      throw new BadRequestException(
        'Adjunte el archivo de la propuesta SUNAT (.txt o .zip).',
      );
    }
    const sireBook = this.assertSireBook(book);
    try {
      return await this.ple.compareSireProposal(
        applicationId,
        periodId,
        sireBook,
        upload,
      );
    } catch (e) {
      return mapOperationError(e, this.persistenceErrors);
    }
  }

  private async resolveApplicationId(
    applicationSlug?: string,
  ): Promise<string> {
    assertContabilidadSlug(applicationSlug ?? CONTABILIDAD_SLUG);
    const app = await this.applications.findBySlug(CONTABILIDAD_SLUG);
    if (!app)
      throw new EntityNotFoundException('Application', CONTABILIDAD_SLUG);
    return app.id;
  }

  private async resolveCompany(applicationId: string) {
    const profile = await this.config.getCompanyProfile(applicationId);
    if (!profile.ruc?.trim()) {
      throw new BadRequestException(
        'Configure el RUC de la empresa en Configuración contable.',
      );
    }
    return { ruc: profile.ruc.trim(), legalName: profile.legalName.trim() };
  }

  listBooks(applicationSlug?: string) {
    assertContabilidadSlug(applicationSlug ?? CONTABILIDAD_SLUG);
    return this.ple.listBooks();
  }

  async getMandatoryProfile(applicationSlug?: string) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const settings = await this.config.getSettings(applicationId);
    const params = await this.taxParams.taxParamsAt(
      applicationId,
      new Date().toISOString().slice(0, 10),
    );
    return this.ple.getMandatoryProfile(applicationId, {
      taxRegime: settings.taxRegime,
      previousYearIncome: settings.previousYearIncome,
      sireObligated: settings.sireObligated,
      uit: params.uit,
    });
  }

  async listExportLogs(
    applicationSlug: string | undefined,
    periodId?: string,
    limit?: number,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    return this.ple.listExportLogs(applicationId, periodId, limit);
  }

  async generateBook(
    applicationSlug: string | undefined,
    periodId: string,
    bookCode: string,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    if (!periodId) throw new BadRequestException('periodId requerido');
    if (!isValidPleBookCode(bookCode)) {
      throw new BadRequestException(
        `Código de libro PLE inválido: ${bookCode}`,
      );
    }
    await this.assertBooksAllowed(applicationId, [bookCode]);
    const company = await this.resolveCompany(applicationId);
    try {
      return await this.ple.generateBook(
        applicationId,
        periodId,
        bookCode,
        company,
      );
    } catch (e) {
      return mapOperationError(e, this.persistenceErrors);
    }
  }

  async generateBooks(
    applicationSlug: string | undefined,
    periodId: string,
    bookCodes: string[],
    userId?: string | null,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    if (!periodId) throw new BadRequestException('periodId requerido');
    if (!bookCodes?.length)
      throw new BadRequestException('Seleccione al menos un libro');
    await this.assertBooksAllowed(applicationId, bookCodes);
    const company = await this.resolveCompany(applicationId);
    try {
      return await this.ple.generateBooks(
        applicationId,
        periodId,
        bookCodes,
        company,
        {
          userId: userId ?? null,
          persistLog: true,
        },
      );
    } catch (e) {
      return mapOperationError(e, this.persistenceErrors);
    }
  }

  async downloadZip(
    applicationSlug: string | undefined,
    periodId: string,
    bookCodes: string[],
    userId?: string | null,
  ) {
    const result = await this.generateBooks(
      applicationSlug,
      periodId,
      bookCodes,
      userId,
    );
    if (result.blocked) {
      throw new BadRequestException({
        message:
          'La exportación PLE está bloqueada por errores críticos de validación.',
        errors: result.errors,
        warnings: result.warnings,
        exportLogId: result.exportLogId,
      });
    }
    if (!result.files.length) {
      throw new BadRequestException('No hay archivos PLE para comprimir.');
    }
    // Los libros sin información se incluyen igual (archivo vacío con indicador 0).
    const { buffer } = await this.ple.buildZipBuffer(result.files);
    const periodStr = `${result.year}${String(result.month).padStart(2, '0')}`;
    return {
      buffer,
      fileName: `PLE_${result.ruc}_${periodStr}.zip`,
      result,
    };
  }

  async getLibroMayor(
    applicationSlug?: string,
    periodId?: string,
    accountId?: string,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    if (!periodId) throw new BadRequestException('periodId requerido');
    try {
      const accounts = await this.ple.getLibroMayor(
        applicationId,
        periodId,
        accountId,
      );
      return { accounts };
    } catch (e) {
      return mapOperationError(e, this.persistenceErrors);
    }
  }

  async getRegister(
    applicationSlug: string | undefined,
    periodId: string | undefined,
    kind: 'SALES' | 'PURCHASES',
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    if (!periodId) throw new BadRequestException('periodId requerido');
    try {
      return await this.ple.getRegister(applicationId, periodId, kind);
    } catch (e) {
      return mapOperationError(e, this.persistenceErrors);
    }
  }
}
