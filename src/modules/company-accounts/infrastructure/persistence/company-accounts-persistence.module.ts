import { Module } from '@nestjs/common';
import { PrismaModule } from '../../../../shared/infrastructure/database/prisma.module';
import { COMPANY_ACCOUNT_REPOSITORY } from '../../domain/repositories/company-account.repository';
import { CompanyAccountPrismaRepository } from './repositories/company-account-prisma.repository';

@Module({
  imports: [PrismaModule],
  providers: [
    {
      provide: COMPANY_ACCOUNT_REPOSITORY,
      useClass: CompanyAccountPrismaRepository,
    },
  ],
  exports: [COMPANY_ACCOUNT_REPOSITORY],
})
export class CompanyAccountsPersistenceModule {}
