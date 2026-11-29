import { Logger } from '@nestjs/common';
import type { PrismaClient } from '@prisma/client';
import type { AppConfig } from '../config/config';
import { notify } from '../common/notify';
import { cancelSubOrder, recomputeOrderStatus, tryOpenSellerGate } from '../orders/lifecycle';
import { cancelUnpaid } from '../orders/orders.service';
import { settlementAmounts } from '../orders/pricing';
import { ledgerHold, ledgerRelease, recordPlatformSubsidy } from '../wallet/ledger';
import { LEDGER_EFFECTS } from '../wallet/ledger.types';

// Tác vụ định kỳ (thiết kế 8.3). Chạy dưới dạng CronJob của nền tảng điều phối, không chạy trong tiến trình
// ứng dụng (CONSTRAINTS 6.4). Chốt chặn thật nằm ở dữ liệu: mỗi đơn là một giao dịch riêng với UPDATE có
// điều kiện, sổ cái có ràng buộc duy nhất — chạy chồng hai lần không ghi tiền hai lần.

const log = new Logger('Jobs');
const BATCH = 500;

export type JobFn = (prisma: PrismaClient, cfg: AppConfig) => Promise<Record<string, unknown>>;

/** Hủy PREPAID quá hạn thanh toán, hoàn tồn kho. Mỗi 5 phút. */
export const cancelExpiredPrepaid: JobFn = async (prisma, cfg) => {
  const mins = cfg.biz.paymentTimeoutMinutes;
  const ids = await prisma.$queryRaw<{ id: number }[]>`
    SELECT id FROM orders
    WHERE status = 'PENDING_PAYMENT' AND created_at < now() - make_interval(mins => ${mins}::int)
    ORDER BY id LIMIT ${BATCH}`;
  let cancelled = 0;
  for (const { id } of ids) {
    if (await prisma.$transaction((tx) => cancelUnpaid(tx, id, { olderThanMinutes: mins }))) cancelled++;
  }
  return { candidates: ids.length, cancelled };
};

/** Hủy đơn con người bán không xác nhận trong ORDER_CONFIRM_HOURS, hoàn tiền nếu đang HELD. Mỗi 15 phút. */
export const expireUnconfirmed: JobFn = async (prisma, cfg) => {
  // Mốc tính từ created_at của đơn con: đặc tả V5 không có cột thời điểm mở cổng cho người bán.
  const ids = await prisma.$queryRaw<{ id: number }[]>`
    SELECT id FROM sub_orders
    WHERE status = 'AWAITING_CONFIRM' AND created_at < now() - make_interval(hours => ${cfg.biz.orderConfirmHours}::int)
    ORDER BY id LIMIT ${BATCH}`;
  let cancelled = 0;
  for (const { id } of ids) {
    const r = await prisma.$transaction((tx) =>
      cancelSubOrder(tx, id, ['AWAITING_CONFIRM'], 'Người bán không xác nhận đúng hạn'),
    );
    if (r.cancelled) cancelled++;
  }
  return { candidates: ids.length, cancelled };
};

