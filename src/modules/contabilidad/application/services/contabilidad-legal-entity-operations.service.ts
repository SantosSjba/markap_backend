import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { EntityNotFoundException } from '../../../../shared/domain/exceptions/domain.exception';
import {
  CONTABILIDAD_AUDIT_ACTION,
  CONTABILIDAD_AUDIT_ENTITY_TYPE,
} from '../../domain/constants/contabilidad-audit.defaults';
import type {
  ContabilidadLegalEntityRepository,
  ContabilidadLegalEntityWriteInput,
} from '../../domain/repositories/contabilidad-legal-entity.repository';
import { CONTABILIDAD_LEGAL_ENTITY_REPOSITORY } from '../../domain/repositories/contabilidad-legal-entity.repository';
import { normalizeLegalEntityInput } from '../../domain/utils/contabilidad-legal-entity.util';
import { PeriodTransactionPort } from '../ports/period-transaction.port';
import { ContabilidadAuditOperationsService } from './contabilidad-audit-operations.service';
import { ContabilidadContextService } from './contabilidad-context.service';

const CONFLICT_MESSAGE = {
  ruc: 'Ya existe una empresa registrada con ese RUC.',
  code: 'Ya existe una empresa con ese código interno.',
} as const;

@Injectable()
export class ContabilidadLegalEntityOperationsService {
  constructor(
    private readonly context: ContabilidadContextService,
    @Inject(CONTABILIDAD_LEGAL_ENTITY_REPOSITORY)
    private readonly legalEntities: ContabilidadLegalEntityRepository,
    private readonly audit: ContabilidadAuditOperationsService,
    private readonly transactions: PeriodTransactionPort,
  ) {}

  async list(applicationSlug?: string, includeInactive = false) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    const entities = await this.legalEntities.list(applicationId, {
      includeInactive,
    });
    return { entities };
  }

  async create(
    applicationSlug: string | undefined,
    body: ContabilidadLegalEntityWriteInput,
    userId?: string | null,
  ) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    const normalized = normalizeLegalEntityInput(body, 'create');
    if ('error' in normalized) throw new BadRequestException(normalized.error);
    const data = normalized.value;

    const conflict = await this.legalEntities.findConflict(applicationId, {
      ruc: data.ruc,
      code: data.code,
    });
    if (conflict) throw new ConflictException(CONFLICT_MESSAGE[conflict]);

    const existing = await this.legalEntities.list(applicationId);
    return this.transactions.run(async () => {
      const created = await this.legalEntities.create(
        applicationId,
        {
          ...data,
          code: data.code!,
          ruc: data.ruc!,
          legalName: data.legalName!,
          // La primera empresa activa es la principal.
          isDefault: data.isDefault ?? existing.length === 0,
        },
        userId ?? null,
      );
      await this.audit.log({
        applicationId,
        legalEntityId: created.id,
        entityType: CONTABILIDAD_AUDIT_ENTITY_TYPE.LEGAL_ENTITY,
        entityId: created.id,
        action: CONTABILIDAD_AUDIT_ACTION.LEGAL_ENTITY_CREATE,
        userId: userId ?? null,
        summary: `Empresa ${created.ruc} — ${created.legalName} registrada`,
        payload: { ...data },
      });
      return created;
    });
  }

  async update(
    applicationSlug: string | undefined,
    id: string,
    body: ContabilidadLegalEntityWriteInput,
    userId?: string | null,
  ) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    const current = await this.legalEntities.findAnyById(applicationId, id);
    if (!current)
      throw new EntityNotFoundException('ContabilidadLegalEntity', id);

    const normalized = normalizeLegalEntityInput(body, 'update');
    if ('error' in normalized) throw new BadRequestException(normalized.error);
    const data = normalized.value;

    if (data.ruc !== undefined || data.code !== undefined) {
      const conflict = await this.legalEntities.findConflict(
        applicationId,
        { ruc: data.ruc, code: data.code },
        id,
      );
      if (conflict) throw new ConflictException(CONFLICT_MESSAGE[conflict]);
    }

    if (data.isActive === false && current.isActive) {
      if (current.isDefault && data.isDefault !== false) {
        throw new BadRequestException(
          'Marque otra empresa como principal antes de desactivar esta.',
        );
      }
      const active = await this.legalEntities.list(applicationId);
      if (active.filter((e) => e.id !== id).length === 0) {
        throw new BadRequestException(
          'Debe quedar al menos una empresa activa.',
        );
      }
    }
    if (data.isDefault === false && current.isDefault) {
      throw new BadRequestException(
        'Para cambiar la empresa principal, marque otra como principal.',
      );
    }
    if (
      data.isDefault === true &&
      !current.isActive &&
      data.isActive !== true
    ) {
      throw new BadRequestException(
        'Active la empresa antes de marcarla como principal.',
      );
    }

    return this.transactions.run(async () => {
      const updated = await this.legalEntities.update(
        applicationId,
        id,
        data,
        userId ?? null,
      );
      await this.audit.log({
        applicationId,
        legalEntityId: updated.id,
        entityType: CONTABILIDAD_AUDIT_ENTITY_TYPE.LEGAL_ENTITY,
        entityId: updated.id,
        action: CONTABILIDAD_AUDIT_ACTION.LEGAL_ENTITY_UPDATE,
        userId: userId ?? null,
        summary: `Empresa ${updated.ruc} — ${updated.legalName} actualizada`,
        payload: { before: { ...current }, changes: { ...data } },
      });
      return updated;
    });
  }
}
