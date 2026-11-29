import { Injectable, Logger } from '@nestjs/common';
import {
  AppError,
  EventBus,
  SettingsService,
  skipTake,
  toPage,
  writeAudit,
  type AuthUser,
  type PageQuery,
} from '@san/nest-common';
import {
  ORDER_CHECK_DECIDED,
  type OrderPlacedPayload,
  type Page,
  type ReturnResolvedPayload,
  type ShopOrderCancelledPayload,
  type ShopOrderCompletedPayload,
  type ShopOrderDeliveryFailedPayload,
} from '@san/shared';
import { PrismaService } from '../prisma.service';
import { ApprovalSetting } from '../settings';
import type { OrderCheck, OrderCheckStatus, Prisma } from '../../generated/prisma';
import {
  riskLevel,
  scoreOrder,
  type RiskConfig,
  type RiskContext,
  type ScoredHit,
} from './risk-rules';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

type Tx = Prisma.TransactionClient;

/** Luật cứng đã chạm (RSK-01), kèm ngưỡng lúc kiểm */
export interface HardRuleHit {
  rule: 'TOTAL' | 'COD';
  threshold: number;
}

/** Một luật đã chạm: luật cứng (có ngưỡng) hoặc luật điểm P7 (có điểm và lý do) */
export type RuleHit = HardRuleHit | ScoredHit;

/** Một tài khoản dùng chung số điện thoại / địa chỉ / thiết bị với người mua (P7, RSK-04) */
export interface LinkedAccount {
  buyerId: string;
  name: string;
  /** Email đã che bớt, ví dụ ng***@gmail.com */
  email: string;
  via: Array<'PHONE' | 'ADDRESS' | 'DEVICE'>;
  orders: number;
}

export interface OrderCheckView {
  id: string;
  orderId: string;
  orderCode: string;
  buyer: { id: string; name: string; email: string };
  amount: number;
  paymentMethod: string;
  rulesHit: RuleHit[];
  /** P7: tổng điểm luật điểm lúc kiểm, mức rủi ro (HIGH: từ ngưỡng rủi ro cao lúc kiểm) */
  riskScore: number;
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH';
  status: OrderCheckStatus;
  deadline: Date | null;
  reason: string | null;
  decidedByName: string | null;
  decidedAt: Date | null;
  createdAt: Date;
  /** Chỉ ở trang chi tiết: đơn nhận qua sự kiện */
  order?: Pick<OrderPlacedPayload, 'shopOrders' | 'shippingProvince' | 'payBefore' | 'placedAt'>;
  /** Chỉ ở trang chi tiết: lịch sử mua của buyer */
  buyerStats?: {
    orders: number;
    total: number;
    rejected: number;
    /** P7: số đơn con đã hoàn tất, giao thất bại, trả hàng được hoàn tiền (mọi đơn của người mua) */
    completed: number;
    deliveryFailed: number;
    returned: number;
  };
  /** Chỉ ở trang chi tiết (P7): tài khoản dùng chung số điện thoại, địa chỉ hoặc thiết bị */
  linkedAccounts?: LinkedAccount[];
}

/** Luật khởi điểm (FLOW-03 quyết định 2): đơn tổng ≥ ngưỡng, hoặc đơn COD ≥ ngưỡng COD */
export function evaluateRules(
  order: Pick<OrderPlacedPayload, 'total' | 'paymentMethod'>,
  t: { total: number; cod: number },
): HardRuleHit[] {
  const hits: HardRuleHit[] = [];
  if (order.total >= t.total) hits.push({ rule: 'TOTAL', threshold: t.total });
  if (order.paymentMethod === 'COD' && order.total >= t.cod) {
    hits.push({ rule: 'COD', threshold: t.cod });
  }
  return hits;
}

/**
 * Kiểm tra đơn theo luật (RSK-01, FLOW-03). approval-service chỉ lưu quyết định; marketplace nhận
 * order_check.decided rồi tự áp lên đơn. Không bao giờ tự duyệt: quá hạn thì TIMEOUT (đơn bị hủy).
 */
