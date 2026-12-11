import { Controller, Get, Header, Inject, Query, Res, UseGuards, ValidationPipe } from '@nestjs/common';
import type { Response } from 'express';
import { AdminRole } from '@prisma/client';
import { AccessTokenGuard } from '../common/access-token.guard';
import { Roles } from '../common/roles.decorator';
import { RolesGuard } from '../common/roles.guard';
import { ListPaymentsQueryDto } from '../payments/dto/list-payments-query.dto';
import { ListSalesQueryDto } from '../sales/dto/list-sales-query.dto';
import { ListAnomaliesQueryDto } from './dto/finance-query.dto';
import { FinancialReportsService } from './reports.service';

@Controller('admin/reports')
@UseGuards(AccessTokenGuard, RolesGuard)
@Roles(AdminRole.SUPER_ADMIN, AdminRole.ADMIN)
export class AdminReportsController {
  constructor(@Inject(FinancialReportsService) private readonly reports: FinancialReportsService) {}

  @Get('sales.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  async sales(
    @Query(new ValidationPipe({ expectedType: ListSalesQueryDto, transform: true, whitelist: true, forbidNonWhitelisted: true }))
    query: ListSalesQueryDto,
    @Res() response: Response,
  ) {
    response.setHeader('Content-Disposition', 'attachment; filename="wifi-sales-report.csv"');
    response.send(await this.reports.salesCsv(query));
  }

  @Get('payments.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  async payments(
    @Query(new ValidationPipe({ expectedType: ListPaymentsQueryDto, transform: true, whitelist: true, forbidNonWhitelisted: true }))
    query: ListPaymentsQueryDto,
    @Res() response: Response,
  ) {
    response.setHeader('Content-Disposition', 'attachment; filename="wifi-payments-report.csv"');
    response.send(await this.reports.paymentsCsv(query));
  }

  @Get('anomalies.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  async anomalies(
    @Query(new ValidationPipe({ expectedType: ListAnomaliesQueryDto, transform: true, whitelist: true, forbidNonWhitelisted: true }))
    query: ListAnomaliesQueryDto,
    @Res() response: Response,
  ) {
    response.setHeader('Content-Disposition', 'attachment; filename="wifi-financial-anomalies.csv"');
    response.send(await this.reports.anomaliesCsv(query));
  }
}
