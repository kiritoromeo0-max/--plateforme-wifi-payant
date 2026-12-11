import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class FinancePeriodQueryDto {
  @IsOptional()
  @IsIn(['today', 'yesterday', '7d', '30d', '90d', 'month', 'previous-month', 'year', 'custom'])
  period = '30d';

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;
}

export class ListRefundsQueryDto {
  @IsOptional()
  @IsIn(['REQUESTED', 'UNDER_REVIEW', 'APPROVED', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'REJECTED'])
  status?: string;

  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 20;
}

export class CreateRefundDto {
  @IsUUID()
  paymentId!: string;

  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  amount!: number;

  @IsString()
  @MinLength(3)
  @MaxLength(200)
  reason!: string;

  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  justification!: string;
}

export class RefundReviewDto {
  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  note!: string;
}

export class CompleteRefundDto {
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  providerRefundReference!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(500)
  externalProofReference!: string;

  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  note!: string;
}

export class ListAnomaliesQueryDto {
  @IsOptional()
  @IsIn(['OPEN', 'INVESTIGATING', 'RESOLVED', 'IGNORED_WITH_REASON'])
  status?: string;

  @IsOptional()
  @IsIn([
    'DOUBLE_PAYMENT',
    'PAID_PURCHASE_WITHOUT_ACCESS_PASS',
    'DUPLICATE_PROVIDER_REFERENCE',
    'AMOUNT_MISMATCH',
    'CURRENCY_MISMATCH',
    'STALE_PENDING_PAYMENT',
    'UNPROCESSED_PROVIDER_EVENT',
  ])
  type?: string;

  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 20;
}

export class ResolveAnomalyDto {
  @IsIn(['INVESTIGATING', 'RESOLVED', 'IGNORED_WITH_REASON'])
  status!: 'INVESTIGATING' | 'RESOLVED' | 'IGNORED_WITH_REASON';

  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  note!: string;
}
