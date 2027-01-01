import type { ActorRole, Prisma } from '@prisma/client';

export function audit(
  tx: Prisma.TransactionClient,
  entry: {
    entityType: 'owner' | 'venue' | 'booking' | 'payment' | 'payment_account' | 'service_bill';
    entityId: number;
    action: string;
    actorRole: ActorRole;
    actorId?: number;
    details?: Prisma.InputJsonValue;
  },
) {
  return tx.auditLog.create({ data: entry });
}
