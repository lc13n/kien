import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { APP_CONFIG, type AppConfig } from '../config/config';
import { AppError, OutOfStockError } from '../common/errors';
import { PrismaService, type Tx } from '../common/prisma.service';
import { RedisService } from '../common/redis.service';
import type { AuthUser } from '../auth/auth.types';
import { decideCod } from './cod-policy';
import { cancelSubOrder, restoreStock } from './lifecycle';
import type { CreateOrderDto } from './orders.dto';
import { priceOrder, type PricingVoucher } from './pricing';

const BUYER_CANCELLABLE = ['PLACED', 'AWAITING_CONFIRM', 'CONFIRMED'] as const;

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  /** Đặt hàng và tách đơn (đặc tả 4.3, thiết kế 3.4). Không ghi bút toán ví ở đây (CONSTRAINTS 1.5). */
  async createOrder(user: AuthUser, dto: CreateOrderDto) {
    // Khóa chống trùng gắn với người dùng để hai người không đụng khóa của nhau.
    const idempotencyKey = `${user.userId}:${dto.idempotency_key}`;
    const existing = await this.prisma.order.findUnique({ where: { idempotencyKey } });
    if (existing) return this.getOrder(user, existing.id);

    // Lớp chặn sớm trong Redis; chốt chặn thật là UNIQUE(idempotency_key) (thiết kế 6.2).
    const locked = await this.redis.client.set(`idem:order:${idempotencyKey}`, '1', 'EX', 30, 'NX');
    if (locked !== 'OK') throw new AppError('ORDER_IN_PROGRESS');

    const productIds = dto.items.map((i) => i.product_id);
    if (new Set(productIds).size !== productIds.length) {
      throw new AppError('VALIDATION_ERROR', { fields: ['items: trùng product_id'] });
    }

    const address = await this.prisma.address.findFirst({ where: { id: dto.address_id, userId: user.userId } });
    if (!address) throw new AppError('NOT_FOUND', { address_id: dto.address_id });

    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds } },
      include: { seller: { select: { status: true } }, category: { select: { commissionRate: true } } },
    });
    const byId = new Map(products.map((p) => [p.id, p]));
    for (const id of productIds) {
      const p = byId.get(id);
      if (!p || !p.isActive || p.seller.status !== 'ACTIVE') throw new AppError('PRODUCT_UNAVAILABLE', { product_id: id });
    }

    const vouchers = await this.loadVouchers(dto.voucher_codes ?? []);
    const priced = priceOrder({
      items: dto.items.map((i) => {
        const p = byId.get(i.product_id)!;
        return {
          productId: p.id,
          sellerId: p.sellerId,
          categoryId: p.categoryId,
          price: p.price,
          quantity: i.quantity,
          commissionRate: p.category.commissionRate.toString(),
        };
      }),
      vouchers,
      shippingFeePerSubOrder: this.cfg.biz.shippingFee,
      feeRate: this.cfg.biz.transactionFee,
    });

    const isCod = dto.payment_method === 'cod';
    if (isCod) await this.assertCodAllowed(user.userId, priced.total);
    else await this.assertPendingLimit(user.userId);

    try {
      const orderId = await this.prisma.$transaction(
        async (tx) => {
          // 1. Trừ tồn kho trước, theo product_id tăng dần để tránh khóa chết (CONSTRAINTS 1.2).
          const sorted = [...dto.items].sort((a, b) => a.product_id - b.product_id);
          for (const item of sorted) {
            const n = await tx.$executeRaw`
              UPDATE products SET stock = stock - ${item.quantity}
              WHERE id = ${item.product_id} AND stock >= ${item.quantity} AND is_active`;
            if (n === 0) throw new OutOfStockError(item.product_id);
          }

          // 2. Lượt dùng voucher: UPDATE có điều kiện như tồn kho (đặc tả 4.9.c, 7.7).
          for (const v of [...vouchers].sort((a, b) => a.id - b.id)) await this.consumeVoucher(tx, v, user.userId);

          // 3. Đơn cha.
          const order = await tx.order.create({
            data: {
              userId: user.userId,
              idempotencyKey,
              total: priced.total,
              shippingAddress: `${address.recipient} | ${address.phone} | ${address.address}`,
              paymentMethod: dto.payment_method,
              paymentStatus: isCod ? 'COD' : 'PENDING',
              status: isCod ? 'PROCESSING' : 'PENDING_PAYMENT',
            },
          });

          // 4. Đơn con ở PLACED; chốt hoa hồng từng dòng, tỉ lệ phí, phân bổ voucher (CONSTRAINTS 2.5).
          const subOrderIds: number[] = [];
          for (const so of priced.subOrders) {
            const sub = await tx.subOrder.create({
              data: {
                orderId: order.id,
                sellerId: so.sellerId,
                subtotal: so.subtotal,
                sellerDiscountAmount: so.sellerDiscountAmount,
                platformSubsidyAmount: so.platformSubsidyAmount,
                shippingFee: so.shippingFee,
                feeRateSnapshot: new Prisma.Decimal(so.feeRate),
                status: 'PLACED',
                paymentStatus: isCod ? 'COD_UNCOLLECTED' : 'PENDING',
                settlementStatus: 'NOT_FUNDED',
                riskStatus: 'PENDING',
                items: {
                  create: so.items.map((it) => ({
                    productId: it.productId,
                    quantity: it.quantity,
                    price: it.price,
                    sellerDiscountAlloc: it.sellerDiscountAlloc,
                    platformDiscountAlloc: it.platformDiscountAlloc,
                    commissionRateSnapshot: new Prisma.Decimal(it.commissionRate),
                    commissionAmount: it.commissionAmount,
                  })),
                },
              },
            });
            subOrderIds.push(sub.id);

            if (so.sellerVoucherId !== null && so.sellerDiscountAmount > 0n) {
              await tx.voucherUsage.create({
                data: {
                  voucherId: so.sellerVoucherId,
                  userId: user.userId,
                  orderId: order.id,
                  subOrderId: sub.id,
                  discountAmount: so.sellerDiscountAmount,
                  sellerDiscountAmount: so.sellerDiscountAmount,
                  platformSubsidyAmount: 0n,
                },
              });
            }
            if (priced.platformVoucherId !== null && so.platformSubsidyAmount > 0n) {
              await tx.voucherUsage.create({
                data: {
                  voucherId: priced.platformVoucherId,
                  userId: user.userId,
                  orderId: order.id,
                  subOrderId: sub.id,
                  discountAmount: so.platformSubsidyAmount,
                  sellerDiscountAmount: 0n,
                  platformSubsidyAmount: so.platformSubsidyAmount,
                },
              });
            }
          }

          await tx.$executeRaw`
            INSERT INTO buyer_profiles (user_id, total_orders, updated_at) VALUES (${user.userId}, 1, now())
            ON CONFLICT (user_id) DO UPDATE SET total_orders = buyer_profiles.total_orders + 1, updated_at = now()`;

          // 5. Sự kiện chấm điểm rủi ro ghi cùng giao dịch (CONSTRAINTS 1.4).
          await tx.outboxEvent.create({
            data: { type: 'order.created', payload: { order_id: order.id, sub_order_ids: subOrderIds } },
          });
          return order.id;
        },
        { timeout: 10000, maxWait: 5000 },
      );
      return this.getOrder(user, orderId);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const again = await this.prisma.order.findUnique({ where: { idempotencyKey } });
        if (again) return this.getOrder(user, again.id);
      }
      await this.redis.client.del(`idem:order:${idempotencyKey}`);
      throw e;
    }
  }

  async getOrder(user: AuthUser, orderId: number) {
    const o = await this.prisma.order.findFirst({
      where: { id: orderId, userId: user.userId },
      include: { subOrders: { include: { items: true }, orderBy: { id: 'asc' } } },
    });
    if (!o) throw new AppError('NOT_FOUND', { order_id: orderId });
    return {
      id: o.id,
      status: o.status,
      payment_method: o.paymentMethod,
      payment_status: o.paymentStatus,
      total: o.total.toString(),
      shipping_address: o.shippingAddress,
      created_at: o.createdAt.toISOString(),
      sub_orders: o.subOrders.map((s) => ({
        id: s.id,
        seller_id: s.sellerId,
        status: s.status,
        payment_status: s.paymentStatus,
        subtotal: s.subtotal.toString(),
        seller_discount_amount: s.sellerDiscountAmount.toString(),
        platform_subsidy_amount: s.platformSubsidyAmount.toString(),
        shipping_fee: s.shippingFee.toString(),
        buyer_total: (s.subtotal - s.sellerDiscountAmount - s.platformSubsidyAmount + s.shippingFee).toString(),
        tracking_code: s.trackingCode,
        items: s.items.map((it) => ({
          product_id: it.productId,
          quantity: it.quantity,
          price: it.price.toString(),
          discount: (it.sellerDiscountAlloc + it.platformDiscountAlloc).toString(),
        })),
      })),
    };
  }

  /** Thông tin để giao diện chuyển sang cổng thanh toán giả lập; chỉ webhook mới xác nhận tiền. */
  async paymentLink(user: AuthUser, orderId: number) {
    const o = await this.prisma.order.findFirst({ where: { id: orderId, userId: user.userId } });
    if (!o) throw new AppError('NOT_FOUND', { order_id: orderId });
    if (o.status !== 'PENDING_PAYMENT') throw new AppError('INVALID_STATE', { status: o.status });
    const deadline = o.createdAt.getTime() + this.cfg.biz.paymentTimeoutMinutes * 60_000;
    const expiresAt = new Date(Math.min(deadline, Date.now() + this.cfg.biz.paymentLinkMinutes * 60_000));
    return { order_id: o.id, amount: o.total.toString(), expires_at: expiresAt.toISOString() };
  }

  /** Người mua hủy đơn trả trước chưa thanh toán: hủy toàn bộ đơn và hoàn tồn kho. */
  async cancelUnpaidOrder(user: AuthUser, orderId: number) {
    const done = await this.prisma.$transaction((tx) => cancelUnpaid(tx, orderId, { userId: user.userId }));
    if (!done) throw new AppError('INVALID_STATE');
    return this.getOrder(user, orderId);
  }

  /** Người mua hủy một đơn con trước khi bàn giao vận chuyển (M-08). */
  async cancelSubOrderByBuyer(user: AuthUser, subOrderId: number, reason?: string) {
    const sub = await this.prisma.subOrder.findFirst({
      where: { id: subOrderId, order: { userId: user.userId, status: 'PROCESSING' } },
      select: { orderId: true },
    });
    if (!sub) throw new AppError('NOT_FOUND', { sub_order_id: subOrderId });
    const r = await this.prisma.$transaction((tx) =>
      cancelSubOrder(tx, subOrderId, [...BUYER_CANCELLABLE], reason ?? 'Người mua hủy'),
    );
    if (!r.cancelled) throw new AppError('INVALID_STATE');
    return this.getOrder(user, sub.orderId);
  }

  private async loadVouchers(codes: string[]): Promise<PricingVoucher[]> {
    if (codes.length === 0) return [];
    const unique = [...new Set(codes.map((c) => c.trim().toUpperCase()))];
    const now = new Date();
    const rows = await this.prisma.voucher.findMany({
      where: { code: { in: unique }, isActive: true, startsAt: { lte: now }, endsAt: { gte: now } },
    });
    if (rows.length !== unique.length) {
      const found = new Set(rows.map((r) => r.code));
      throw new AppError('VOUCHER_INVALID', { codes: unique.filter((c) => !found.has(c)) });
    }
    return rows.map((v) => ({
      id: v.id,
      code: v.code,
      ownerType: v.ownerType,
      sellerId: v.sellerId,
      discountType: v.discountType,
      discountValue: v.discountValue,
      maxDiscount: v.maxDiscount,
      minOrderValue: v.minOrderValue,
      scopeType: v.scopeType,
      scopeId: v.scopeId,
    }));
  }

  /** Tăng used_count có điều kiện; khóa dòng voucher nên đếm lượt theo người dùng sau đó là tuần tự. */
  private async consumeVoucher(tx: Tx, v: PricingVoucher, userId: number): Promise<void> {
    const n = await tx.$executeRaw`
      UPDATE vouchers SET used_count = used_count + 1
      WHERE id = ${v.id} AND used_count < total_limit AND is_active AND now() BETWEEN starts_at AND ends_at`;
    if (n === 0) throw new AppError('VOUCHER_EXHAUSTED', { code: v.code });
    const [{ used, per_user_limit }] = await tx.$queryRaw<{ used: bigint; per_user_limit: number }[]>`
      SELECT count(DISTINCT u.order_id) AS used, v.per_user_limit
      FROM vouchers v LEFT JOIN voucher_usages u ON u.voucher_id = v.id AND u.user_id = ${userId}
      WHERE v.id = ${v.id} GROUP BY v.per_user_limit`;
    if (used >= BigInt(per_user_limit)) throw new AppError('VOUCHER_USER_LIMIT', { code: v.code });
  }

  private async assertCodAllowed(userId: number, total: bigint): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { buyerProfile: true } });
    const p = user.buyerProfile;
    const decision = decideCod(
      {
        accountCreatedAt: user.createdAt,
        completedOrders: p?.completedOrders ?? 0,
        refusalRate: p?.refusalRate.toString() ?? '0',
        codAllowed: p?.codAllowed ?? true,
      },
      total,
      this.cfg.biz,
    );
    if (!decision.allowed) throw new AppError(decision.code, { reason: decision.reason });
  }

  /** Giới hạn đơn chờ thanh toán vì tồn kho bị trừ ngay lúc đặt (thiết kế 3.4). */
  private async assertPendingLimit(userId: number): Promise<void> {
    const pending = await this.prisma.order.count({ where: { userId, status: 'PENDING_PAYMENT' } });
    if (pending >= this.cfg.biz.maxPendingOrders) throw new AppError('TOO_MANY_PENDING_ORDERS', { pending });
  }
}

/**
 * Hủy đơn trả trước chưa thanh toán (người mua hủy hoặc tác vụ quá hạn). Đổi trạng thái có điều kiện và
 * hoàn tồn kho trong cùng giao dịch (thiết kế 8.3). Trả false nếu đơn không còn ở PENDING_PAYMENT.
 */
export async function cancelUnpaid(
  tx: Tx,
  orderId: number,
  opts: { userId?: number; olderThanMinutes?: number },
): Promise<boolean> {
  const n = await tx.$executeRaw`
    UPDATE orders SET status = 'CANCELLED'
    WHERE id = ${orderId} AND status = 'PENDING_PAYMENT'
      AND (${opts.userId ?? null}::int IS NULL OR user_id = ${opts.userId ?? null}::int)
      AND (${opts.olderThanMinutes ?? null}::int IS NULL
           OR created_at < now() - make_interval(mins => ${opts.olderThanMinutes ?? 0}::int))`;
  if (n === 0) return false;
  const subs = await tx.$queryRaw<{ id: number }[]>`
    UPDATE sub_orders SET status = 'CANCELLED'
    WHERE order_id = ${orderId} AND status = 'PLACED'
    RETURNING id`;
  await restoreStock(tx, subs.map((s) => s.id));
  return true;
}
