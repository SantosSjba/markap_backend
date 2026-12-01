import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { EntityNotFoundException } from '../../../../shared/domain/exceptions/domain.exception';
import {
  CONTABILIDAD_AUDIT_ACTION,
  CONTABILIDAD_AUDIT_ENTITY_TYPE,
} from '../../domain/constants/contabilidad-audit.defaults';
import { listPcgeCatalogClassesMeta } from '../../domain/constants/contabilidad-pcge-catalog';
import {
  CONTABILIDAD_ACCOUNT_TYPE_LABELS,
  CONTABILIDAD_ACTIVE_CHART_VERSION,
  CONTABILIDAD_CHART_VERSIONS,
} from '../../domain/constants/contabilidad-pcge.defaults';
import type {
  ContabilidadAccountFlatDto,
  ContabilidadAccountRepository,
  CreateContabilidadAccountInput,
  UpdateContabilidadAccountInput,
} from '../../domain/repositories/contabilidad-account.repository';
import { CONTABILIDAD_ACCOUNT_REPOSITORY } from '../../domain/repositories/contabilidad-account.repository';
import {
  accountEditViolation,
  isValidAccountType,
  resolveChildAccountType,
  validateChildAccountCode,
} from '../../domain/utils/contabilidad-account-rules.util';
import { buildContabilidadAccountTree } from '../../domain/utils/contabilidad-account-tree';
import { PeriodTransactionPort } from '../ports/period-transaction.port';
import { ContabilidadAuditOperationsService } from './contabilidad-audit-operations.service';
import { ContabilidadContextService } from './contabilidad-context.service';

@Injectable()
export class ContabilidadAccountOperationsService {
  constructor(
    @Inject(CONTABILIDAD_ACCOUNT_REPOSITORY)
    private readonly accounts: ContabilidadAccountRepository,
    private readonly context: ContabilidadContextService,
    private readonly audit: ContabilidadAuditOperationsService,
    private readonly transactions: PeriodTransactionPort,
  ) {}

