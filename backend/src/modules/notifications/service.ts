import type { Prisma, Role } from "../../generated/prisma/client.js";

export async function notify(
  tx: Prisma.TransactionClient,
  userId: string,
  eventKey: string,
  title: string,
  message: string,
) {
  const preference = await tx.notificationPreference.findUnique({
    where: { userId },
  });
  await tx.notification.upsert({
    where: { userId_eventKey: { userId, eventKey } },
    update: {},
    create: {
      userId,
      eventKey,
      title,
      message,
      job: preference?.email ? { create: {} } : undefined,
    },
  });
}

export async function notifyStaff(
  tx: Prisma.TransactionClient,
  organizationId: string,
  role: Role,
  eventKey: string,
  title: string,
  message: string,
) {
  const members = await tx.membership.findMany({
    where: {
      organizationId,
      role,
      suspendedAt: null,
      user: { suspendedAt: null },
    },
    select: { userId: true },
    take: 100,
  });
  for (const { userId } of members)
    await notify(tx, userId, eventKey, title, message);
}
