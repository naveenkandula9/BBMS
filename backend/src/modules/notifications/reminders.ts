import type { PrismaClient } from "../../generated/prisma/client.js";
import { availableWhere } from "../operations/shared.js";
import { notify, notifyStaff } from "./service.js";

export async function sendReminders(database: PrismaClient) {
  const now = new Date();
  const tomorrow = new Date(now.getTime() + 86_400_000);
  const [appointments, registrations, units] = await Promise.all([
    database.appointment.findMany({
      where: {
        status: "BOOKED",
        slot: {
          cancelledAt: null,
          startsAt: { gt: now, lte: tomorrow },
          organization: { status: "VERIFIED" },
        },
      },
      select: { id: true, donor: { select: { userId: true } } },
      take: 200,
    }),
    database.campRegistration.findMany({
      where: {
        cancelledAt: null,
        attendedAt: null,
        camp: {
          cancelledAt: null,
          startsAt: { gt: now, lte: tomorrow },
          organization: { status: "VERIFIED" },
        },
      },
      select: { campId: true, donor: { select: { userId: true } } },
      take: 200,
    }),
    database.bloodUnit.findMany({
      where: {
        status: { in: ["AVAILABLE", "RESERVED"] },
        expiresAt: { gt: now, lte: tomorrow },
        organization: { status: "VERIFIED" },
      },
      select: { id: true, organizationId: true },
      take: 200,
    }),
  ]);
  for (const entry of appointments)
    await notify(
      database,
      entry.donor.userId,
      `appointment:${entry.id}:reminder`,
      "Upcoming donation appointment",
      "Open your donor portal for appointment details.",
    );
  for (const entry of registrations)
    await notify(
      database,
      entry.donor.userId,
      `camp:${entry.campId}:reminder`,
      "Upcoming donation camp",
      "Open donation camps for the time and venue.",
    );
  for (const unit of units)
    await notifyStaff(
      database,
      unit.organizationId,
      "BLOOD_BANK_ADMIN",
      `unit:${unit.id}:expiry-reminder`,
      "Upcoming blood unit expiry",
      "Review upcoming expiries in your organization inventory.",
    );
  const threshold = await database.systemSetting.findUnique({
    where: { key: "lowStockThreshold" },
  });
  if (typeof threshold?.value === "number" && threshold.value > 0) {
    const banks = await database.organization.findMany({
      where: { kind: "BLOOD_BANK", status: "VERIFIED" },
      select: { id: true },
      take: 200,
    });
    const byBank = await database.bloodUnit.groupBy({
      by: ["organizationId"],
      where: {
        ...availableWhere(now),
        organizationId: { in: banks.map(({ id }) => id) },
      },
      _count: { _all: true },
    });
    const quantities = new Map(
      byBank.map(({ organizationId, _count }) => [organizationId, _count._all]),
    );
    for (const { id } of banks) {
      if ((quantities.get(id) ?? 0) < threshold.value)
        await notifyStaff(
          database,
          id,
          "BLOOD_BANK_ADMIN",
          `low-stock:${id}:${now.toISOString().slice(0, 10)}`,
          "Low released stock",
          "Open your organization inventory to review current availability.",
        );
    }
  }
}