/** Đối soát COD giả lập theo từng đơn: COD_COLLECTED → COD_SETTLED + HELD, ghi HOLD. Mỗi 15 phút. */
export const reconcileCod: JobFn = async (prisma, cfg) => {
  const ids = await prisma.$queryRaw<{ id: number }[]>`
    SELECT s.id FROM sub_orders s JOIN shipments sh ON sh.sub_order_id = s.id
    WHERE s.payment_status = 'COD_COLLECTED'
      AND sh.cod_collected_at < now() - make_interval(mins => ${cfg.biz.codReconciliationMin}::int)
      AND NOT EXISTS (SELECT 1 FROM cod_settlements c WHERE c.sub_order_id = s.id)
    ORDER BY s.id LIMIT ${BATCH}`;
  let settled = 0;
  for (const { id } of ids) {
    const ok = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ seller_id: number; subtotal: bigint; seller_discount_amount: bigint }[]>`
        UPDATE sub_orders SET payment_status = 'COD_SETTLED', settlement_status = 'HELD'
        WHERE id = ${id} AND payment_status = 'COD_COLLECTED' AND settlement_status = 'NOT_FUNDED'
        RETURNING seller_id, subtotal, seller_discount_amount`;
      if (rows.length === 0) return false; // lần chạy khác đã xử lý
      const sh = await tx.shipment.findUniqueOrThrow({ where: { subOrderId: id }, select: { codCollectedAmount: true } });
      // settlement_ref UNIQUE: lần chạy thứ hai đâm vào ràng buộc và hủy cả giao dịch.
      await tx.codSettlement.create({
        data: { subOrderId: id, settlementRef: `COD-${id}`, amount: sh.codCollectedAmount ?? 0n, status: 'SETTLED' },
      });
      const r = rows[0];
      await ledgerHold(tx, r.seller_id, id, r.subtotal - r.seller_discount_amount);
      await recordPlatformSubsidy(tx, id, 'subsidy');
      return true;
    });
    if (ok) settled++;
  }
  return { candidates: ids.length, settled };
};

/** Giải ngân khi tới release_due_at và đủ mọi điều kiện (thiết kế 8.3, đặc tả 4.6). Mỗi giờ. */
export const releaseSettlements: JobFn = async (prisma) => {
  const ids = await prisma.$queryRaw<{ id: number }[]>`
    SELECT id FROM sub_orders
    WHERE status = 'DELIVERED' AND settlement_status = 'HELD' AND release_due_at <= now()
    ORDER BY id LIMIT ${BATCH}`;
  let released = 0;
  let blocked = 0;
  for (const { id } of ids) {
    const ok = await releaseOne(prisma, id);
    if (ok) released++;
    else blocked++;
  }
  if (blocked > 0) log.warn(JSON.stringify({ alert: 'settlement_blocked', count: blocked }));
  return { candidates: ids.length, released, blocked };
};

export async function releaseOne(prisma: PrismaClient, subOrderId: number): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<
      { seller_id: number; order_id: number; subtotal: bigint; seller_discount_amount: bigint; fee_rate: string }[]
    >`
      UPDATE sub_orders s SET status = 'COMPLETED', settlement_status = 'RELEASED'
      WHERE s.id = ${subOrderId}
        AND s.status = 'DELIVERED'
        AND now() >= s.release_due_at
        AND s.payment_status IN ('PAID', 'COD_SETTLED')
        AND s.settlement_status = 'HELD'
        AND s.risk_status IN ('CLEARED', 'WATCH', 'RELEASED')
        AND NOT EXISTS (SELECT 1 FROM return_requests r WHERE r.sub_order_id = s.id
                        AND r.status IN ('PENDING', 'ACCEPTED', 'REJECTED_BY_SELLER', 'ESCALATED'))
        AND NOT EXISTS (SELECT 1 FROM disputes d WHERE d.sub_order_id = s.id AND d.status = 'OPEN')
      RETURNING s.seller_id, s.order_id, s.subtotal, s.seller_discount_amount, s.fee_rate_snapshot::text AS fee_rate`;
    // 0 dòng: lần chạy khác đã xử lý hoặc đơn chưa được phép chi (fail-closed với rủi ro chưa có điểm).
    if (rows.length === 0) return false;
    const r = rows[0];

    // Chỉ đọc giá trị đã chốt lúc đặt hàng, không đọc lại cấu hình (CONSTRAINTS 2.5).
    const agg = await tx.orderItem.aggregate({ where: { subOrderId }, _sum: { commissionAmount: true } });
    const commission = agg._sum.commissionAmount ?? 0n;
    const held = r.subtotal - r.seller_discount_amount;
    const { fee, payout } = settlementAmounts(held, commission, r.fee_rate);
    await ledgerRelease(tx, { sellerId: r.seller_id, subOrderId, held, commission, fee, payout });
    await recomputeOrderStatus(tx, r.order_id);

    const seller = await tx.seller.findUniqueOrThrow({ where: { id: r.seller_id }, select: { userId: true } });
    await notify(tx, seller.userId, 'settlement.released', 'Đã giải ngân', `Đơn #${subOrderId}: +${payout} đồng vào ví`, {
      type: 'sub_order',
      id: subOrderId,
    });
    return true;
  });
}