@Injectable()
export class OrderChecksService {
  private readonly logger = new Logger(OrderChecksService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventBus,
    private readonly settings: SettingsService,
  ) {}

  /**
   * Nhận đơn mới: chạy luật cứng (RSK-01) và chấm điểm rủi ro (P7, RSK-02..04). Chạm luật cứng hoặc điểm từ
   * ngưỡng duyệt → chờ admin duyệt trong hạn; còn lại qua ngay. Không bao giờ tự từ chối.
   */
  async onPlaced(p: OrderPlacedPayload, tx: Tx): Promise<void> {
    if (await tx.orderCheck.findUnique({ where: { orderId: p.orderId } })) return;
    const s = await this.settings.values();
    const now = new Date();
    const hard = evaluateRules(p, {
      total: s[ApprovalSetting.totalThreshold]!,
      cod: s[ApprovalSetting.codThreshold]!,
    });
    const cfg = riskConfig(s);
    const risk = scoreOrder(await this.riskContext(tx, p, cfg, now), cfg);
    const hits: RuleHit[] = [...hard, ...risk.hits];
    const pending = hard.length > 0 || risk.score >= s[ApprovalSetting.riskReviewScore]!;
    const signals = p.risk ?? null;
    const check = await tx.orderCheck.create({
      data: {
        orderId: p.orderId,
        orderCode: p.code,
        buyerId: p.buyer.userId,
        buyerName: p.buyer.name,
        buyerEmail: p.buyer.email,
        ownerIds: [...new Set(p.shopOrders.map((so) => so.ownerId))],
        amount: p.total,
        paymentMethod: p.paymentMethod,
        data: JSON.parse(
          JSON.stringify({
            shopOrders: p.shopOrders,
            shippingProvince: p.shippingProvince,
            payBefore: p.payBefore,
            placedAt: p.placedAt,
          }),
        ) as Prisma.InputJsonValue,
        rulesHit: hits as unknown as Prisma.InputJsonValue,
        riskScore: risk.score,
        highRisk: risk.score >= s[ApprovalSetting.riskHighScore]!,
        phoneHash: signals?.phoneHash ?? null,
        addressHash: signals?.addressHash ?? null,
        deviceHash: signals?.deviceHash ?? null,
        voucherCode: signals?.platformVoucherCode ?? null,
        status: pending ? 'PENDING' : 'PASSED',
        deadline: pending
          ? new Date(now.getTime() + s[ApprovalSetting.timeoutHours]! * 3600_000)
          : null,
        decidedAt: pending ? null : now,
      },
    });
    if (!pending) await this.publish(tx, check, 'PASSED', null, null, now);
    else this.logger.log(`Đơn ${p.code} (${p.total}đ, ${risk.score} điểm rủi ro) cần admin duyệt.`);
  }

