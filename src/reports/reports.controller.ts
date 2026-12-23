import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { RequirePermissions } from '../auth/decorators.js';
import { ErrorResponseDto } from '../common/dto/error-response.dto.js';
import {
  MonthlyRevenueQueryDto,
  TopCustomersQueryDto,
} from './dto/report-query.dto.js';
import {
  MonthlyRevenueRowDto,
  TopCustomerRowDto,
} from './dto/report-response.dto.js';
import { ReportsService } from './reports.service.js';

@ApiTags('reports')
@ApiBearerAuth()
@RequirePermissions('reports:read')
@ApiForbiddenResponse({ type: ErrorResponseDto, description: 'Admins only' })
@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('monthly-revenue')
  @ApiOperation({
    summary: 'Revenue and order count per month (cancelled orders excluded)',
  })
  @ApiOkResponse({ type: [MonthlyRevenueRowDto] })
  @ApiUnprocessableEntityResponse({ type: ErrorResponseDto })
  monthlyRevenue(@Query() q: MonthlyRevenueQueryDto) {
    return this.reports.monthlyRevenue(q.year);
  }

  @Get('top-customers')
  @ApiOperation({ summary: 'Customers who spent the most' })
  @ApiOkResponse({ type: [TopCustomerRowDto] })
  @ApiUnprocessableEntityResponse({ type: ErrorResponseDto })
  topCustomers(@Query() q: TopCustomersQueryDto) {
    return this.reports.topCustomers(q.limit);
  }
}
