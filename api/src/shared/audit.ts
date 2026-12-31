import type { ActorRole, Prisma } from '@prisma/client';

export function audit(
  tx: Prisma.TransactionClient,
  entry: {
    entityType: 'venue' | 'booking';
    entityId: number;
    action: string;
    actorRole: ActorRole;
    actorId?: number;
    details?: Prisma.InputJsonValue;
  },
) {
  return tx.auditLog.create({ data: entry });
}
