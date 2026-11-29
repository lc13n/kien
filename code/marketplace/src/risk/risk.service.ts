import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/config';
import { writeAdminLog } from '../audit/audit';
import type { AuthUser } from '../auth/auth.types';
import { AppError } from '../common/errors';
import { PrismaService, type Tx } from '../common/prisma.service';
import { cancelSubOrder, tryOpenSellerGate } from '../orders/lifecycle';

// Trạng thái rủi ro của đơn con (thiết kế 3.7). Mọi lần đổi là UPDATE có điều kiện trên giá trị hiện tại,
// nên lời gọi ngược đến muộn không ghi đè quyết định của nhân viên rủi ro.

export type RiskDecision = 'CLEARED' | 'WATCH' | 'HOLD';

@Injectable()
export class RiskService {
  constructor(
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
    private readonly prisma: PrismaService,
  ) {}

  /** Security gọi ngược: PENDING → CLEARED/WATCH/HOLD, rồi thử mở cổng cho người bán. */
  async applyDecision(subOrderId: number, decision: RiskDecision): Promise<{ applied: boolean; gate_opened: boolean }> {
    return this.prisma.$transaction(async (tx) => {
      const n = await tx.$executeRawUnsafe(
        `UPDATE sub_orders SET risk_status = $1::risk_status WHERE id = $2 AND risk_status = 'PENDING'`,
        decision,
        subOrderId,
      );
      if (n === 0) return { applied: false, gate_opened: false };
      const gate = decision === 'HOLD' ? false : await tryOpenSellerGate(tx, subOrderId, this.cfg.biz.riskScoreTimeoutMin);
      return { applied: true, gate_opened: gate };
    });
  }

  async listHeld() {
    const rows = await this.prisma.subOrder.findMany({
      where: { riskStatus: 'HOLD' },
      orderBy: { id: 'asc' },
      take: 100,
      select: { id: true, orderId: true, sellerId: true, status: true, subtotal: true, settlementStatus: true, createdAt: true },
    });
    return rows.map((r) => ({
      id: r.id,
      order_id: r.orderId,
      seller_id: r.sellerId,
      status: r.status,
      settlement_status: r.settlementStatus,
      subtotal: r.subtotal.toString(),
      created_at: r.createdAt.toISOString(),
    }));
  }

  /** HOLD → RELEASED: đơn đi tiếp như CLEARED; các điều kiện giải ngân khác vẫn được kiểm tra riêng. */
  async release(actor: AuthUser, subOrderId: number, reason: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.assertNotOwnShop(tx, actor, subOrderId);
      const n = await tx.$executeRaw`
        UPDATE sub_orders SET risk_status = 'RELEASED' WHERE id = ${subOrderId} AND risk_status = 'HOLD'`;
      if (n === 0) throw new AppError('INVALID_STATE');
      await writeAdminLog(tx, {
        actorId: actor.userId,
        actorRole: 'risk_officer',
        action: 'release_settlement',
        targetType: 'sub_order',
        targetId: subOrderId,
        reason,
        before: { risk_status: 'HOLD' },
        after: { risk_status: 'RELEASED' },
      });
      const gate = await tryOpenSellerGate(tx, subOrderId, this.cfg.biz.riskScoreTimeoutMin);
      return { risk_status: 'RELEASED', gate_opened: gate };
    });
  }

  /**
   * HOLD → REJECTED: hủy đơn con nếu chưa bàn giao vận chuyển, hoàn tồn kho và hoàn tiền nếu đã có tiền
   * trong ký quỹ. Đơn đã giao đi thì giữ nguyên trạng thái; giải ngân bị chặn vĩnh viễn vì rủi ro là REJECTED.
   */
  async reject(actor: AuthUser, subOrderId: number, reason: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.assertNotOwnShop(tx, actor, subOrderId);
      const n = await tx.$executeRaw`
        UPDATE sub_orders SET risk_status = 'REJECTED' WHERE id = ${subOrderId} AND risk_status = 'HOLD'`;
      if (n === 0) throw new AppError('INVALID_STATE');
      const r = await cancelSubOrder(tx, subOrderId, ['PLACED', 'AWAITING_CONFIRM', 'CONFIRMED'], 'Bị từ chối do rủi ro');
      await writeAdminLog(tx, {
        actorId: actor.userId,
        actorRole: 'risk_officer',
        action: 'freeze_settlement',
        targetType: 'sub_order',
        targetId: subOrderId,
        reason,
        before: { risk_status: 'HOLD' },
        after: { risk_status: 'REJECTED', cancelled: r.cancelled, refunded: r.refunded },
      });
      return { risk_status: 'REJECTED', cancelled: r.cancelled, refunded: r.refunded.toString() };
    });
  }

  /** Quyền theo đối tượng: không xử lý đơn của gian hàng chính mình (đặc tả 2.4.e). */
  private async assertNotOwnShop(tx: Tx, actor: AuthUser, subOrderId: number) {
    const sub = await tx.subOrder.findUnique({ where: { id: subOrderId }, select: { seller: { select: { userId: true } } } });
    if (!sub) throw new AppError('NOT_FOUND', { sub_order_id: subOrderId });
    if (sub.seller.userId === actor.userId) throw new AppError('SELF_APPROVAL_FORBIDDEN');
  }
}
