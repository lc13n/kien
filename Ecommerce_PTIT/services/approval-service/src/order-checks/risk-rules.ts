/**
 * Luật điểm chống gian lận (P7: RSK-02..04). Hàm thuần: không đụng database, test được từng luật.
 * order-checks.service.ts truy vấn lịch sử (RiskContext) rồi gọi scoreOrder. Luật cứng TOTAL/COD (RSK-01) vẫn ở
 * evaluateRules; hai loại luật lưu chung cột rules_hit.
 */

export type ScoredRule =
  | 'SELF_DEALING'
  | 'COD_FAIL_HISTORY'
  | 'VOUCHER_REUSE'
  | 'LINKED_ACCOUNTS'
  | 'VELOCITY'
  | 'NEW_BUYER'
  | 'HIGH_RETURN'
  | 'BULK_QTY';

/** Một luật điểm đã chạm: số điểm và lý do đọc được (hiện cho admin) */
export interface ScoredHit {
  rule: ScoredRule;
  points: number;
  detail: string;
}

/** Điểm của từng luật (0 = tắt) và các tham số */
export interface RiskConfig {
  points: Record<ScoredRule, number>;
  codFailCount: number;
  codFailDays: number;
  linkedAccounts: number;
  linkedDays: number;
  velocityOrders: number;
  velocityMinutes: number;
  newBuyerAmount: number;
  bulkQuantity: number;
  returnPercent: number;
  returnMinOrders: number;
}

/** Thông tin đã truy vấn sẵn về đơn và người mua */
export interface RiskContext {
  paymentMethod: 'VNPAY' | 'COD';
  total: number;
  /** Số lượng lớn nhất của một dòng hàng, kèm tên món */
  maxLine: { name: string; quantity: number } | null;
  /** Tổng số đơn con đã hoàn tất của người mua (mọi lúc) */
  completedOrders: number;
  /** Số đơn con giao thất bại của người mua trong `codFailDays` ngày */
  recentDeliveryFailed: number;
  /** Số đơn con có trả hàng được hoàn tiền (mọi lúc) */
  returnedOrders: number;
  /** Số đơn của cùng tài khoản hoặc cùng thiết bị trong `velocityMinutes` phút, tính cả đơn này */
  recentOrders: number;
  /** Số tài khoản khác dùng chung số điện thoại nhận hoặc thiết bị trong `linkedDays` ngày; null = không có tín hiệu */
  linkedAccounts: { count: number; via: Array<'PHONE' | 'DEVICE'> } | null;
  /** Số tài khoản khác cùng số điện thoại/thiết bị đã dùng mã voucher sàn này; null = đơn không dùng voucher sàn hoặc không có tín hiệu */
  voucherReusedBy: { code: string; count: number } | null;
  /** Người mua trùng thông tin với một shop trong đơn; null = không trùng hoặc không có tín hiệu */
  selfDealing: { shopName: string; via: Array<'PHONE' | 'ADDRESS' | 'DEVICE'> } | null;
}

export interface RiskResult {
  score: number;
  hits: ScoredHit[];
}

const VIA_TEXT: Record<'PHONE' | 'ADDRESS' | 'DEVICE', string> = {
  PHONE: 'số điện thoại',
  ADDRESS: 'địa chỉ',
  DEVICE: 'thiết bị',
};
const viaText = (via: Array<'PHONE' | 'ADDRESS' | 'DEVICE'>) =>
  via.map((v) => VIA_TEXT[v]).join(', ');
const money = (n: number) => `${n.toLocaleString('vi-VN')}đ`;

/**
 * Chấm điểm một đơn: cộng điểm mọi luật chạm (luật có điểm 0 coi như tắt, không hiện). Thứ tự kết quả theo
 * điểm giảm dần để admin thấy lý do nặng nhất trước.
 */
export function scoreOrder(ctx: RiskContext, cfg: RiskConfig): RiskResult {
  const hits: ScoredHit[] = [];
  const hit = (rule: ScoredRule, detail: string) => {
    const points = cfg.points[rule];
    if (points > 0) hits.push({ rule, points, detail });
  };

  if (ctx.selfDealing) {
    hit(
      'SELF_DEALING',
      `Người mua trùng ${viaText(ctx.selfDealing.via)} với shop "${ctx.selfDealing.shopName}" trong đơn`,
    );
  }
  if (ctx.paymentMethod === 'COD' && ctx.recentDeliveryFailed >= cfg.codFailCount) {
    hit(
      'COD_FAIL_HISTORY',
      `Đơn COD; người mua có ${ctx.recentDeliveryFailed} đơn giao thất bại trong ${cfg.codFailDays} ngày`,
    );
  }
  if (ctx.voucherReusedBy && ctx.voucherReusedBy.count > 0) {
    hit(
      'VOUCHER_REUSE',
      `Voucher sàn ${ctx.voucherReusedBy.code} đã được ${ctx.voucherReusedBy.count} tài khoản khác cùng số điện thoại/thiết bị dùng`,
    );
  }
  if (ctx.linkedAccounts && ctx.linkedAccounts.count >= cfg.linkedAccounts) {
    hit(
      'LINKED_ACCOUNTS',
      `${viaText(ctx.linkedAccounts.via)} đã dùng cho ${ctx.linkedAccounts.count} tài khoản khác trong ${cfg.linkedDays} ngày`.replace(
        /^./,
        (c) => c.toUpperCase(),
      ),
    );
  }
  if (ctx.recentOrders >= cfg.velocityOrders) {
    hit(
      'VELOCITY',
      `${ctx.recentOrders} đơn từ cùng tài khoản hoặc thiết bị trong ${cfg.velocityMinutes} phút`,
    );
  }
  if (ctx.completedOrders === 0 && ctx.total >= cfg.newBuyerAmount) {
    hit('NEW_BUYER', `Người mua chưa có đơn hoàn tất nào, đơn ${money(ctx.total)}`);
  }
  if (
    ctx.completedOrders >= cfg.returnMinOrders &&
    ctx.returnedOrders * 100 > cfg.returnPercent * ctx.completedOrders
  ) {
    const pct = Math.round((ctx.returnedOrders * 100) / ctx.completedOrders);
    hit(
      'HIGH_RETURN',
      `Trả hàng ${ctx.returnedOrders}/${ctx.completedOrders} đơn hoàn tất (${pct}%)`,
    );
  }
  if (ctx.maxLine && ctx.maxLine.quantity >= cfg.bulkQuantity) {
    hit('BULK_QTY', `Mua ${ctx.maxLine.quantity} cái "${ctx.maxLine.name}" trong một đơn`);
  }

  hits.sort((a, b) => b.points - a.points);
  return { score: hits.reduce((s, h) => s + h.points, 0), hits };
}

/** Mức rủi ro để hiện nhãn: theo điểm lúc kiểm và hai ngưỡng */
export function riskLevel(
  score: number,
  reviewScore: number,
  highScore: number,
): 'LOW' | 'MEDIUM' | 'HIGH' {
  if (score >= highScore) return 'HIGH';
  if (score >= reviewScore) return 'MEDIUM';
  return 'LOW';
}
