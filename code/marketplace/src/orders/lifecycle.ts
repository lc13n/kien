import type { SubOrderStatus } from '@prisma/client';
import { Prisma } from '@prisma/client';
import { notify } from '../common/notify';
import type { Tx } from '../common/prisma.service';
import { ledgerRefundHeld, recordPlatformSubsidy } from '../wallet/ledger';

// Các bước chuyển trạng thái đơn con dùng chung cho API, webhook và tác vụ định kỳ.
// Mọi chuyển trạng thái là UPDATE có điều kiện trên trạng thái hiện tại, kiểm tra số dòng (CONSTRAINTS 1.3).

/**
 * Cổng chuyển đơn cho người bán (thiết kế 3.8). PREPAID phải PAID; COD phải chưa thu (đơn COD chỉ
 * được tạo khi người mua đủ điều kiện). Rủi ro phải cho phép, hoặc còn PENDING nhưng quá RISK_SCORE_TIMEOUT_MIN.
 */
export async function tryOpenSellerGate(tx: Tx, subOrderId: number, riskTimeoutMin: number): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: number; seller_id: number; order_id: number; risk_status: string }[]>`
    UPDATE sub_orders s SET status = 'AWAITING_CONFIRM'
    FROM orders o
    WHERE s.id = ${subOrderId}
      AND o.id = s.order_id
      AND s.status = 'PLACED'
      AND ((o.payment_method = 'prepaid' AND s.payment_status = 'PAID')
        OR (o.payment_method = 'cod' AND s.payment_status = 'COD_UNCOLLECTED'))
      AND (s.risk_status IN ('CLEARED', 'WATCH', 'RELEASED')
        OR (s.risk_status = 'PENDING' AND s.risk_requested_at < now() - make_interval(mins => ${riskTimeoutMin}::int)))
    RETURNING s.id, s.seller_id, s.order_id, s.risk_status::text AS risk_status`;
  if (rows.length === 0) return false;
  const seller = await tx.seller.findUniqueOrThrow({ where: { id: rows[0].seller_id }, select: { userId: true } });
  const unscored = rows[0].risk_status === 'PENDING' ? ' (chưa có điểm rủi ro)' : '';
  await notify(tx, seller.userId, 'order.new', 'Đơn hàng mới', `Đơn #${subOrderId} cần xác nhận${unscored}`, {
    type: 'sub_order',
    id: subOrderId,
  });
  return true;
}

/**
 * Cộng lại tồn kho của một hoặc nhiều đơn con, theo product_id tăng dần trên toàn bộ các dòng
 * như lúc trừ, để không khóa chéo với giao dịch đặt hàng đang chạy (CONSTRAINTS 1.2).
 */
export async function restoreStock(tx: Tx, subOrderIds: number | number[]): Promise<void> {
  const ids = Array.isArray(subOrderIds) ? subOrderIds : [subOrderIds];
  if (ids.length === 0) return;
  const items = await tx.orderItem.groupBy({
    by: ['productId'],
    where: { subOrderId: { in: ids } },
    _sum: { quantity: true },
    orderBy: { productId: 'asc' },
  });
  for (const it of items) {
    await tx.$executeRaw`UPDATE products SET stock = stock + ${it._sum.quantity ?? 0} WHERE id = ${it.productId}`;
  }
}

export interface CancelResult {
  cancelled: boolean;
  refunded: bigint;
}

/**
 * Hủy đơn con từ một trong các trạng thái cho phép. Nếu tiền đang HELD thì hoàn: settlement và payment
 * sang REFUNDED, ghi bút toán refund trên holding và đảo trợ giá sàn. COD chưa đối soát thì không tạo hoàn tiền.
 */
export async function cancelSubOrder(
  tx: Tx,
  subOrderId: number,
  from: SubOrderStatus[],
  reason: string,
): Promise<CancelResult> {
  const rows = await tx.$queryRaw<
    { order_id: number; seller_id: number; settlement_status: string; subtotal: bigint; seller_discount_amount: bigint }[]
  >`
    UPDATE sub_orders
    SET status = 'CANCELLED',
        payment_status = CASE WHEN settlement_status = 'HELD' THEN 'REFUNDED'::sub_order_payment_status ELSE payment_status END,
        settlement_status = CASE WHEN settlement_status = 'HELD' THEN 'REFUNDED'::settlement_status ELSE settlement_status END
    WHERE id = ${subOrderId}
      AND status::text IN (${Prisma.join(from)})
    RETURNING order_id, seller_id, settlement_status::text AS settlement_status, subtotal, seller_discount_amount`;
  if (rows.length === 0) return { cancelled: false, refunded: 0n };
  const r = rows[0];

  await restoreStock(tx, subOrderId);

  let refunded = 0n;
  // Chỉ HELD mới chuyển thành REFUNDED trong câu trên, nên REFUNDED ở đây nghĩa là trước đó đang giữ tiền.
  if (r.settlement_status === 'REFUNDED') {
    const held = r.subtotal - r.seller_discount_amount;
    await ledgerRefundHeld(tx, r.seller_id, subOrderId, held);
    await recordPlatformSubsidy(tx, subOrderId, 'subsidy_reversal');
    refunded = held;
  }

  const order = await tx.order.findUniqueOrThrow({ where: { id: r.order_id }, select: { userId: true } });
  await notify(tx, order.userId, 'order.cancelled', 'Đơn hàng đã hủy', `Đơn #${subOrderId} đã hủy: ${reason}`, {
    type: 'sub_order',
    id: subOrderId,
  });
  await recomputeOrderStatus(tx, r.order_id);
  return { cancelled: true, refunded };
}

/**
 * Đơn cha (đặc tả 5.1): còn đơn con chưa kết thúc → giữ PROCESSING; tất cả hủy → CANCELLED;
 * tất cả kết thúc mà không phải toàn bộ hủy → COMPLETED.
 */
export async function recomputeOrderStatus(tx: Tx, orderId: number): Promise<void> {
  await tx.$executeRaw`
    UPDATE orders o
    SET status = CASE WHEN agg.all_cancelled THEN 'CANCELLED'::order_status ELSE 'COMPLETED'::order_status END
    FROM (
      SELECT order_id,
             bool_and(status IN ('COMPLETED', 'CANCELLED', 'REFUNDED')) AS all_done,
             bool_and(status = 'CANCELLED') AS all_cancelled
      FROM sub_orders WHERE order_id = ${orderId} GROUP BY order_id
    ) agg
    WHERE o.id = agg.order_id AND o.status = 'PROCESSING' AND agg.all_done`;
}
