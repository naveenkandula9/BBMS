import type {
  BloodGroup,
  PrismaClient,
} from "../../generated/prisma/client.js";
import { recordAudit } from "../audit/record.js";
import { notify } from "../notifications/service.js";
import { conflict, notFound, type Actor } from "./shared.js";

export function createDonorRegistry(database: PrismaClient) {
  const scopedDonors = (organizationId: string) => ({
    user: { suspendedAt: null, emailVerifiedAt: { not: null } },
    appointments: {
      some: {
        slot: { organizationId },
        status: { in: ["BOOKED" as const, "COMPLETED" as const] },
      },
    },
  });

  return {
    async duplicateCandidates(actor: Actor, page = 1) {
      const donors = await database.donorProfile.findMany({
        where: scopedDonors(actor.organizationId),
        select: {
          id: true,
          city: true,
          user: { select: { name: true, phone: true } },
        },
        orderBy: { id: "asc" },
      });
      const phones = new Map<string, number[]>();
      const names = new Map<string, number[]>();
      const pairs: {
        left: (typeof donors)[number];
        right: (typeof donors)[number];
        match: string;
      }[] = [];
      const offset = (page - 1) * 100;
      let matched = 0;
      let hasMore = false;
      for (let index = 0; index < donors.length; index++) {
        const donor = donors[index];
        if (!donor) continue;
        const phone = donor.user.phone.replace(/\D/g, "");
        const phoneKey = phone.length >= 7 ? phone : "";
        const nameKey = donor.city
          ? JSON.stringify([
              donor.user.name.trim().toLowerCase(),
              donor.city.toLowerCase(),
            ])
          : "";
        const phoneMatches = phoneKey ? (phones.get(phoneKey) ?? []) : [];
        const nameMatches = nameKey ? (names.get(nameKey) ?? []) : [];
        const matches = [...new Set([...phoneMatches, ...nameMatches])].sort(
          (a, b) => a - b,
        );
        const samePhone = new Set(phoneMatches);
        for (const leftIndex of matches) {
          const left = donors[leftIndex];
          if (!left) continue;
          if (matched++ < offset) continue;
          if (pairs.length === 100) {
            hasMore = true;
            break;
          }
          pairs.push({
            left,
            right: donor,
            match: samePhone.has(leftIndex) ? "PHONE" : "NAME_AND_CITY",
          });
        }
        if (hasMore) break;
        if (phoneKey) {
          phoneMatches.push(index);
          phones.set(phoneKey, phoneMatches);
        }
        if (nameKey) {
          nameMatches.push(index);
          names.set(nameKey, nameMatches);
        }
      }
      const reviews = pairs.length
        ? await database.donorDuplicateReview.findMany({
            where: {
              organizationId: actor.organizationId,
              OR: pairs.map(({ left, right }) => ({
                donorLeftId: left.id,
                donorRightId: right.id,
              })),
            },
            orderBy: { sequence: "desc" },
            select: {
              donorLeftId: true,
              donorRightId: true,
              decision: true,
              reason: true,
            },
          })
        : [];
      const latest = new Map<string, { decision: string; reason: string }>();
      for (const review of reviews) {
        const key = `${review.donorLeftId}:${review.donorRightId}`;
        if (!latest.has(key)) latest.set(key, review);
      }
      return {
        page,
        hasMore,
        candidates: pairs.map((pair) => ({
          ...pair,
          review: latest.get(`${pair.left.id}:${pair.right.id}`) ?? null,
        })),
      };
    },
    async reviewDuplicate(
      actor: Actor,
      firstId: string,
      secondId: string,
      decision: "POTENTIAL_DUPLICATE" | "DISTINCT",
      reason: string,
    ) {
      if (firstId === secondId) throw conflict("Choose two different donors.");
      const [donorLeftId, donorRightId] = [firstId, secondId].sort();
      if (!donorLeftId || !donorRightId) throw conflict();
      await database.$transaction(async (tx) => {
        const count = await tx.donorProfile.count({
          where: {
            id: { in: [donorLeftId, donorRightId] },
            ...scopedDonors(actor.organizationId),
          },
        });
        if (count !== 2)
          throw notFound(
            "Both donor records must belong to your organization.",
          );
        const record = await tx.donorDuplicateReview.create({
          data: {
            organizationId: actor.organizationId,
            donorLeftId,
            donorRightId,
            decision,
            reason,
            reviewedBy: actor.userId,
          },
        });
        await recordAudit(tx, {
          actorId: actor.userId,
          organizationId: actor.organizationId,
          action: "DONOR_DUPLICATE_REVIEWED",
          entityType: "DonorDuplicateReview",
          entityId: record.id,
          requestId: actor.requestId,
          metadata: { decision },
        });
      });
    },
    async list(
      actor: Actor,
      filters: {
        bloodGroup?: BloodGroup;
        city?: string;
        available?: boolean;
        eligible?: boolean;
        search?: string;
        page: number;
      },
    ) {
      const records = await database.donorProfile.findMany({
        where: {
          ...scopedDonors(actor.organizationId),
          bloodGroup: filters.bloodGroup,
          city: filters.city ? { contains: filters.city } : undefined,
          available: filters.available,
          user: {
            ...scopedDonors(actor.organizationId).user,
            name: filters.search ? { contains: filters.search } : undefined,
          },
        },
        select: {
          id: true,
          bloodGroup: true,
          city: true,
          available: true,
          contactAllowed: true,
          user: { select: { name: true } },
          rareClassifications: {
            where: { organizationId: actor.organizationId },
            orderBy: { sequence: "desc" },
            take: 1,
          },
          appointments: {
            select: {
              screenings: {
                select: { outcome: true, createdAt: true, id: true },
                orderBy: [{ createdAt: "desc" }, { id: "desc" }],
                take: 1,
              },
            },
          },
        },
        orderBy: [{ user: { name: "asc" } }, { id: "asc" }],
      });
      const registry = records.flatMap(
        ({ rareClassifications, appointments, ...donor }) => {
          const classification = rareClassifications[0];
          if (!classification?.active || !donor.bloodGroup) return [];
          const assessments = appointments
            .flatMap(({ screenings }) => screenings)
            .sort(
              (a, b) =>
                b.createdAt.getTime() - a.createdAt.getTime() ||
                b.id.localeCompare(a.id),
            );
          const eligible = assessments[0]?.outcome === "ELIGIBLE";
          if (filters.eligible !== undefined && eligible !== filters.eligible)
            return [];
          return [
            {
              ...donor,
              classification: classification.classification,
              reference: classification.reference,
              eligible,
            },
          ];
        },
      );
      return {
        total: registry.length,
        page: filters.page,
        entries: registry.slice((filters.page - 1) * 20, filters.page * 20),
      };
    },
    async classify(
      actor: Actor,
      donorId: string,
      data: { classification: string; reference: string; active: boolean },
    ) {
      return database.$transaction(async (tx) => {
        const donor = await tx.donorProfile.findFirst({
          where: {
            id: donorId,
            ...scopedDonors(actor.organizationId),
            bloodGroup: { not: null },
          },
          select: { id: true },
        });
        if (!donor)
          throw notFound(
            "A verified donor with a recorded blood group was not found.",
          );
        const entry = await tx.rareDonorClassification.create({
          data: {
            ...data,
            donorId,
            organizationId: actor.organizationId,
            recordedBy: actor.userId,
          },
        });
        await recordAudit(tx, {
          actorId: actor.userId,
          organizationId: actor.organizationId,
          action: "RARE_DONOR_CLASSIFICATION_RECORDED",
          entityType: "DonorProfile",
          entityId: donorId,
          requestId: actor.requestId,
        });
        return entry;
      });
    },
    async notifyDonor(actor: Actor, donorId: string) {
      await database.$transaction(async (tx) => {
        const locked = await tx.donorProfile.updateMany({
          where: {
            id: donorId,
            ...scopedDonors(actor.organizationId),
            available: true,
            contactAllowed: true,
          },
          data: { updatedAt: new Date() },
        });
        if (!locked.count)
          throw conflict("The donor is unavailable for this notification.");
        const donor = await tx.donorProfile.findFirst({
          where: {
            id: donorId,
            ...scopedDonors(actor.organizationId),
            available: true,
            contactAllowed: true,
          },
          select: {
            userId: true,
            rareClassifications: {
              where: { organizationId: actor.organizationId },
              orderBy: { sequence: "desc" },
              take: 1,
            },
            appointments: {
              select: {
                screenings: {
                  select: { outcome: true, createdAt: true, id: true },
                  orderBy: [{ createdAt: "desc" }, { id: "desc" }],
                  take: 1,
                },
              },
            },
          },
        });
        const latest = donor?.appointments
          .flatMap(({ screenings }) => screenings)
          .sort(
            (a, b) =>
              b.createdAt.getTime() - a.createdAt.getTime() ||
              b.id.localeCompare(a.id),
          )[0];
        if (
          !donor?.rareClassifications[0]?.active ||
          latest?.outcome !== "ELIGIBLE"
        )
          throw conflict("The donor is unavailable for this notification.");
        await notify(
          tx,
          donor.userId,
          `rare-donor:${actor.organizationId}:${donorId}:${new Date().toISOString().slice(0, 10)}`,
          "Blood bank donor enquiry",
          "Your blood bank requests that you contact them about donating.",
        );
        await recordAudit(tx, {
          actorId: actor.userId,
          organizationId: actor.organizationId,
          action: "RARE_DONOR_NOTIFIED",
          entityType: "DonorProfile",
          entityId: donorId,
          requestId: actor.requestId,
        });
      });
    },
  };
}
