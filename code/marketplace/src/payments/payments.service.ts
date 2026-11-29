import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/config';
import { AppError } from '../common/errors';
import { PrismaService } from '../common/prisma.service';
import { verifyParams } from '../common/secure-compare';
import { tryOpenSellerGate } from '../orders/lifecycle';
import { ledgerHold, recordPlatformSubsidy } from '../wallet/ledger';

export interface PaymentWebhookBody {
  order_id: string;
  gateway_txn_id: string;
  amount: string;
  status: string;
  signature: string;
}

export type PaymentWebhookResult = 'confirmed' | 'duplicate' | 'refund_required' | 'ignored';

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * Webhook trả trước (thiết kế 3.9). Chỉ webhook có chữ ký hợp lệ mới xác nhận tiền.
   * Gửi lại dừng ở UNIQUE(gateway_txn_id) và vẫn trả thành công.
   */
  async handleWebhook(body: PaymentWebhookBody): Promise<PaymentWebhookResult> {
    if (!verifyParams({ ...body }, this.cfg.webhooks.paymentSecret)) throw new AppError('INVALID_SIGNATURE');
    if (body.status !== 'SUCCESS') return 'ignored';
    if (!/^\d+$/.test(body.order_id) || !/^\d+$/.test(body.amount)) throw new AppError('VALIDATION_ERROR');
    const orderId = Number(body.order_id);
    const amount = BigInt(body.amount);

    const result = await this.prisma.$transaction(
      async (tx) => {
        const order = await tx.order.findUnique({ where: { id: orderId }, select: { total: true, paymentMethod: true } });
        if (!order || order.paymentMethod !== 'prepaid') throw new AppError('NOT_FOUND', { order_id: orderId });
        if (order.total !== amount) throw new AppError('PAYMENT_AMOUNT_MISMATCH', { expected: order.total.toString() });

        const inserted = await tx.$queryRaw<{ id: number }[]>`
          INSERT INTO payments (order_id, gateway_txn_id, amount, status, paid_at)
          VALUES (${orderId}, ${body.gateway_txn_id}, ${amount}, 'PAID', now())
          ON CONFLICT (gateway_txn_id) DO NOTHING
          RETURNING id`;
        if (inserted.length === 0) return { kind: 'duplicate' as const, subIds: [] };

        const n = await tx.$executeRaw`
          UPDATE orders SET status = 'PROCESSING', payment_status = 'PAID'
          WHERE id = ${orderId} AND status = 'PENDING_PAYMENT'`;
        if (n === 0) {
          // Tiền về sau khi đơn đã hủy (quá hạn hoặc người mua hủy): đánh dấu cần hoàn.
          await tx.$executeRaw`UPDATE payments SET status = 'REFUND_REQUIRED' WHERE id = ${inserted[0].id}`;
          await tx.$executeRaw`UPDATE orders SET payment_status = 'REFUND_REQUIRED' WHERE id = ${orderId}`;
          return { kind: 'refund_required' as const, subIds: [] };
        }

        // Tiền đã về: từng đơn con sang PAID + HELD và ghi HOLD (CONSTRAINTS 1.5).
        const subs = await tx.$queryRaw<{ id: number; seller_id: number; subtotal: bigint; seller_discount_amount: bigint }[]>`
          UPDATE sub_orders SET payment_status = 'PAID', settlement_status = 'HELD'
          WHERE order_id = ${orderId} AND payment_status = 'PENDING' AND settlement_status = 'NOT_FUNDED'
          RETURNING id, seller_id, subtotal, seller_discount_amount`;
        for (const s of subs.sort((a, b) => a.id - b.id)) {
          await ledgerHold(tx, s.seller_id, s.id, s.subtotal - s.seller_discount_amount);
          await recordPlatformSubsidy(tx, s.id, 'subsidy');
        }
        for (const s of subs) await tryOpenSellerGate(tx, s.id, this.cfg.biz.riskScoreTimeoutMin);
        return { kind: 'confirmed' as const, subIds: subs.map((s) => s.id) };
      },
      { timeout: 10000 },
    );

    if (result.kind === 'refund_required') {
      this.logger.warn(JSON.stringify({ alert: 'payment_after_cancel', order_id: orderId, gateway_txn_id: body.gateway_txn_id }));
    }
    return result.kind;
  }
}
