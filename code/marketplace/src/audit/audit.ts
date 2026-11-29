import { Prisma } from '@prisma/client';
import type { Tx } from '../common/prisma.service';
import { toWire } from '../common/serialize.interceptor';

// Nhật ký thao tác quản trị chỉ ghi thêm (đặc tả 2.4.e, 7.9). Luôn ghi trong cùng giao dịch với thao tác.
export interface AuditEntry {
  actorId: number;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string | number;
  reason?: string | null;
  before?: unknown;
  after?: unknown;
  ip?: string | null;
}

export async function writeAdminLog(tx: Tx, e: AuditEntry): Promise<void> {
  await tx.adminLog.create({
    data: {
      actorId: e.actorId,
      actorRole: e.actorRole,
      action: e.action,
      targetType: e.targetType,
      targetId: String(e.targetId),
      reason: e.reason ?? null,
      beforeValue: e.before === undefined ? Prisma.JsonNull : (toWire(e.before) as Prisma.InputJsonValue),
      afterValue: e.after === undefined ? Prisma.JsonNull : (toWire(e.after) as Prisma.InputJsonValue),
      ipAddress: e.ip ?? null,
    },
  });
}
