import { Injectable } from '@nestjs/common';
import { writeAdminLog } from '../audit/audit';
import type { AuthUser } from '../auth/auth.types';
import { AppError } from '../common/errors';
import { notify } from '../common/notify';
import { PrismaService, type Tx } from '../common/prisma.service';
import { ledgerWithdrawCancel, ledgerWithdrawComplete } from './ledger';

// Duyệt rút tiền (đặc tả 4.11, R-04). Mỗi yêu cầu chỉ được quyết định một lần: UPDATE có điều kiện
// trên status = 'PENDING', bấm duyệt hai lần không chi hai lần.

@Injectable()
export class WithdrawalsService {
  constructor(private readonly prisma: PrismaService) {}

  async listPending() {
    const rows = await this.prisma.withdrawal.findMany({ where: { status: 'PENDING' }, orderBy: { id: 'asc' }, take: 100 });
    return rows.map((w) => ({
      id: w.id,
      seller_id: w.sellerId,
      amount: w.amount.toString(),
      status: w.status,
      requested_at: w.requestedAt.toISOString(),
    }));
  }

  async approve(actor: AuthUser, id: number, reason: string | undefined) {
    return this.decide(actor, id, 'PAID', reason);
  }

  async reject(actor: AuthUser, id: number, reason: string) {
    return this.decide(actor, id, 'REJECTED', reason);
  }

  private async decide(actor: AuthUser, id: number, to: 'PAID' | 'REJECTED', reason: string | undefined) {
    return this.prisma.$transaction(async (tx) => {
      await this.assertSeparationOfDuties(tx, actor, id);
      const rows = await tx.$queryRawUnsafe<{ seller_id: number; amount: bigint }[]>(
        `UPDATE withdrawals SET status = $1::withdrawal_status, processed_at = now()
         WHERE id = $2 AND status = 'PENDING'
         RETURNING seller_id, amount`,
        to,
        id,
      );
      if (rows.length === 0) throw new AppError('INVALID_STATE', { withdrawal_id: id });
      const { seller_id: sellerId, amount } = rows[0];

      if (to === 'PAID') await ledgerWithdrawComplete(tx, sellerId, id, amount);
      else await ledgerWithdrawCancel(tx, sellerId, id, amount);

      await writeAdminLog(tx, {
        actorId: actor.userId,
        actorRole: 'risk_officer',
        action: to === 'PAID' ? 'approve_withdrawal' : 'reject_withdrawal',
        targetType: 'withdrawal',
        targetId: id,
        reason: reason ?? null,
        before: { status: 'PENDING' },
        after: { status: to, amount },
      });
      const seller = await tx.seller.findUniqueOrThrow({ where: { id: sellerId }, select: { userId: true } });
      await notify(
        tx,
        seller.userId,
        'withdrawal.result',
        to === 'PAID' ? 'Yêu cầu rút tiền đã được duyệt' : 'Yêu cầu rút tiền bị từ chối',
        `Yêu cầu #${id}, số tiền ${amount.toString()} đồng`,
        { type: 'withdrawal', id },
      );
      return { id, status: to, amount: amount.toString() };
    });
  }

  /**
   * Phân tách nhiệm vụ theo đối tượng (đặc tả 2.4.e, thiết kế 3.2): không duyệt rút tiền của gian hàng
   * mình sở hữu, và không duyệt rút tiền của gian hàng mà chính mình đã duyệt cho vào sàn.
   */
  private async assertSeparationOfDuties(tx: Tx, actor: AuthUser, withdrawalId: number): Promise<void> {
    const w = await tx.withdrawal.findUnique({ where: { id: withdrawalId }, select: { sellerId: true } });
    if (!w) throw new AppError('NOT_FOUND', { withdrawal_id: withdrawalId });
    const seller = await tx.seller.findUniqueOrThrow({ where: { id: w.sellerId }, select: { userId: true } });
    if (seller.userId === actor.userId) throw new AppError('SELF_APPROVAL_FORBIDDEN');
    const approvedShop = await tx.adminLog.count({
      where: { actorId: actor.userId, action: 'approve_seller', targetType: 'seller', targetId: String(w.sellerId) },
    });
    if (approvedShop > 0) throw new AppError('SELF_APPROVAL_FORBIDDEN', { reason: 'Đã duyệt gian hàng này' });
  }
}