/**
 * Quét đơn chưa có điểm rủi ro (thiết kế 3.7 bước 5). Ghi lại sự kiện vào hộp thư đi; Security gửi lại
 * quyết định đã lưu nên không chấm hai lần. Quá RISK_SCORE_TIMEOUT_MIN thì mở cổng giao hàng kèm cờ chưa
 * chấm điểm; cổng giải ngân không có ngoại lệ. Mỗi 5 phút.
 */
export const rescanRisk: JobFn = async (prisma, cfg) => {
  const stale = await prisma.$queryRaw<{ order_id: number; ids: number[] }[]>`
    SELECT s.order_id, array_agg(s.id ORDER BY s.id) AS ids FROM sub_orders s
    WHERE s.risk_status = 'PENDING'
      AND s.risk_requested_at < now() - make_interval(mins => ${cfg.biz.riskRescanAfterMin}::int)
      AND s.status NOT IN ('COMPLETED', 'CANCELLED', 'REFUNDED')
      AND NOT EXISTS (SELECT 1 FROM outbox_events e
                      WHERE e.sent_at IS NULL AND e.type = 'order.created'
                        AND (e.payload->>'order_id')::int = s.order_id)
    GROUP BY s.order_id ORDER BY s.order_id LIMIT ${BATCH}`;
  for (const s of stale) {
    await prisma.outboxEvent.create({
      data: { type: 'order.created', payload: { order_id: s.order_id, sub_order_ids: s.ids, rescan: true } },
    });
  }

  const overdue = await prisma.$queryRaw<{ id: number }[]>`
    SELECT id FROM sub_orders
    WHERE status = 'PLACED' AND risk_status = 'PENDING'
      AND risk_requested_at < now() - make_interval(mins => ${cfg.biz.riskScoreTimeoutMin}::int)
    ORDER BY id LIMIT ${BATCH}`;
  let opened = 0;
  for (const { id } of overdue) {
    if (await prisma.$transaction((tx) => tryOpenSellerGate(tx, id, cfg.biz.riskScoreTimeoutMin))) opened++;
  }
  if (stale.length > 0 || opened > 0) {
    log.warn(JSON.stringify({ alert: 'risk_unscored', reemitted_orders: stale.length, gate_opened_unscored: opened }));
  }
  return { reemitted_orders: stale.length, gate_opened_unscored: opened };
};

