import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/config';
import { AppError } from '../common/errors';
import { notify } from '../common/notify';
import { PrismaService } from '../common/prisma.service';
import { verifyParams } from '../common/secure-compare';
import { cancelSubOrder } from '../orders/lifecycle';

// Webhook vận chuyển mô phỏng (đặc tả 4.4, thiết kế 3.9). Với COD, xác nhận đã thu tiền chỉ đưa
// payment_status sang COD_COLLECTED; tiền vào ký quỹ ở bước đối soát riêng.

export type ShippingEvent = 'PICKED_UP' | 'IN_TRANSIT' | 'DELIVERED' | 'FAILED' | 'RETURNED';

export interface ShippingWebhookBody {
  tracking_code: string;
  event: ShippingEvent;
  cod_collected_amount?: string;
  signature: string;
}

const EVENTS: ShippingEvent[] = ['PICKED_UP', 'IN_TRANSIT', 'DELIVERED', 'FAILED', 'RETURNED'];

@Injectable()
export class ShippingService {
  private readonly logger = new Logger(ShippingService.name);

  constructor(
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
    private readonly prisma: PrismaService,
  ) {}

  async handleWebhook(body: ShippingWebhookBody): Promise<{ applied: boolean }> {
    if (!verifyParams({ ...body }, this.cfg.webhooks.shippingSecret)) throw new AppError('INVALID_SIGNATURE');
    if (!EVENTS.includes(body.event)) throw new AppError('VALIDATION_ERROR', { event: body.event });
    if (body.cod_collected_amount !== undefined && !/^\d+$/.test(body.cod_collected_amount)) {
      throw new AppError('VALIDATION_ERROR', { cod_collected_amount: body.cod_collected_amount });
    }

    switch (body.event) {
      case 'PICKED_UP':
        return this.simpleTransition(body.tracking_code, ['CREATED'], 'PICKED_UP');
      case 'IN_TRANSIT':
        return this.simpleTransition(body.tracking_code, ['CREATED', 'PICKED_UP'], 'IN_TRANSIT');
      case 'DELIVERED':
        return this.delivered(body.tracking_code, body.cod_collected_amount);
      case 'FAILED':
        return this.failed(body.tracking_code);
      case 'RETURNED':
        return this.returned(body.tracking_code);
    }
  }

  private async simpleTransition(trackingCode: string, from: string[], to: string): Promise<{ applied: boolean }> {
    const n = await this.prisma.$executeRawUnsafe(
      `UPDATE shipments SET status = $1::shipment_status, updated_at = now()
       WHERE tracking_code = $2 AND status::text = ANY($3::text[])`,
      to,
      trackingCode,
      from,
    );
    return { applied: n > 0 };
  }

