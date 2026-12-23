import "server-only";
import { prisma } from "./prisma";

export async function revokeSessionId(
  id: string,
  expiresAt: Date,
): Promise<void> {
  await prisma.revokedSession.upsert({
    where: { id },
    create: { id, expiresAt },
    update: {},
  });
}

export async function isSessionIdRevoked(id: string): Promise<boolean> {
  const row = await prisma.revokedSession.findUnique({
    where: { id },
    select: { id: true },
  });
  return row !== null;
}

// Une session expirée est refusée sur sa seule échéance : sa révocation n'a
// plus besoin d'être conservée.
export async function purgeRevokedSessions(now = new Date()): Promise<number> {
  const result = await prisma.revokedSession.deleteMany({
    where: { expiresAt: { lt: now } },
  });
  return result.count;
}
