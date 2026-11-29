import type { WalletBucket, WalletTxnType } from '@prisma/client';

// Ý nghĩa của từng loại bút toán với ba số dư (đặc tả 6.3, thiết kế 3.10).
// Cột amount luôn dương; chiều biến động do loại bút toán quyết định.
// Cột bucket ghi số dư đích (bucket tăng nếu có, nếu không là bucket giảm); balance_after là số dư của bucket đó.
// Mỗi (sub_order_id, type) và (withdrawal_id, type) là duy nhất → chạy lại không ghi tiền lần hai.
//
// Ví dụ giải ngân một đơn con có seller_goods_value = 1.000.000, hoa hồng 50.000, phí 20.000:
//   commission       holding −50.000
//   transaction_fee  holding −20.000
//   release          holding −930.000, available +930.000
// → holding giảm đủ 1.000.000; available tăng 930.000.

export type BucketEffect = Partial<Record<WalletBucket, 1 | -1>>;

export const LEDGER_EFFECTS: Record<WalletTxnType, BucketEffect> = {
  hold: { holding: 1 },
  release: { holding: -1, available: 1 },
  commission: { holding: -1 },
  transaction_fee: { holding: -1 },
  refund: { holding: -1 },
  // freeze/unfreeze để dành cho khóa số dư ngoài luồng rút tiền; chưa dùng trong phạm vi hiện tại.
  freeze: { available: -1, locked: 1 },
  unfreeze: { locked: -1, available: 1 },
  withdraw_lock: { available: -1, locked: 1 },
  withdraw_complete: { locked: -1 },
  withdraw_cancel: { locked: -1, available: 1 },
};