  /**
   * Gom thông tin cho luật điểm từ chính bảng order_checks (approval không đọc database của service khác):
   * lịch sử người mua (đếm qua sự kiện, RSK-03), các đơn cùng mã băm số điện thoại/thiết bị (RSK-04).
   */
  private async riskContext(
    tx: Tx,
    p: OrderPlacedPayload,
    cfg: RiskConfig,
    now: Date,
  ): Promise<RiskContext> {
    const buyerId = p.buyer.userId;
    const r = p.risk ?? null;
    const phone = r?.phoneHash ?? null;
    const device = r?.deviceHash ?? null;
    /** Đơn của người khác cùng số điện thoại nhận hoặc cùng thiết bị */
    const sameSignal: Prisma.OrderCheckWhereInput[] = [
      ...(phone ? [{ phoneHash: phone }] : []),
      ...(device ? [{ deviceHash: device }] : []),
    ];

    const [history, recentFailed, recentOrders, linkedRows, voucherRows] = await Promise.all([
      tx.orderCheck.aggregate({
        where: { buyerId },
        _sum: { completedCount: true, returnedCount: true },
      }),
      tx.orderCheck.aggregate({
        where: { buyerId, createdAt: { gte: new Date(now.getTime() - cfg.codFailDays * DAY) } },
        _sum: { deliveryFailedCount: true },
      }),
      tx.orderCheck.count({
        where: {
          createdAt: { gte: new Date(now.getTime() - cfg.velocityMinutes * MINUTE) },
          OR: [{ buyerId }, ...(device ? [{ deviceHash: device }] : [])],
        },
      }),
      sameSignal.length
        ? tx.orderCheck.findMany({
            where: {
              buyerId: { not: buyerId },
              createdAt: { gte: new Date(now.getTime() - cfg.linkedDays * DAY) },
              OR: sameSignal,
            },
            select: { buyerId: true, phoneHash: true, deviceHash: true },
            take: 500,
          })
        : [],
      r?.platformVoucherCode && sameSignal.length
        ? tx.orderCheck.findMany({
            where: {
              buyerId: { not: buyerId },
              voucherCode: r.platformVoucherCode,
              OR: sameSignal,
            },
            distinct: ['buyerId'],
            select: { buyerId: true },
            take: 100,
          })
        : [],
    ]);

    let linkedAccounts: RiskContext['linkedAccounts'] = null;
    if (r) {
      const via = new Set<'PHONE' | 'DEVICE'>();
      for (const x of linkedRows) {
        if (phone && x.phoneHash === phone) via.add('PHONE');
        if (device && x.deviceHash === device) via.add('DEVICE');
      }
      linkedAccounts = { count: new Set(linkedRows.map((x) => x.buyerId)).size, via: [...via] };
    }

    // Seller tự mua: trùng số điện thoại / địa chỉ lấy hàng của shop, hoặc thiết bị từng được chủ shop dùng đặt hàng
    let selfDealing: RiskContext['selfDealing'] = null;
    for (const shop of r?.shops ?? []) {
      const so = p.shopOrders.find((x) => x.shopId === shop.shopId);
      if (!so) continue;
      const via: Array<'PHONE' | 'ADDRESS' | 'DEVICE'> = [];
      if (phone && shop.phoneHash === phone) via.push('PHONE');
      if (r?.addressHash && shop.addressHash === r.addressHash) via.push('ADDRESS');
      if (
        device &&
        (await tx.orderCheck.count({ where: { buyerId: so.ownerId, deviceHash: device } })) > 0
      ) {
        via.push('DEVICE');
      }
      if (via.length) {
        selfDealing = { shopName: so.shopName, via };
        break;
      }
    }

    let maxLine: RiskContext['maxLine'] = null;
    for (const item of p.shopOrders.flatMap((so) => so.items)) {
      if (!maxLine || item.quantity > maxLine.quantity) {
        maxLine = { name: item.name, quantity: item.quantity };
      }
    }

    return {
      paymentMethod: p.paymentMethod,
      total: p.total,
      maxLine,
      completedOrders: history._sum.completedCount ?? 0,
      recentDeliveryFailed: recentFailed._sum.deliveryFailedCount ?? 0,
      returnedOrders: history._sum.returnedCount ?? 0,
      // Đơn đang kiểm chưa được ghi nên cộng thêm 1
      recentOrders: recentOrders + 1,
      linkedAccounts,
      voucherReusedBy: r?.platformVoucherCode
        ? { code: r.platformVoucherCode, count: voucherRows.length }
        : null,
      selfDealing,
    };
  }

  /** RSK-03: một đơn con hoàn tất → cộng vào lịch sử người mua (inbox bảo đảm mỗi sự kiện chỉ cộng một lần) */
  async onShopOrderCompleted(p: ShopOrderCompletedPayload, tx: Tx): Promise<void> {
    await tx.orderCheck.updateMany({
      where: { orderId: p.orderId },
      data: { completedCount: { increment: 1 } },
    });
  }