  private async delivered(trackingCode: string, codCollected?: string): Promise<{ applied: boolean }> {
    const b = this.cfg.biz;
    return this.prisma.$transaction(async (tx) => {
      const ship = await tx.$queryRaw<{ sub_order_id: number }[]>`
        UPDATE shipments SET status = 'DELIVERED', updated_at = now()
        WHERE tracking_code = ${trackingCode} AND status IN ('CREATED', 'PICKED_UP', 'IN_TRANSIT')
        RETURNING sub_order_id`;
      if (ship.length === 0) return { applied: false }; // gửi lại hoặc sai thứ tự: bỏ qua
      const subOrderId = ship[0].sub_order_id;

      // release_due_at = thời hạn đổi trả + thời gian giữ bổ sung nếu gian hàng còn trong giai đoạn mới (đặc tả 4.6).
      const subs = await tx.$queryRaw<
        { order_id: number; subtotal: bigint; seller_discount_amount: bigint; platform_subsidy_amount: bigint; shipping_fee: bigint; payment_status: string }[]
      >`
        UPDATE sub_orders s
        SET status = 'DELIVERED',
            delivered_at = now(),
            release_due_at = now() + make_interval(days => ${b.returnWindowDays}::int
              + CASE WHEN sel.approved_at IS NULL OR sel.approved_at > now() - make_interval(days => ${b.newSellerPeriodDays}::int)
                     THEN ${b.newSellerHoldDays}::int ELSE 0 END)
        FROM sellers sel
        WHERE s.id = ${subOrderId} AND sel.id = s.seller_id AND s.status = 'SHIPPED'
        RETURNING s.order_id, s.subtotal, s.seller_discount_amount, s.platform_subsidy_amount, s.shipping_fee,
                  s.payment_status::text AS payment_status`;
      if (subs.length === 0) throw new AppError('INVALID_STATE', { sub_order_id: subOrderId });
      const s = subs[0];

      if (s.payment_status === 'COD_UNCOLLECTED') {
        const expected = s.subtotal - s.seller_discount_amount - s.platform_subsidy_amount + s.shipping_fee;
        const collected = codCollected !== undefined ? BigInt(codCollected) : null;
        if (collected === expected) {
          await tx.$executeRaw`
            UPDATE shipments SET cod_collected_amount = ${collected}, cod_collected_at = now()
            WHERE sub_order_id = ${subOrderId}`;
          await tx.$executeRaw`
            UPDATE sub_orders SET payment_status = 'COD_COLLECTED'
            WHERE id = ${subOrderId} AND payment_status = 'COD_UNCOLLECTED'`;
        } else {
          this.logger.warn(
            JSON.stringify({ alert: 'cod_amount_mismatch', sub_order_id: subOrderId, expected: expected.toString(), collected: codCollected ?? null }),
          );
        }
      }

      await tx.$executeRaw`
        UPDATE buyer_profiles bp SET completed_orders = completed_orders + 1, updated_at = now()
        FROM orders o WHERE o.id = ${s.order_id} AND bp.user_id = o.user_id`;
      const order = await tx.order.findUniqueOrThrow({ where: { id: s.order_id }, select: { userId: true } });
      await notify(tx, order.userId, 'order.delivered', 'Giao hàng thành công', `Đơn #${subOrderId} đã giao`, {
        type: 'sub_order',
        id: subOrderId,
      });
      return { applied: true };
    });
  }

  /** Giao thất bại. Với COD, người mua từ chối nhận làm tăng tỉ lệ từ chối (đặc tả 4.5.c). */
  private async failed(trackingCode: string): Promise<{ applied: boolean }> {
    return this.prisma.$transaction(async (tx) => {
      const ship = await tx.$queryRaw<{ sub_order_id: number }[]>`
        UPDATE shipments SET status = 'FAILED', updated_at = now()
        WHERE tracking_code = ${trackingCode} AND status IN ('CREATED', 'PICKED_UP', 'IN_TRANSIT')
        RETURNING sub_order_id`;
      if (ship.length === 0) return { applied: false };
      const subs = await tx.$queryRaw<{ order_id: number; payment_status: string }[]>`
        UPDATE sub_orders SET status = 'DELIVERY_FAILED'
        WHERE id = ${ship[0].sub_order_id} AND status = 'SHIPPED'
        RETURNING order_id, payment_status::text AS payment_status`;
      if (subs.length === 0) throw new AppError('INVALID_STATE');
      if (subs[0].payment_status === 'COD_UNCOLLECTED') {
        await tx.$executeRaw`
          UPDATE buyer_profiles bp
          SET refused_orders = refused_orders + 1,
              refusal_rate = LEAST(1, (refused_orders + 1)::numeric / GREATEST(total_orders, 1)),
              updated_at = now()
          FROM orders o WHERE o.id = ${subs[0].order_id} AND bp.user_id = o.user_id`;
      }
      return { applied: true };
    });
  }

  /** Hàng hoàn về người bán sau khi giao thất bại: kết thúc đơn con ở CANCELLED, hoàn tồn kho và tiền nếu có. */
  private async returned(trackingCode: string): Promise<{ applied: boolean }> {
    return this.prisma.$transaction(async (tx) => {
      const ship = await tx.$queryRaw<{ sub_order_id: number }[]>`
        UPDATE shipments SET status = 'RETURNED', updated_at = now()
        WHERE tracking_code = ${trackingCode} AND status = 'FAILED'
        RETURNING sub_order_id`;
      if (ship.length === 0) return { applied: false };
      const r = await cancelSubOrder(tx, ship[0].sub_order_id, ['DELIVERY_FAILED'], 'Giao hàng thất bại, hàng đã hoàn');
      if (!r.cancelled) throw new AppError('INVALID_STATE');
      return { applied: true };
    });
  }
}
