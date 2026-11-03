import { Module } from '@nestjs/common';
import { RuntimeModule } from '../../composition/runtime.module';
import { DatabaseModule } from '../../shared/infrastructure/database/database.module';
import { CompanyAccountsService } from './application/services/company-accounts.service';
import { CompanyAccountsController } from './presentation/controllers/company-accounts.controller';

@Module({
  imports: [DatabaseModule, RuntimeModule],
  controllers: [CompanyAccountsController],
  providers: [CompanyAccountsService],
})
export class CompanyAccountsModule {}
