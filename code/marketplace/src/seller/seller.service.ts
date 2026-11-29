import { Inject, Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { APP_CONFIG, type AppConfig } from '../config/config';
import type { AuthUser } from '../auth/auth.types';
import { AppError } from '../common/errors';
import { notify } from '../common/notify';
import { PrismaService } from '../common/prisma.service';
import { cancelSubOrder } from '../orders/lifecycle';
import { ledgerWithdrawLock } from '../wallet/ledger';

// Khu vực người bán. Định danh gian hàng suy ra từ mã truy cập, không nhận từ tham số (đặc tả 4.2).

@Injectable()
export class SellerService {
  constructor(
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
    private readonly prisma: PrismaService,
  ) {}

  async sellerOf(user: AuthUser): Promise<{ id: number }> {
    const s = await this.prisma.seller.findUnique({ where: { userId: user.userId }, select: { id: true, status: true } });
    if (!s || s.status !== 'ACTIVE') throw new AppError('FORBIDDEN', { reason: 'Không có gian hàng đang hoạt động' });
    return { id: s.id };
  }

  async listSubOrders(user: AuthUser, status?: string) {
    const seller = await this.sellerOf(user);
    const rows = await this.prisma.subOrder.findMany({
      where: { sellerId: seller.id, ...(status ? { status: status as never } : {}) },
      orderBy: { id: 'desc' },
      take: 100,
      include: { items: true },
    });
    return rows.map((s) => ({
      id: s.id,
      order_id: s.orderId,
      status: s.status,
      payment_status: s.paymentStatus,
      risk_status: s.riskStatus,
      settlement_status: s.settlementStatus,
      subtotal: s.subtotal.toString(),
      seller_discount_amount: s.sellerDiscountAmount.toString(),
      tracking_code: s.trackingCode,
      release_due_at: s.releaseDueAt?.toISOString() ?? null,
      items: s.items.map((it) => ({ product_id: it.productId, quantity: it.quantity, price: it.price.toString() })),
    }));
  }

  async confirm(user: AuthUser, subOrderId: number) {
    const seller = await this.sellerOf(user);
    const n = await this.prisma.$executeRaw`
      UPDATE sub_orders SET status = 'CONFIRMED'
      WHERE id = ${subOrderId} AND seller_id = ${seller.id} AND status = 'AWAITING_CONFIRM'`;
    if (n === 0) throw new AppError('INVALID_STATE');
    return { id: subOrderId, status: 'CONFIRMED' };
  }

  /** Bàn giao vận chuyển: sinh mã vận đơn giả lập, đơn con sang SHIPPED (đặc tả 4.4). */
  async ship(user: AuthUser, subOrderId: number) {
    const seller = await this.sellerOf(user);
    const trackingCode = `SIM${subOrderId}${randomBytes(4).toString('hex').toUpperCase()}`;
    return this.prisma.$transaction(async (tx) => {
      const n = await tx.$executeRaw`
        UPDATE sub_orders SET status = 'SHIPPED', tracking_code = ${trackingCode}
        WHERE id = ${subOrderId} AND seller_id = ${seller.id} AND status = 'CONFIRMED'`;
      if (n === 0) throw new AppError('INVALID_STATE');
      await tx.shipment.create({ data: { subOrderId, trackingCode, status: 'CREATED' } });
      const sub = await tx.subOrder.findUniqueOrThrow({ where: { id: subOrderId }, select: { order: { select: { userId: true } } } });
      await notify(tx, sub.order.userId, 'order.shipped', 'Đơn hàng đang giao', `Đơn #${subOrderId}, mã vận đơn ${trackingCode}`, {
        type: 'sub_order',
        id: subOrderId,
      });
      return { id: subOrderId, status: 'SHIPPED', tracking_code: trackingCode };
    });
  }

  async cancel(user: AuthUser, subOrderId: number, reason: string) {
    const seller = await this.sellerOf(user);
    const own = await this.prisma.subOrder.count({ where: { id: subOrderId, sellerId: seller.id } });
    if (own === 0) throw new AppError('NOT_FOUND', { sub_order_id: subOrderId });
    const r = await this.prisma.$transaction((tx) =>
      cancelSubOrder(tx, subOrderId, ['AWAITING_CONFIRM', 'CONFIRMED'], `Người bán hủy: ${reason}`),
    );
    if (!r.cancelled) throw new AppError('INVALID_STATE');
    return { id: subOrderId, status: 'CANCELLED', refunded: r.refunded.toString() };
  }

  async wallet(user: AuthUser) {
    const seller = await this.sellerOf(user);
    const w = await this.prisma.sellerWallet.findUnique({ where: { sellerId: seller.id } });
    return {
      seller_id: seller.id,
      available_balance: (w?.availableBalance ?? 0n).toString(),
      holding_balance: (w?.holdingBalance ?? 0n).toString(),
      locked_balance: (w?.lockedBalance ?? 0n).toString(),
    };
  }

  async walletTransactions(user: AuthUser) {
    const seller = await this.sellerOf(user);
    const rows = await this.prisma.walletTransaction.findMany({
      where: { sellerId: seller.id },
      orderBy: { id: 'desc' },
      take: 200,
    });
    return rows.map((t) => ({
      id: t.id.toString(),
      type: t.type,
      bucket: t.bucket,
      amount: t.amount.toString(),
      balance_after: t.balanceAfter.toString(),
      sub_order_id: t.subOrderId,
      withdrawal_id: t.withdrawalId,
      created_at: t.createdAt.toISOString(),
    }));
  }

  /** Yêu cầu rút: available → locked, tạo PENDING, ghi withdraw_lock trong cùng giao dịch (đặc tả 4.11). */
  async requestWithdrawal(user: AuthUser, amount: bigint) {
    if (amount <= 0n) throw new AppError('VALIDATION_ERROR', { amount: amount.toString() });
    const seller = await this.sellerOf(user);
    return this.prisma.$transaction(async (tx) => {
      const w = await tx.withdrawal.create({ data: { sellerId: seller.id, amount, status: 'PENDING' } });
      await ledgerWithdrawLock(tx, seller.id, w.id, amount); // ném INSUFFICIENT_BALANCE → hủy cả giao dịch
      return { id: w.id, amount: amount.toString(), status: 'PENDING', requested_at: w.requestedAt.toISOString() };
    });
  }
}