  /** RSK-03: một đơn con giao thất bại lần cuối (người mua không nhận) */
  async onShopOrderDeliveryFailed(p: ShopOrderDeliveryFailedPayload, tx: Tx): Promise<void> {
    await tx.orderCheck.updateMany({
      where: { orderId: p.orderId },
      data: { deliveryFailedCount: { increment: 1 } },
    });
  }

  /** RSK-03: yêu cầu trả hàng kết thúc có hoàn tiền */
  async onReturnResolved(p: ReturnResolvedPayload, tx: Tx): Promise<void> {
    if (p.outcome !== 'REFUND') return;
    await tx.orderCheck.updateMany({
      where: { orderId: p.orderId },
      data: { returnedCount: { increment: 1 } },
    });
  }

  /** Cả đơn tổng bị hủy trong lúc chờ duyệt: đóng hồ sơ, admin không phải duyệt nữa */
  async onCancelled(p: ShopOrderCancelledPayload, tx: Tx): Promise<void> {
    if (!p.orderCancelled) return;
    await tx.orderCheck.updateMany({
      where: { orderId: p.orderId, status: 'PENDING' },
      data: { status: 'CANCELLED', reason: 'Đơn đã bị hủy', decidedAt: new Date() },
    });
  }

  async list(
    q: PageQuery & { status?: OrderCheckStatus; highRisk?: boolean },
  ): Promise<Page<OrderCheckView>> {
    const status = q.status ?? 'PENDING';
    const where: Prisma.OrderCheckWhereInput = {
      status,
      ...(q.highRisk !== undefined ? { highRisk: q.highRisk } : {}),
    };
    const [rows, total, review] = await Promise.all([
      this.prisma.orderCheck.findMany({
        where,
        // Đang chờ: rủi ro cao lên đầu (P7), rồi chờ lâu nhất trước; đã quyết thì mới nhất trước
        orderBy:
          status === 'PENDING'
            ? [{ highRisk: 'desc' }, { createdAt: 'asc' }]
            : [{ decidedAt: 'desc' }],
        ...skipTake(q),
      }),
      this.prisma.orderCheck.count({ where }),
      this.reviewScore(),
    ]);
    return toPage(
      rows.map((c) => view(c, review)),
      total,
      q,
    );
  }

  async detail(checkId: string): Promise<OrderCheckView> {
    const c = await this.prisma.orderCheck.findUnique({ where: { id: checkId } });
    if (!c) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy hồ sơ kiểm tra đơn.');
    const [others, sums, linkedAccounts, review] = await Promise.all([
      this.prisma.orderCheck.findMany({
        where: { buyerId: c.buyerId, id: { not: c.id } },
        select: { amount: true, status: true },
      }),
      this.prisma.orderCheck.aggregate({
        where: { buyerId: c.buyerId },
        _sum: { completedCount: true, deliveryFailedCount: true, returnedCount: true },
      }),
      this.linkedAccounts(c),
      this.reviewScore(),
    ]);
    return {
      ...view(c, review),
      order: c.data as unknown as OrderCheckView['order'],
      buyerStats: {
        orders: others.length,
        total: others.reduce((a, o) => a + o.amount, 0),
        rejected: others.filter((o) => o.status === 'REJECTED' || o.status === 'TIMEOUT').length,
        completed: sums._sum.completedCount ?? 0,
        deliveryFailed: sums._sum.deliveryFailedCount ?? 0,
        returned: sums._sum.returnedCount ?? 0,
      },
      linkedAccounts,
    };
  }

