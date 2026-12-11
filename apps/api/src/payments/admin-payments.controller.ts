import {
  Controller,
  Get,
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
import { AdminRole } from '@prisma/client';
import { AccessTokenGuard } from '../common/access-token.guard';
import { Roles } from '../common/roles.decorator';
import { RolesGuard } from '../common/roles.guard';
import type { AuthenticatedRequest } from '../common/authenticated-request';
import type { Response } from 'express';
import { ListPaymentsQueryDto } from './dto/list-payments-query.dto';
import { PaymentsService } from './payments.service';

@Controller('admin/payments')
@UseGuards(AccessTokenGuard, RolesGuard)
@Roles(AdminRole.SUPER_ADMIN, AdminRole.ADMIN)
export class AdminPaymentsController {
  constructor(@Inject(PaymentsService) private readonly payments: PaymentsService) {}

  @Get()
  list(
    @Query(new ValidationPipe({ expectedType: ListPaymentsQueryDto, transform: true, whitelist: true, forbidNonWhitelisted: true }))
    query: ListPaymentsQueryDto,
  ) {
    return this.payments.listAdmin(query);
  }

  @Get(':id')
  get(@Param('id', new ParseUUIDPipe()) paymentId: string) {
    return this.payments.getAdmin(paymentId);
  }

  @Get(':id/receipt.pdf')
  async receipt(
    @Param('id', new ParseUUIDPipe()) paymentId: string,
    @Res() response: Response,
  ) {
    const pdf = await this.payments.getReceiptPdf(paymentId);
    response.setHeader('Content-Type', 'application/pdf');
    response.setHeader('Content-Disposition', `attachment; filename="receipt-${paymentId}.pdf"`);
    response.setHeader('Cache-Control', 'no-store');
    response.send(pdf);
  }

  @Post(':id/verify')
  verify(
    @Req() request: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) paymentId: string,
  ) {
    return this.payments.verifyAdmin(paymentId, request.user.sub);
  }
}
