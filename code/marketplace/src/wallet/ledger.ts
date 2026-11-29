import { AppError } from '../common/errors';
import type { Tx } from '../common/prisma.service';

// Mọi thay đổi số dư = một UPDATE nguyên tử có điều kiện + bút toán trong cùng giao dịch (thiết kế 3.10).
// Không đọc số dư ra ứng dụng rồi ghi lại. Bút toán trùng (sub_order_id, type) làm hủy cả giao dịch.
// Các hàm ở đây luôn được gọi sau một câu chuyển trạng thái có điều kiện đã thành công.

type Balances = { available_balance: bigint; holding_balance: bigint; locked_balance: bigint };

function one(rows: Balances[], reason: string): Balances {
  if (rows.length !== 1) throw new AppError('LEDGER_INVARIANT_BROKEN', { reason });
  return rows[0];
}

/** Tiền đã về nền tảng: tăng holding (chỉ gọi khi payment_state sang HELD — CONSTRAINTS 1.5). */
export async function ledgerHold(tx: Tx, sellerId: number, subOrderId: number, amount: bigint): Promise<void> {
  const b = one(
    await tx.$queryRaw<Balances[]>`
      INSERT INTO seller_wallets (seller_id, holding_balance, updated_at)
      VALUES (${sellerId}, ${amount}, now())
      ON CONFLICT (seller_id) DO UPDATE
        SET holding_balance = seller_wallets.holding_balance + EXCLUDED.holding_balance, updated_at = now()
      RETURNING available_balance, holding_balance, locked_balance`,
    'hold',
  );
  await tx.walletTransaction.create({
    data: { sellerId, subOrderId, type: 'hold', amount, bucket: 'holding', balanceAfter: b.holding_balance },
  });
}

/** Giải ngân: holding giảm toàn bộ giá trị đang giữ, available tăng phần người bán nhận (thiết kế 3.10, 8.3). */
export async function ledgerRelease(
  tx: Tx,
  a: { sellerId: number; subOrderId: number; held: bigint; commission: bigint; fee: bigint; payout: bigint },
): Promise<void> {
  if (a.commission + a.fee + a.payout !== a.held) throw new AppError('LEDGER_INVARIANT_BROKEN', { reason: 'release sum' });
  const b = one(
    await tx.$queryRaw<Balances[]>`
      UPDATE seller_wallets
      SET holding_balance = holding_balance - ${a.held},
          available_balance = available_balance + ${a.payout},
          updated_at = now()
      WHERE seller_id = ${a.sellerId} AND holding_balance >= ${a.held}
      RETURNING available_balance, holding_balance, locked_balance`,
    'release: holding không đủ',
  );
  const holdingBefore = b.holding_balance + a.held;
  const afterCommission = holdingBefore - a.commission;
  const afterFee = afterCommission - a.fee;
  await tx.walletTransaction.createMany({
    data: [
      { sellerId: a.sellerId, subOrderId: a.subOrderId, type: 'commission', amount: a.commission, bucket: 'holding', balanceAfter: afterCommission },
      { sellerId: a.sellerId, subOrderId: a.subOrderId, type: 'transaction_fee', amount: a.fee, bucket: 'holding', balanceAfter: afterFee },
      { sellerId: a.sellerId, subOrderId: a.subOrderId, type: 'release', amount: a.payout, bucket: 'available', balanceAfter: b.available_balance },
    ],
  });
}

/** Hoàn tiền khi tiền còn trong ký quỹ: chỉ là thao tác ghi sổ trên holding (đặc tả 4.7). */
export async function ledgerRefundHeld(tx: Tx, sellerId: number, subOrderId: number, amount: bigint): Promise<void> {
  const b = one(
    await tx.$queryRaw<Balances[]>`
      UPDATE seller_wallets
      SET holding_balance = holding_balance - ${amount}, updated_at = now()
      WHERE seller_id = ${sellerId} AND holding_balance >= ${amount}
      RETURNING available_balance, holding_balance, locked_balance`,
    'refund: holding không đủ',
  );
  await tx.walletTransaction.create({
    data: { sellerId, subOrderId, type: 'refund', amount, bucket: 'holding', balanceAfter: b.holding_balance },
  });
}

/** Tạo yêu cầu rút: available → locked; 0 dòng nghĩa là số dư không đủ. */
export async function ledgerWithdrawLock(tx: Tx, sellerId: number, withdrawalId: number, amount: bigint): Promise<void> {
  const rows = await tx.$queryRaw<Balances[]>`
    UPDATE seller_wallets
    SET available_balance = available_balance - ${amount}, locked_balance = locked_balance + ${amount}, updated_at = now()
    WHERE seller_id = ${sellerId} AND available_balance >= ${amount}
    RETURNING available_balance, holding_balance, locked_balance`;
  if (rows.length === 0) throw new AppError('INSUFFICIENT_BALANCE');
  await tx.walletTransaction.create({
    data: { sellerId, withdrawalId, type: 'withdraw_lock', amount, bucket: 'locked', balanceAfter: rows[0].locked_balance },
  });
}

/** Duyệt rút: giảm locked, không trừ available lần hai (đặc tả 4.11). */
export async function ledgerWithdrawComplete(tx: Tx, sellerId: number, withdrawalId: number, amount: bigint): Promise<void> {
  const b = one(
    await tx.$queryRaw<Balances[]>`
      UPDATE seller_wallets
      SET locked_balance = locked_balance - ${amount}, updated_at = now()
      WHERE seller_id = ${sellerId} AND locked_balance >= ${amount}
      RETURNING available_balance, holding_balance, locked_balance`,
    'withdraw_complete: locked không đủ',
  );
  await tx.walletTransaction.create({
    data: { sellerId, withdrawalId, type: 'withdraw_complete', amount, bucket: 'locked', balanceAfter: b.locked_balance },
  });
}

/** Từ chối rút: locked → available bằng bút toán đảo. */
export async function ledgerWithdrawCancel(tx: Tx, sellerId: number, withdrawalId: number, amount: bigint): Promise<void> {
  const b = one(
    await tx.$queryRaw<Balances[]>`
      UPDATE seller_wallets
      SET locked_balance = locked_balance - ${amount}, available_balance = available_balance + ${amount}, updated_at = now()
      WHERE seller_id = ${sellerId} AND locked_balance >= ${amount}
      RETURNING available_balance, holding_balance, locked_balance`,
    'withdraw_cancel: locked không đủ',
  );
  await tx.walletTransaction.create({
    data: { sellerId, withdrawalId, type: 'withdraw_cancel', amount, bucket: 'available', balanceAfter: b.available_balance },
  });
}

/** Ghi trợ giá của sàn khi tiền vào ký quỹ, hoặc bút toán đảo khi hủy/hoàn (đặc tả 4.9.e). */
export async function recordPlatformSubsidy(
  tx: Tx,
  subOrderId: number,
  type: 'subsidy' | 'subsidy_reversal',
): Promise<void> {
  const usage = await tx.voucherUsage.findFirst({
    where: { subOrderId, platformSubsidyAmount: { gt: 0n } },
  });
  if (!usage) return;
  await tx.platformPromotionTransaction.create({
    data: {
      voucherId: usage.voucherId,
      orderId: usage.orderId,
      subOrderId,
      type,
      amount: usage.platformSubsidyAmount,
    },
  });
}