/** Đối soát sổ cái: chỉ đọc và cảnh báo. Mỗi đêm. */
export const reconcileLedger: JobFn = async (prisma) => {
  const mismatches: Record<string, unknown>[] = [];

  // 1. Ba bucket ví khớp tổng bút toán theo ý nghĩa từng loại.
  const wallets = await prisma.sellerWallet.findMany();
  const sums = await prisma.walletTransaction.groupBy({ by: ['sellerId', 'type'], _sum: { amount: true } });
  const expected = new Map<number, { available: bigint; holding: bigint; locked: bigint }>();
  for (const row of sums) {
    const e = expected.get(row.sellerId) ?? { available: 0n, holding: 0n, locked: 0n };
    const amount = row._sum.amount ?? 0n;
    for (const [bucket, sign] of Object.entries(LEDGER_EFFECTS[row.type])) {
      e[bucket as keyof typeof e] += sign === 1 ? amount : -amount;
    }
    expected.set(row.sellerId, e);
  }
  for (const w of wallets) {
    const e = expected.get(w.sellerId) ?? { available: 0n, holding: 0n, locked: 0n };
    if (e.available !== w.availableBalance || e.holding !== w.holdingBalance || e.locked !== w.lockedBalance) {
      mismatches.push({
        check: 'wallet_vs_ledger',
        seller_id: w.sellerId,
        wallet: [w.availableBalance, w.holdingBalance, w.lockedBalance].map(String),
        ledger: [e.available, e.holding, e.locked].map(String),
      });
    }
  }

  // 2. holding của từng người bán bằng tổng giá trị các đơn con đang HELD/ON_HOLD.
  const held = await prisma.$queryRaw<{ seller_id: number; held: bigint }[]>`
    SELECT seller_id, COALESCE(SUM(subtotal - seller_discount_amount), 0)::bigint AS held
    FROM sub_orders WHERE settlement_status IN ('HELD', 'ON_HOLD') GROUP BY seller_id`;
  const heldBy = new Map(held.map((h) => [h.seller_id, h.held]));
  for (const w of wallets) {
    const h = heldBy.get(w.sellerId) ?? 0n;
    if (h !== w.holdingBalance) {
      mismatches.push({ check: 'holding_vs_suborders', seller_id: w.sellerId, holding: String(w.holdingBalance), suborders: String(h) });
    }
  }

  // 3. Trạng thái ký quỹ khớp bút toán: HELD có hold; RELEASED có release; REFUNDED có refund.
  const statusMismatch = await prisma.$queryRaw<{ id: number; settlement_status: string }[]>`
    SELECT s.id, s.settlement_status::text AS settlement_status FROM sub_orders s
    WHERE (s.settlement_status IN ('HELD', 'ON_HOLD', 'RELEASED', 'REFUNDED')
           AND NOT EXISTS (SELECT 1 FROM wallet_transactions t WHERE t.sub_order_id = s.id AND t.type = 'hold'))
       OR (s.settlement_status = 'RELEASED'
           AND NOT EXISTS (SELECT 1 FROM wallet_transactions t WHERE t.sub_order_id = s.id AND t.type = 'release'))
       OR (s.settlement_status = 'REFUNDED'
           AND NOT EXISTS (SELECT 1 FROM wallet_transactions t WHERE t.sub_order_id = s.id AND t.type = 'refund'))
       OR (s.settlement_status = 'NOT_FUNDED'
           AND EXISTS (SELECT 1 FROM wallet_transactions t WHERE t.sub_order_id = s.id))
    LIMIT 100`;
  for (const s of statusMismatch) mismatches.push({ check: 'settlement_vs_ledger', sub_order_id: s.id, status: s.settlement_status });

  // 4. Trợ giá sàn: đơn con đã nhận tiền và có trợ giá phải có bút toán subsidy khớp số tiền.
  const subsidy = await prisma.$queryRaw<{ id: number }[]>`
    SELECT s.id FROM sub_orders s
    WHERE s.platform_subsidy_amount > 0 AND s.settlement_status IN ('HELD', 'ON_HOLD', 'RELEASED', 'REFUNDED')
      AND COALESCE((SELECT SUM(amount) FROM platform_promotion_transactions p
                    WHERE p.sub_order_id = s.id AND p.type = 'subsidy'), 0) <> s.platform_subsidy_amount
    LIMIT 100`;
  for (const s of subsidy) mismatches.push({ check: 'subsidy_vs_suborder', sub_order_id: s.id });

  for (const m of mismatches) log.error(JSON.stringify({ alert: 'ledger_mismatch', ...m }));
  return { wallets: wallets.length, mismatches };
};

/** Dọn các dòng hộp thư đi đã gửi quá bảy ngày. Mỗi đêm. */
export const cleanupOutbox: JobFn = async (prisma) => {
  const deleted = await prisma.$executeRaw`DELETE FROM outbox_events WHERE sent_at < now() - interval '7 days'`;
  return { deleted };
};

export const JOBS: Record<string, JobFn> = {
  'cancel-expired-prepaid': cancelExpiredPrepaid,
  'expire-unconfirmed': expireUnconfirmed,
  'reconcile-cod': reconcileCod,
  'release-settlements': releaseSettlements,
  'rescan-risk': rescanRisk,
  'reconcile-ledger': reconcileLedger,
  'cleanup-outbox': cleanupOutbox,
};
