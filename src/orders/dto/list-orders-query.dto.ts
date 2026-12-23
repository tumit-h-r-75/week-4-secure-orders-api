import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  Min,
} from 'class-validator';
import { OrderStatus } from '../../generated/prisma/client.js';
import { PageQueryDto } from '../../common/pagination.js';

/** Only these fields can be sorted on, so nobody can sort by an unindexed column. */
export const ORDER_SORTS = [
  'createdAt',
  '-createdAt',
  'totalCents',
  '-totalCents',
  'id',
  '-id',
] as const;
export type OrderSort = (typeof ORDER_SORTS)[number];

export class ListOrdersQueryDto extends PageQueryDto {
  @ApiPropertyOptional({
    enum: ['offset', 'cursor'],
    default: 'offset',
    description:
      'offset = page numbers with a total. cursor = "give me the next orders after this id", ' +
      'newest first, no total; stays fast on deep pages. In cursor mode page and sort are ignored.',
  })
  @IsOptional()
  @IsIn(['offset', 'cursor'])
  paginate: 'offset' | 'cursor' = 'offset';

  @ApiPropertyOptional({
    example: 4521,
    description: 'Cursor mode only: the nextCursor from the previous page',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  cursor?: number;

  @ApiPropertyOptional({ enum: OrderStatus, example: OrderStatus.PAID })
  @IsOptional()
  @IsEnum(OrderStatus)
  status?: OrderStatus;

  @ApiPropertyOptional({
    example: 5,
    description:
      'Admins only. Customers always get their own orders, this is ignored for them.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  customerId?: number;

  @ApiPropertyOptional({
    example: '2026-01-01',
    description: 'Orders created on or after this date',
  })
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional({
    example: '2027-01-01',
    description: 'Orders created before this date (exclusive)',
  })
  @IsOptional()
  @IsDateString()
  to?: string;

  @ApiPropertyOptional({
    enum: ORDER_SORTS,
    default: '-createdAt',
    description: 'Field to sort by, a leading - means descending',
  })
  @IsOptional()
  @IsIn(ORDER_SORTS)
  sort: OrderSort = '-createdAt';
}
