import type { Tx } from './prisma.service';

// Ghi bản ghi thông báo trong cùng giao dịch (đặc tả 4.13); phát thời gian thực thuộc phần nhắn tin, chưa làm.
export async function notify(
  tx: Tx,
  userId: number,
  type: string,
  title: string,
  content: string,
  target?: { type: string; id: string | number },
): Promise<void> {
  await tx.notification.create({
    data: { userId, type, title, content, targetType: target?.type ?? null, targetId: target ? String(target.id) : null },
  });
}