  /** Tài khoản khác dùng chung số điện thoại nhận, địa chỉ nhận hoặc thiết bị với đơn này (mọi lúc, tối đa 20) */
  private async linkedAccounts(c: OrderCheck): Promise<LinkedAccount[]> {
    const or: Prisma.OrderCheckWhereInput[] = [
      ...(c.phoneHash ? [{ phoneHash: c.phoneHash }] : []),
      ...(c.addressHash ? [{ addressHash: c.addressHash }] : []),
      ...(c.deviceHash ? [{ deviceHash: c.deviceHash }] : []),
    ];
    if (!or.length) return [];
    const rows = await this.prisma.orderCheck.findMany({
      where: { buyerId: { not: c.buyerId }, OR: or },
      orderBy: { createdAt: 'desc' },
      select: {
        buyerId: true,
        buyerName: true,
        buyerEmail: true,
        phoneHash: true,
        addressHash: true,
        deviceHash: true,
      },
      take: 500,
    });
    const byBuyer = new Map<string, LinkedAccount>();
    for (const r of rows) {
      const acc = byBuyer.get(r.buyerId) ?? {
        buyerId: r.buyerId,
        name: r.buyerName,
        email: maskEmail(r.buyerEmail),
        via: [],
        orders: 0,
      };
      acc.orders++;
      const add = (v: 'PHONE' | 'ADDRESS' | 'DEVICE') => {
        if (!acc.via.includes(v)) acc.via.push(v);
      };
      if (c.phoneHash && r.phoneHash === c.phoneHash) add('PHONE');
      if (c.addressHash && r.addressHash === c.addressHash) add('ADDRESS');
      if (c.deviceHash && r.deviceHash === c.deviceHash) add('DEVICE');
      byBuyer.set(r.buyerId, acc);
    }
    return [...byBuyer.values()].slice(0, 20);
  }

  private async reviewScore(): Promise<number> {
    const s = await this.settings.values([ApprovalSetting.riskReviewScore]);
    return s[ApprovalSetting.riskReviewScore]!;
  }

  /** Admin FINANCE duyệt/từ chối. Admin là người mua hoặc chủ shop trong đơn → 403 */
  async decide(
    admin: AuthUser,
    checkId: string,
    decision: 'APPROVE' | 'REJECT',
    reason: string | undefined,
  ): Promise<OrderCheckView> {
    if (decision === 'REJECT' && !reason?.trim()) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Dữ liệu chưa hợp lệ.', {
        fields: { reason: 'Vui lòng nhập lý do từ chối.' },
      });
    }
    await this.prisma.$transaction(async (tx) => {
      const c = await tx.orderCheck.findUnique({ where: { id: checkId } });
      if (!c) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy hồ sơ kiểm tra đơn.');
      if (c.buyerId === admin.id || c.ownerIds.includes(admin.id)) {
        throw new AppError(
          403,
          'SELF_APPROVAL_FORBIDDEN',
          'Bạn là người mua hoặc chủ shop trong đơn này nên không được tự duyệt.',
        );
      }
      const now = new Date();
      const status: OrderCheckStatus = decision === 'APPROVE' ? 'PASSED' : 'REJECTED';
      // Cập nhật có điều kiện: hai admin bấm cùng lúc, hoặc đua với job quá hạn, chỉ một bên được
      const { count } = await tx.orderCheck.updateMany({
        where: { id: checkId, status: 'PENDING' },
        data: {
          status,
          reason: reason?.trim() || null,
          decidedBy: admin.id,
          decidedByName: admin.name,
          decidedAt: now,
        },
      });
      if (count === 0) {
        throw new AppError(409, 'ALREADY_DECIDED', 'Hồ sơ này đã được xử lý.');
      }
      await writeAudit(tx, {
        actor: admin,
        action: decision === 'APPROVE' ? 'APPROVE_ORDER' : 'REJECT_ORDER',
        targetType: 'ORDER',
        targetId: c.orderId,
        reason: reason ?? null,
        before: { status: c.status },
        after: { status },
      });
      await this.publish(
        tx,
        c,
        status === 'PASSED' ? 'PASSED' : 'REJECTED',
        reason ?? null,
        admin,
        now,
      );
    });
    return this.detail(checkId);
  }

  /** Job: hồ sơ quá hạn chưa duyệt → TIMEOUT, đơn bị hủy (không bao giờ tự duyệt) */
  async timeout(now = new Date()): Promise<number> {
    const due = await this.prisma.orderCheck.findMany({
      where: { status: 'PENDING', deadline: { lt: now } },
      take: 200,
    });
    let done = 0;
    for (const c of due) {
      done += await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.orderCheck.updateMany({
          where: { id: c.id, status: 'PENDING' },
          data: { status: 'TIMEOUT', reason: 'Quá hạn chưa duyệt', decidedAt: now },
        });
        if (count === 0) return 0;
        await this.publish(tx, c, 'TIMEOUT', 'Quá hạn chưa được duyệt', null, now);
        return 1;
      });
    }
    if (done) this.logger.log(`${done} đơn quá hạn duyệt, tự hủy.`);
    return done;
  }

  private async publish(
    tx: Tx,
    c: OrderCheck,
    result: 'PASSED' | 'REJECTED' | 'TIMEOUT',
    reason: string | null,
    admin: AuthUser | null,
    at: Date,
  ): Promise<void> {
    await this.events.publish(tx, ORDER_CHECK_DECIDED, {
      orderId: c.orderId,
      checkId: c.id,
      result,
      reason,
      decidedBy: admin ? { userId: admin.id, name: admin.name } : null,
      decidedAt: at.toISOString(),
    });
  }
}

