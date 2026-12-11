import {
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import type { Response } from 'express';
import { AdminRole } from '@prisma/client';
import { AccessTokenGuard } from '../common/access-token.guard';
import type { AuthenticatedRequest } from '../common/authenticated-request';
import { Roles } from '../common/roles.decorator';
import { RolesGuard } from '../common/roles.guard';
import {
  CompleteRefundDto,
  CreateRefundDto,
  FinancePeriodQueryDto,
  ListAnomaliesQueryDto,
  ListRefundsQueryDto,
  RefundReviewDto,
  ResolveAnomalyDto,
} from './dto/finance-query.dto';
import { FinanceService } from './finance.service';

const refundReviewBodyPipe = new ValidationPipe({
  expectedType: RefundReviewDto,
  transform: true,
  whitelist: true,
  forbidNonWhitelisted: true,
});
const completeRefundBodyPipe = new ValidationPipe({
  expectedType: CompleteRefundDto,
  transform: true,
  whitelist: true,
  forbidNonWhitelisted: true,
});
const createRefundBodyPipe = new ValidationPipe({
  expectedType: CreateRefundDto,
  transform: true,
  whitelist: true,
  forbidNonWhitelisted: true,
});
const resolveAnomalyBodyPipe = new ValidationPipe({
  expectedType: ResolveAnomalyDto,
  transform: true,
  whitelist: true,
  forbidNonWhitelisted: true,
});

@Controller('admin/finance')
@UseGuards(AccessTokenGuard, RolesGuard)
@Roles(AdminRole.SUPER_ADMIN, AdminRole.ADMIN)
export class AdminFinanceController {
  constructor(@Inject(FinanceService) private readonly finance: FinanceService) {}

  @Get('revenue')
  revenue(
    @Query(new ValidationPipe({ expectedType: FinancePeriodQueryDto, transform: true, whitelist: true, forbidNonWhitelisted: true }))
    query: FinancePeriodQueryDto,
  ) {
    return this.finance.revenue(query);
  }

  @Get('revenue.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  async exportRevenue(
    @Query(new ValidationPipe({ expectedType: FinancePeriodQueryDto, transform: true, whitelist: true, forbidNonWhitelisted: true }))
    query: FinancePeriodQueryDto,
    @Res() response: Response,
  ) {
    const report = await this.finance.exportRevenue(query);
    response.setHeader('Content-Disposition', 'attachment; filename="wifi-revenue-report.csv"');
    response.send(report);
  }

  @Get('anomalies')
  anomalies(
    @Query(new ValidationPipe({ expectedType: ListAnomaliesQueryDto, transform: true, whitelist: true, forbidNonWhitelisted: true }))
    query: ListAnomaliesQueryDto,
  ) {
    return this.finance.listAnomalies(query);
  }

  @Post('anomalies/:id/resolve')
  resolveAnomaly(
    @Param('id', new ParseUUIDPipe()) anomalyId: string,
    @Body(resolveAnomalyBodyPipe) input: ResolveAnomalyDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.finance.resolveAnomaly(anomalyId, input, request.user.sub);
  }
}

@Controller('admin/refunds')
@UseGuards(AccessTokenGuard, RolesGuard)
@Roles(AdminRole.SUPER_ADMIN, AdminRole.ADMIN)
export class AdminRefundsController {
  constructor(@Inject(FinanceService) private readonly finance: FinanceService) {}

  @Get()
  list(
    @Query(new ValidationPipe({ expectedType: ListRefundsQueryDto, transform: true, whitelist: true, forbidNonWhitelisted: true }))
    query: ListRefundsQueryDto,
  ) {
    return this.finance.listRefunds(query);
  }

  @Post()
  request(@Body(createRefundBodyPipe) input: CreateRefundDto, @Req() request: AuthenticatedRequest) {
    return this.finance.requestRefund(input, request.user.sub);
  }

  @Post(':id/review')
  review(
    @Param('id', new ParseUUIDPipe()) refundId: string,
    @Body(refundReviewBodyPipe) input: RefundReviewDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.finance.markRefundUnderReview(refundId, request.user.sub, input.note);
  }

  @Post(':id/approve')
  @Roles(AdminRole.SUPER_ADMIN)
  approve(
    @Param('id', new ParseUUIDPipe()) refundId: string,
    @Body(refundReviewBodyPipe) input: RefundReviewDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.finance.approveRefund(refundId, request.user.sub, true, input.note);
  }

  @Post(':id/reject')
  @Roles(AdminRole.SUPER_ADMIN)
  reject(
    @Param('id', new ParseUUIDPipe()) refundId: string,
    @Body(refundReviewBodyPipe) input: RefundReviewDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.finance.approveRefund(refundId, request.user.sub, false, input.note);
  }

  @Post(':id/processing')
  @Roles(AdminRole.SUPER_ADMIN)
  processing(
    @Param('id', new ParseUUIDPipe()) refundId: string,
    @Body(refundReviewBodyPipe) input: RefundReviewDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.finance.markRefundProcessing(refundId, request.user.sub, input.note);
  }

  @Post(':id/record-completion')
  @Roles(AdminRole.SUPER_ADMIN)
  recordCompletion(
    @Param('id', new ParseUUIDPipe()) refundId: string,
    @Body(completeRefundBodyPipe) input: CompleteRefundDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.finance.recordRefundCompletion(refundId, input, request.user.sub);
  }

  @Post(':id/record-failure')
  @Roles(AdminRole.SUPER_ADMIN)
  recordFailure(
    @Param('id', new ParseUUIDPipe()) refundId: string,
    @Body(refundReviewBodyPipe) input: RefundReviewDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.finance.recordRefundFailure(refundId, input.note, request.user.sub);
  }
}