  /** La primera vez que se abre Contabilidad se siembra el PCGE (configuración inicial). */
  async listTree(applicationSlug: string | undefined, search?: string) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    await this.accounts.ensurePcgeSeed(applicationId);
    const flat = await this.accounts.listFlat(applicationId, search);
    const tree = buildContabilidadAccountTree(flat);
    return {
      tree,
      flat,
      accountTypeLabels: CONTABILIDAD_ACCOUNT_TYPE_LABELS,
      chartVersion: CONTABILIDAD_ACTIVE_CHART_VERSION,
      chartVersions: CONTABILIDAD_CHART_VERSIONS,
    };
  }

  async getById(applicationSlug: string | undefined, id: string) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    const row = await this.accounts.findById(applicationId, id);
    if (!row) throw new EntityNotFoundException('ContabilidadAccount', id);
    return row;
  }

  private async validateDestination(
    applicationId: string,
    accountCode: string,
    destinationCode: string | null | undefined,
  ): Promise<string | null | undefined> {
    if (destinationCode === undefined) return undefined;
    const code = destinationCode?.trim() || null;
    if (!code) return null;
    if (!accountCode.startsWith('6')) {
      throw new BadRequestException(
        'El destino analítico solo aplica a cuentas de gasto (elemento 6).',
      );
    }
    const target = await this.accounts.findByCode(applicationId, code);
    if (!target?.isActive || !target.isMovement || !code.startsWith('9')) {
      throw new BadRequestException(
        'El destino debe ser una cuenta de movimiento activa del elemento 9.',
      );
    }
    return code;
  }

  async create(
    applicationSlug: string | undefined,
    body: CreateContabilidadAccountInput,
    userId?: string | null,
  ) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    await this.accounts.ensurePcgeSeed(applicationId);

    const parent = await this.accounts.findById(applicationId, body.parentId);
    if (!parent)
      throw new EntityNotFoundException('ContabilidadAccount', body.parentId);
    if (parent.isMovement) {
      throw new BadRequestException(
        parent.hasMovements
          ? 'La cuenta padre tiene movimientos: no se le pueden crear subcuentas.'
          : 'Solo puede crear cuentas bajo cuentas título (no de movimiento).',
      );
    }
    if (!body.code?.trim() || !body.name?.trim()) {
      throw new BadRequestException('Código y nombre son obligatorios.');
    }
    const code = body.code.trim();
    const codeError = validateChildAccountCode(code, parent.code);
    if (codeError) throw new BadRequestException(codeError);

    if (body.accountType && !isValidAccountType(body.accountType)) {
      throw new BadRequestException('Tipo de cuenta no válido.');
    }
    const type = resolveChildAccountType(parent.accountType, body.accountType);
    if ('error' in type) throw new BadRequestException(type.error);

    const duplicate = await this.accounts.findByCode(applicationId, code);
    if (duplicate)
      throw new BadRequestException(`Ya existe la cuenta con código ${code}.`);

    const destination = await this.validateDestination(
      applicationId,
      code,
      body.analyticalDestinationCode,
    );

    return this.transactions.run(async () => {
      const created = await this.accounts.create(applicationId, {
        parentId: body.parentId,
        code,
        name: body.name.trim(),
        accountType: type.accountType,
        isMovement: body.isMovement,
        sortOrder: body.sortOrder,
        analyticalDestinationCode: destination ?? null,
      });
      await this.audit.log({
        applicationId,
        legalEntityId: null,
        entityType: CONTABILIDAD_AUDIT_ENTITY_TYPE.ACCOUNT,
        entityId: created.id,
        action: CONTABILIDAD_AUDIT_ACTION.ACCOUNT_CREATE,
        userId: userId ?? null,
        summary: `Cuenta ${created.code} — ${created.name}`,
        payload: {
          code: created.code,
          name: created.name,
          accountType: created.accountType,
        },
      });
      return created;
    });
  }

  async update(
    applicationSlug: string | undefined,
    id: string,
    body: UpdateContabilidadAccountInput,
    userId?: string | null,
  ) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    const existing = await this.accounts.findById(applicationId, id);
    if (!existing) throw new EntityNotFoundException('ContabilidadAccount', id);

    const frozen = accountEditViolation(existing, body);
    if (frozen) throw new BadRequestException(frozen);

    let parent: ContabilidadAccountFlatDto | null = null;
    if (existing.parentId) {
      parent = await this.accounts.findById(applicationId, existing.parentId);
    }

    if (body.accountType !== undefined) {
      if (!isValidAccountType(body.accountType))
        throw new BadRequestException('Tipo de cuenta no válido.');
      if (parent && body.accountType !== parent.accountType) {
        throw new BadRequestException(
          'El tipo de cuenta se hereda de la cuenta padre y no puede ser distinto.',
        );
      }
      if (
        body.accountType !== existing.accountType &&
        (await this.accounts.hasChildren(applicationId, id))
      ) {
        throw new BadRequestException(
          'No puede cambiar el tipo de una cuenta que tiene subcuentas.',
        );
      }
    }

    const code = body.code?.trim();
    if (code !== undefined && code !== existing.code) {
      if (await this.accounts.hasChildren(applicationId, id)) {
        throw new BadRequestException(
          'No puede cambiar el código de una cuenta que tiene subcuentas.',
        );
      }
      if (!parent) {
        throw new BadRequestException(
          'No puede cambiar el código de una cuenta del primer nivel.',
        );
      }
      const codeError = validateChildAccountCode(code, parent.code);
      if (codeError) throw new BadRequestException(codeError);
      const duplicate = await this.accounts.findByCode(applicationId, code);
      if (duplicate && duplicate.id !== id) {
        throw new BadRequestException(
          `Ya existe la cuenta con código ${code}.`,
        );
      }
    }

    if (
      body.isMovement === true &&
      (await this.accounts.hasChildren(applicationId, id))
    ) {
      throw new BadRequestException(
        'No puede marcar como cuenta de movimiento si tiene subcuentas.',
      );
    }

    if (body.isActive === false && existing.hasMovements) {
      throw new BadRequestException(
        'No puede desactivar una cuenta con movimientos contables.',
      );
    }

    if (body.name !== undefined && !body.name.trim()) {
      throw new BadRequestException('El nombre no puede estar vacío.');
    }

    const destination = await this.validateDestination(
      applicationId,
      code ?? existing.code,
      body.analyticalDestinationCode,
    );

    return this.transactions.run(async () => {
      const updated = await this.accounts.update(applicationId, id, {
        ...body,
        code,
        name: body.name?.trim(),
        analyticalDestinationCode: destination,
      });
      await this.audit.log({
        applicationId,
        legalEntityId: null,
        entityType: CONTABILIDAD_AUDIT_ENTITY_TYPE.ACCOUNT,
        entityId: id,
        action: CONTABILIDAD_AUDIT_ACTION.ACCOUNT_UPDATE,
        userId: userId ?? null,
        summary: `Cuenta ${updated.code} actualizada`,
        payload: { before: { ...existing }, after: { ...updated } },
      });
      return updated;
    });
  }

  async deactivate(
    applicationSlug: string | undefined,
    id: string,
    userId?: string | null,
  ) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    const existing = await this.accounts.findById(applicationId, id);
    if (!existing) throw new EntityNotFoundException('ContabilidadAccount', id);

    if (existing.hasMovements) {
      throw new BadRequestException(
        'No puede desactivar una cuenta con movimientos contables.',
      );
    }
    if (await this.accounts.hasChildren(applicationId, id)) {
      throw new BadRequestException(
        'Desactive primero las subcuentas o reasígnelas.',
      );
    }

    return this.transactions.run(async () => {
      const deactivated = await this.accounts.deactivate(applicationId, id);
      await this.audit.log({
        applicationId,
        legalEntityId: null,
        entityType: CONTABILIDAD_AUDIT_ENTITY_TYPE.ACCOUNT,
        entityId: id,
        action: CONTABILIDAD_AUDIT_ACTION.ACCOUNT_DEACTIVATE,
        userId: userId ?? null,
        summary: `Cuenta ${deactivated.code} desactivada`,
        payload: { code: deactivated.code, name: deactivated.name },
      });
      return deactivated;
    });
  }

  getPcgeCatalogMeta() {
    return {
      classes: listPcgeCatalogClassesMeta(),
      chartVersion: CONTABILIDAD_ACTIVE_CHART_VERSION,
      chartVersions: CONTABILIDAD_CHART_VERSIONS,
    };
  }

  async importPcge(
    applicationSlug: string | undefined,
    classesParam?: string,
    userId?: string | null,
  ) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    await this.accounts.ensurePcgeSeed(applicationId);

    const classes = (classesParam ?? '1,2,3,4,5,6,7,8,9')
      .split(',')
      .map((s) => parseInt(s.trim(), 10))
      .filter((n) => Number.isFinite(n) && n >= 1 && n <= 9);

    if (!classes.length) {
      throw new BadRequestException(
        'Indique al menos una clase PCGE válida (1–9) en el parámetro classes.',
      );
    }

    return this.transactions.run(async () => {
      const result = await this.accounts.importPcge(applicationId, classes);
      if (result.created > 0) {
        await this.audit.log({
          applicationId,
          legalEntityId: null,
          entityType: CONTABILIDAD_AUDIT_ENTITY_TYPE.ACCOUNT,
          entityId: null,
          action: CONTABILIDAD_AUDIT_ACTION.ACCOUNT_IMPORT,
          userId: userId ?? null,
          summary: `Importación PCGE: ${result.created} cuenta(s) nuevas`,
          payload: { ...result },
        });
      }
      return result;
    });
  }
}
