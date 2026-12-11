import {
  Controller,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { AdminRole } from '@prisma/client';
import { AccessTokenGuard } from '../common/access-token.guard';
import { Roles } from '../common/roles.decorator';
import { RolesGuard } from '../common/roles.guard';
import { ListSalesQueryDto } from './dto/list-sales-query.dto';
import { SalesService } from './sales.service';

@Controller('admin/sales')
@UseGuards(AccessTokenGuard, RolesGuard)
@Roles(AdminRole.SUPER_ADMIN, AdminRole.ADMIN)
export class AdminSalesController {
  constructor(@Inject(SalesService) private readonly sales: SalesService) {}

  @Get()
  list(
    @Query(new ValidationPipe({ expectedType: ListSalesQueryDto, transform: true, whitelist: true, forbidNonWhitelisted: true }))
    query: ListSalesQueryDto,
  ) {
    return this.sales.list(query);
  }

  @Get(':id')
  get(@Param('id', new ParseUUIDPipe()) purchaseId: string) {
    return this.sales.get(purchaseId);
  }
}
