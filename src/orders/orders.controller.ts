import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
  ApiBearerAuth,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { ErrorResponseDto } from '../common/dto/error-response.dto.js';
import { CreateOrderDto } from './dto/create-order.dto.js';
import { ListOrdersQueryDto } from './dto/list-orders-query.dto.js';
import {
  OrderItemResponseDto,
  OrderPageDto,
  OrderResponseDto,
} from './dto/order-response.dto.js';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto.js';
import { OrdersService } from './orders.service.js';

@ApiTags('orders')
@ApiBearerAuth()
@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Post()
  @ApiOperation({
    summary: 'Place an order',
    description:
      'Checks the customer and products, lowers stock and saves the order with its items ' +
      'in one transaction. If any product is short on stock nothing is saved (409). ' +
      'Send an Idempotency-Key to make retries safe.',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description:
      'Any unique string (a UUID is good). Sending the same key again returns the first order ' +
      'instead of creating a new one; the response then has Idempotent-Replayed: true.',
  })
  @ApiCreatedResponse({ type: OrderResponseDto })
  @ApiNotFoundResponse({
    type: ErrorResponseDto,
    description: 'Customer or product not found',
  })
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description: 'Not enough stock',
  })
  @ApiUnprocessableEntityResponse({
    type: ErrorResponseDto,
    description: 'Invalid body, or the key was used for a different order',
  })
  async create(
    @Body() dto: CreateOrderDto,
    @Res({ passthrough: true }) res: Response,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    if (
      idempotencyKey !== undefined &&
      !/^[\w-]{8,100}$/.test(idempotencyKey)
    ) {
      throw new BadRequestException(
        'Idempotency-Key must be 8-100 characters: letters, digits, _ or -',
      );
    }
    const { order, replayed } = await this.orders.create(dto, idempotencyKey);
    if (replayed) res.setHeader('Idempotent-Replayed', 'true');
    return order;
  }

  @Get()
  @ApiOperation({
    summary: 'List orders with filters, sorting and pagination',
    description:
      'Example: /v1/orders?page=2&limit=20&status=PAID&customerId=5&from=2026-01-01&sort=-createdAt. ' +
      'Cursor mode: /v1/orders?paginate=cursor&limit=20, then add &cursor=<nextCursor>.',
  })
  @ApiOkResponse({ type: OrderPageDto })
  @ApiUnprocessableEntityResponse({ type: ErrorResponseDto })
  list(@Query() query: ListOrdersQueryDto) {
    return this.orders.list(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get one order with its items' })
  @ApiOkResponse({ type: OrderResponseDto })
  @ApiNotFoundResponse({ type: ErrorResponseDto })
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.orders.findOne(id);
  }

  @Get(':id/items')
  @ApiOperation({ summary: 'Items of one order' })
  @ApiOkResponse({ type: [OrderItemResponseDto] })
  @ApiNotFoundResponse({ type: ErrorResponseDto })
  findItems(@Param('id', ParseIntPipe) id: number) {
    return this.orders.findItems(id);
  }

  @Patch(':id/status')
  @ApiOperation({
    summary: 'Change order status',
    description:
      'PENDING -> PAID -> SHIPPED; PENDING or PAID -> CANCELLED (stock is put back).',
  })
  @ApiOkResponse({ type: OrderResponseDto })
  @ApiNotFoundResponse({ type: ErrorResponseDto })
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description: 'Status change not allowed',
  })
  @ApiUnprocessableEntityResponse({ type: ErrorResponseDto })
  updateStatus(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateOrderStatusDto,
  ) {
    return this.orders.updateStatus(id, dto.status);
  }
}
