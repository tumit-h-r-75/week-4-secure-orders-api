import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { OrderStatus, Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { toPage } from '../common/pagination.js';
import type { AuthUser } from '../auth/auth-user.js';
import { can } from '../auth/permissions.js';
import type { CreateOrderDto } from './dto/create-order.dto.js';
import type { ListOrdersQueryDto } from './dto/list-orders-query.dto.js';
import type {
  OrderItemResponseDto,
  OrderResponseDto,
  OrderSummaryDto,
} from './dto/order-response.dto.js';

const orderInclude = {
  items: {
    include: { product: { select: { name: true } } },
    orderBy: { id: 'asc' },
  },
} satisfies Prisma.OrderInclude;

type OrderRow = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;

/** Which status can move to which. Anything else is a 409. */
const NEXT_STATUS: Record<OrderStatus, OrderStatus[]> = {
  PENDING: ['PAID', 'CANCELLED'],
  PAID: ['SHIPPED', 'CANCELLED'],
  SHIPPED: [],
  CANCELLED: [],
};

export interface CreateOrderResult {
  order: OrderResponseDto;
  replayed: boolean;
}

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Creates the order, its items and the stock decrease in ONE transaction:
   * either all of it is saved or none of it. If the second product is out of
   * stock, the first product's stock is not touched either.
   */
  async create(
    user: AuthUser,
    dto: CreateOrderDto,
    idempotencyKey?: string,
  ): Promise<CreateOrderResult> {
    const customerId = user.id; // from the token, never from the body
    const lines = mergeLines(dto.items);

    if (idempotencyKey) {
      const existing = await this.findByIdempotencyKey(idempotencyKey);
      if (existing) return this.replay(existing, customerId, lines);
    }

    try {
      const order = await this.prisma.$transaction(
        async (tx) => {
          const customer = await tx.user.findFirst({
            where: { id: customerId, deletedAt: null },
            select: { id: true },
          });
          if (!customer) {
            throw new NotFoundException(`User ${customerId} not found`);
          }

          const ids = lines.map((l) => l.productId);
          const products = await tx.product.findMany({
            where: { id: { in: ids }, deletedAt: null },
            select: { id: true, priceCents: true },
          });
          const priceById = new Map(products.map((p) => [p.id, p.priceCents]));
          const missing = ids.filter((id) => !priceById.has(id));
          if (missing.length) {
            throw new NotFoundException(
              `Product(s) not found: ${missing.join(', ')}`,
            );
          }

          // Conditional update: "take 2 only if at least 2 are left" in a single
          // statement. Two people buying the last item at the same time can't
          // both succeed, the second update matches 0 rows.
          // Lines are sorted by productId so two orders always lock rows in the
          // same order (avoids deadlocks).
          for (const line of lines) {
            const { count } = await tx.product.updateMany({
              where: { id: line.productId, stock: { gte: line.quantity } },
              data: { stock: { decrement: line.quantity } },
            });
            if (count === 0) {
              throw new ConflictException(
                `Not enough stock for product ${line.productId}`,
              );
            }
          }

          const totalCents = lines.reduce(
            (sum, l) => sum + priceById.get(l.productId)! * l.quantity,
            0,
          );

          return tx.order.create({
            data: {
              customerId,
              totalCents,
              idempotencyKey,
              items: {
                create: lines.map((l) => ({
                  productId: l.productId,
                  quantity: l.quantity,
                  unitPriceCents: priceById.get(l.productId)!, // price snapshot
                })),
              },
            },
            include: orderInclude,
          });
        },
        { timeout: 10_000 },
      );
      return { order: toOrderResponse(order), replayed: false };
    } catch (err) {
      // Same key sent twice at the same moment: both passed the lookup above,
      // the unique index stopped the second insert. Return the first order.
      if (
        idempotencyKey &&
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        const existing = await this.findByIdempotencyKey(idempotencyKey);
        if (existing) return this.replay(existing, customerId, lines);
      }
      throw err;
    }
  }

  async list(user: AuthUser, q: ListOrdersQueryDto) {
    // customers only ever see their own orders, whatever customerId they send
    const customerId = can(user, 'orders:read:any') ? q.customerId : user.id;
    const where: Prisma.OrderWhereInput = {
      ...(q.status && { status: q.status }),
      ...(customerId && { customerId }),
      ...((q.from || q.to) && {
        createdAt: {
          ...(q.from && { gte: new Date(q.from) }),
          ...(q.to && { lt: new Date(q.to) }),
        },
      }),
    };

    // include + _count: Prisma loads the customers for the whole page in one
    // extra query instead of one query per order (the N+1 problem).
    const select = {
      id: true,
      status: true,
      totalCents: true,
      createdAt: true,
      customer: { select: { id: true, name: true } },
      _count: { select: { items: true } },
    } satisfies Prisma.OrderSelect;

    if (q.paginate === 'cursor') {
      const rows = await this.prisma.order.findMany({
        where: { ...where, ...(q.cursor && { id: { lt: q.cursor } }) },
        select,
        orderBy: { id: 'desc' },
        take: q.limit + 1, // one extra row tells us if there is a next page
      });
      const hasMore = rows.length > q.limit;
      const items = rows.slice(0, q.limit).map(toSummary);
      return {
        items,
        limit: q.limit,
        nextCursor: hasMore ? items[items.length - 1].id : null,
      };
    }

    const desc = q.sort.startsWith('-');
    const field = (desc ? q.sort.slice(1) : q.sort) as
      'createdAt' | 'totalCents' | 'id';
    const direction = desc ? 'desc' : 'asc';
    const orderBy: Prisma.OrderOrderByWithRelationInput[] =
      field === 'id'
        ? [{ id: direction }]
        : [{ [field]: direction }, { id: direction }]; // id breaks ties so pages are stable

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.order.findMany({
        where,
        select,
        orderBy,
        skip: (q.page - 1) * q.limit,
        take: q.limit,
      }),
      this.prisma.order.count({ where }),
    ]);
    return toPage(rows.map(toSummary), total, q.page, q.limit);
  }

  /**
   * Someone else's order is a 404, not a 403: a 403 would tell a customer
   * that order 1234 exists, and they could count our orders by trying ids.
   */
  async findOne(user: AuthUser, id: number): Promise<OrderResponseDto> {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: orderInclude,
    });
    if (!order || !canSee(user, order.customerId)) {
      throw new NotFoundException(`Order ${id} not found`);
    }
    return toOrderResponse(order);
  }

  async findItems(user: AuthUser, id: number): Promise<OrderItemResponseDto[]> {
    return (await this.findOne(user, id)).items;
  }

  /**
   * Moves an order to the next status. Cancelling puts the stock back, in the
   * same transaction as the status change.
   */
  async updateStatus(
    user: AuthUser,
    id: number,
    next: OrderStatus,
  ): Promise<OrderResponseDto> {
    const order = await this.prisma.$transaction(async (tx) => {
      const current = await tx.order.findUnique({
        where: { id },
        include: { items: true },
      });
      if (!current || !canSee(user, current.customerId)) {
        throw new NotFoundException(`Order ${id} not found`);
      }
      // admins move orders along; a customer may only cancel their own
      // order, and only while it is still PENDING (nothing paid yet)
      if (!can(user, 'orders:update-status')) {
        const ownCancel =
          next === OrderStatus.CANCELLED && can(user, 'orders:cancel:own');
        if (!ownCancel) {
          throw new ForbiddenException(
            'Customers can only cancel their own orders',
          );
        }
        if (current.status !== OrderStatus.PENDING) {
          throw new ConflictException(
            `Order ${id} is ${current.status}, only PENDING orders can be cancelled by the customer`,
          );
        }
      }
      if (current.status === next) {
        throw new ConflictException(`Order ${id} is already ${next}`);
      }
      if (!NEXT_STATUS[current.status].includes(next)) {
        throw new ConflictException(
          `Order ${id} can't go from ${current.status} to ${next}`,
        );
      }

      // only update if nobody changed the status since we read it,
      // otherwise two cancels could put the stock back twice
      const { count } = await tx.order.updateMany({
        where: { id, status: current.status },
        data: { status: next },
      });
      if (count === 0) {
        throw new ConflictException(
          `Order ${id} was changed by another request, try again`,
        );
      }

      if (next === OrderStatus.CANCELLED) {
        for (const item of [...current.items].sort(
          (a, b) => a.productId - b.productId,
        )) {
          await tx.product.update({
            where: { id: item.productId },
            data: { stock: { increment: item.quantity } },
          });
        }
      }

      return tx.order.findUniqueOrThrow({
        where: { id },
        include: orderInclude,
      });
    });

    this.logger.log(`Order ${id} -> ${next} by user ${user.id} (${user.role})`);
    return toOrderResponse(order);
  }

  private findByIdempotencyKey(key: string) {
    return this.prisma.order.findUnique({
      where: { idempotencyKey: key },
      include: orderInclude,
    });
  }

  /** Same key + same request = return the first order. Same key + different request = 422. */
  private replay(
    existing: OrderRow,
    customerId: number,
    lines: Line[],
  ): CreateOrderResult {
    const sameRequest =
      existing.customerId === customerId &&
      existing.items.length === lines.length &&
      lines.every((l) =>
        existing.items.some(
          (i) => i.productId === l.productId && i.quantity === l.quantity,
        ),
      );
    if (!sameRequest) {
      throw new UnprocessableEntityException(
        'This Idempotency-Key was already used for a different order',
      );
    }
    return { order: toOrderResponse(existing), replayed: true };
  }
}

