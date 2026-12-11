import { Module } from '@nestjs/common';
import { AccessTokenGuard } from '../common/access-token.guard';
import { RolesGuard } from '../common/roles.guard';
import { PrismaModule } from '../prisma/prisma.module';
import { PaymentsModule } from '../payments/payments.module';
import { AdminFinanceController, AdminRefundsController } from './admin-finance.controller';
import { FinanceService } from './finance.service';
import { AdminReportsController } from './admin-reports.controller';
import { FinancialReportsService } from './reports.service';
import { AdminSalesController } from '../sales/admin-sales.controller';
import { SalesService } from '../sales/sales.service';

@Module({
  imports: [PrismaModule, PaymentsModule],
  controllers: [AdminFinanceController, AdminRefundsController, AdminReportsController, AdminSalesController],
  providers: [FinanceService, FinancialReportsService, SalesService, AccessTokenGuard, RolesGuard],
})
export class FinanceModule {}