/** Điểm và tham số của luật điểm, đọc từ bảng settings (P7) */
function riskConfig(s: Record<string, number | undefined>): RiskConfig {
  const v = (key: string) => s[key]!;
  return {
    points: {
      SELF_DEALING: v(ApprovalSetting.pointsSelfDealing),
      COD_FAIL_HISTORY: v(ApprovalSetting.pointsCodFail),
      VOUCHER_REUSE: v(ApprovalSetting.pointsVoucherReuse),
      LINKED_ACCOUNTS: v(ApprovalSetting.pointsLinkedAccounts),
      VELOCITY: v(ApprovalSetting.pointsVelocity),
      NEW_BUYER: v(ApprovalSetting.pointsNewBuyer),
      HIGH_RETURN: v(ApprovalSetting.pointsHighReturn),
      BULK_QTY: v(ApprovalSetting.pointsBulkQty),
    },
    codFailCount: v(ApprovalSetting.codFailCount),
    codFailDays: v(ApprovalSetting.codFailDays),
    linkedAccounts: v(ApprovalSetting.linkedAccounts),
    linkedDays: v(ApprovalSetting.linkedDays),
    velocityOrders: v(ApprovalSetting.velocityOrders),
    velocityMinutes: v(ApprovalSetting.velocityMinutes),
    newBuyerAmount: v(ApprovalSetting.newBuyerAmount),
    bulkQuantity: v(ApprovalSetting.bulkQuantity),
    returnPercent: v(ApprovalSetting.returnPercent),
    returnMinOrders: v(ApprovalSetting.returnMinOrders),
  };
}

/** "nguyenvana@gmail.com" → "ng***@gmail.com" (admin chỉ cần nhận ra, không cần đủ email người khác) */
export function maskEmail(email: string): string {
  const [name = '', domain = ''] = email.split('@');
  return `${name.slice(0, 2)}***@${domain}`;
}

/**
 * `review`: ngưỡng duyệt hiện tại, để phân MEDIUM/LOW. HIGH theo cờ lưu lúc kiểm (cùng cờ dùng để xếp hàng chờ).
 */
function view(c: OrderCheck, review: number): OrderCheckView {
  return {
    id: c.id,
    orderId: c.orderId,
    orderCode: c.orderCode,
    buyer: { id: c.buyerId, name: c.buyerName, email: c.buyerEmail },
    amount: c.amount,
    paymentMethod: c.paymentMethod,
    rulesHit: c.rulesHit as unknown as RuleHit[],
    riskScore: c.riskScore,
    riskLevel: c.highRisk ? 'HIGH' : riskLevel(c.riskScore, review, Number.POSITIVE_INFINITY),
    status: c.status,
    deadline: c.deadline,
    reason: c.reason,
    decidedByName: c.decidedByName,
    decidedAt: c.decidedAt,
    createdAt: c.createdAt,
  };
}