function canSee(user: AuthUser, customerId: number) {
  return (
    can(user, 'orders:read:any') ||
    (can(user, 'orders:read:own') && customerId === user.id)
  );
}

interface Line {
  productId: number;
  quantity: number;
}

/** [{3,1},{3,2},{1,1}] -> [{1,1},{3,3}]: one line per product, sorted by id. */
function mergeLines(items: Line[]): Line[] {
  const byId = new Map<number, number>();
  for (const { productId, quantity } of items) {
    byId.set(productId, (byId.get(productId) ?? 0) + quantity);
  }
  return [...byId]
    .map(([productId, quantity]) => ({ productId, quantity }))
    .sort((a, b) => a.productId - b.productId);
}

function toOrderResponse(o: OrderRow): OrderResponseDto {
  return {
    id: o.id,
    customerId: o.customerId,
    status: o.status,
    totalCents: o.totalCents,
    items: o.items.map((i) => ({
      productId: i.productId,
      productName: i.product.name,
      quantity: i.quantity,
      unitPriceCents: i.unitPriceCents,
      lineTotalCents: i.unitPriceCents * i.quantity,
    })),
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
  };
}

function toSummary(o: {
  id: number;
  status: OrderStatus;
  totalCents: number;
  createdAt: Date;
  customer: { id: number; name: string };
  _count: { items: number };
}): OrderSummaryDto {
  return {
    id: o.id,
    customer: o.customer,
    status: o.status,
    totalCents: o.totalCents,
    itemCount: o._count.items,
    createdAt: o.createdAt,
  };
}
