import { randomUUID } from "node:crypto";
import type { z } from "zod";
import type {
  BloodUnit,
  Prisma,
  PrismaClient,
  UnitStatus,
} from "../../generated/prisma/client.js";
import { ApiError } from "../../middleware/errors.js";
import { recordAudit } from "../audit/record.js";
import type {
  componentSchema,
  labSchema,
  releaseSchema,
  searchSchema,
} from "./schemas.js";
import {
  availableWhere,
  changeUnit,
  conflict,
  notFound,
  publicCode,
  recordUnitMovement,
  type Actor,
} from "./shared.js";

const quarantine: UnitStatus[] = ["QUARANTINED", "UNDER_TESTING"];
const discardable: UnitStatus[] = [
  "QUARANTINED",
  "UNDER_TESTING",
  "EXPIRED",
  "RECALLED",
  "RETURNED",
];

async function getUnit(
  tx: Prisma.TransactionClient,
  actor: Actor,
  code: string,
) {
  const unit = await tx.bloodUnit.findFirst({
    where: { code, organizationId: actor.organizationId },
  });
  if (!unit) throw notFound("The blood unit was not found.");
  return unit;
}

function assertStatus(unit: BloodUnit, allowed: UnitStatus[]) {
  if (!allowed.includes(unit.status))
    throw conflict(
      `This action is unavailable for a unit in ${unit.status.toLowerCase().replaceAll("_", " ")} status.`,
    );
}

export function createInventoryService(database: PrismaClient) {
  return {
    async list(actor: Actor, query: { code?: string; status?: UnitStatus }) {
      const now = new Date();
      const filter =
        query.status === "AVAILABLE"
          ? availableWhere(now)
          : query.status === "EXPIRED"
            ? {
                OR: [
                  { status: "EXPIRED" as const },
                  { status: "AVAILABLE" as const, expiresAt: { lte: now } },
                ],
              }
            : { status: query.status };
      const units = await database.bloodUnit.findMany({
        where: {
          organizationId: actor.organizationId,
          code: query.code ? { contains: query.code } : undefined,
          ...filter,
        },
        select: {
          id: true,
          code: true,
          status: true,
          component: true,
          bloodGroup: true,
          storageLocation: true,
          expiresAt: true,
          releasedAt: true,
          updatedAt: true,
          reconciliationChecks: {
            where: { status: "ADJUSTMENT_REQUESTED" },
            select: { id: true },
            take: 1,
          },
        },
        orderBy: { updatedAt: "desc" },
        take: 100,
      });
      return units.map((unit) => ({
        ...unit,
        adjustmentPending: unit.reconciliationChecks.length > 0,
        status:
          unit.status === "AVAILABLE" && unit.expiresAt && unit.expiresAt <= now
            ? "EXPIRED"
            : unit.status,
      }));
    },
    async detail(actor: Actor, code: string, labGranted: boolean) {
      const unit = await database.bloodUnit.findFirst({
        where: { code, organizationId: actor.organizationId },
        select: {
          code: true,
          status: true,
          component: true,
          bloodGroup: true,
          storageLocation: true,
          expiresAt: true,
          releasedAt: true,
          reconciliationChecks: {
            where: { status: "ADJUSTMENT_REQUESTED" },
            select: { id: true },
            take: 1,
          },
          parent: { select: { code: true } },
          components: {
            where: { organizationId: actor.organizationId },
            select: { code: true, component: true, status: true },
          },
          donation: {
            select: { collectionCode: true, collectedAt: true, location: true },
          },
          movements: {
            where: { organizationId: actor.organizationId },
            select: { fromStatus: true, toStatus: true, createdAt: true },
            orderBy: { createdAt: "desc" },
            take: 100,
          },
          labResults: labGranted
            ? {
                where: { organizationId: actor.organizationId },
                select: {
                  bloodGroup: true,
                  outcome: true,
                  reference: true,
                  notes: true,
                  createdAt: true,
                },
                orderBy: [{ createdAt: "desc" }, { id: "desc" }],
                take: 100,
              }
            : false,
        },
      });
      if (!unit) throw notFound("The blood unit was not found.");
      return {
        ...unit,
        adjustmentPending: unit.reconciliationChecks.length > 0,
        status:
          unit.status === "AVAILABLE" &&
          unit.expiresAt &&
          unit.expiresAt <= new Date()
            ? "EXPIRED"
            : unit.status,
      };
    },
    async lab(actor: Actor, code: string, input: z.infer<typeof labSchema>) {
      return database.$transaction(async (tx) => {
        const unit = await getUnit(tx, actor, code);
        assertStatus(unit, [...quarantine, "RETURNED"]);
        if (
          await tx.bloodUnit.findFirst({
            where: { parentUnitId: unit.id },
            select: { id: true },
          })
        )
          throw conflict("Record results against the derived components.");
        await changeUnit(
          tx,
          unit,
          "UNDER_TESTING",
          "Laboratory result recorded",
          actor,
          { bloodGroup: input.bloodGroup },
        );
        const result = await tx.labResult.create({
          data: {
            ...input,
            organizationId: actor.organizationId,
            unitId: unit.id,
            actorId: actor.userId,
          },
        });
        const collection = await tx.donation.findUniqueOrThrow({
          where: { id: unit.donationId },
          select: { donorId: true },
        });
        await tx.donorProfile.update({
          where: { id: collection.donorId },
          data: { bloodGroup: input.bloodGroup },
        });
        await recordAudit(tx, {
          actorId: actor.userId,
          organizationId: actor.organizationId,
          action: "LAB_RESULT_RECORDED",
          entityType: "BloodUnit",
          entityId: unit.id,
          requestId: actor.requestId,
        });
        return result;
      });
    },
    async prepare(
      actor: Actor,
      code: string,
      input: z.infer<typeof componentSchema>,
    ) {
      return database.$transaction(async (tx) => {
        const unit = await getUnit(tx, actor, code);
        assertStatus(unit, quarantine);
        if (unit.component !== "WHOLE_BLOOD" || unit.parentUnitId)
          throw conflict(
            "Only the original whole blood unit can be used for component preparation.",
          );
        await changeUnit(
          tx,
          unit,
          "DISCARDED",
          "Original unit consumed in component preparation",
          actor,
        );
        const components = [];
        for (const output of input.outputs) {
          const child = await tx.bloodUnit.create({
            data: {
              ...output,
              code: publicCode("BB"),
              donationId: unit.donationId,
              parentUnitId: unit.id,
              organizationId: unit.organizationId,
            },
          });
          await recordUnitMovement(
            tx,
            child,
            null,
            "QUARANTINED",
            "Component prepared",
            actor,
          );
          components.push(child);
        }
        await recordAudit(tx, {
          actorId: actor.userId,
          organizationId: actor.organizationId,
          action: "COMPONENTS_PREPARED",
          entityType: "BloodUnit",
          entityId: unit.id,
          requestId: actor.requestId,
          metadata: { reference: input.reference, count: components.length },
        });
        return components;
      });
    },
    async release(
      actor: Actor,
      code: string,
      input: z.infer<typeof releaseSchema>,
    ) {
      return database.$transaction(async (tx) => {
        const unit = await getUnit(tx, actor, code);
        assertStatus(unit, ["UNDER_TESTING"]);
        const result = await tx.labResult.findFirst({
          where: { unitId: unit.id, organizationId: actor.organizationId },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        });
        if (!result || result.outcome !== "CLEARED" || !unit.bloodGroup)
          throw conflict(
            "A recorded clearance and blood group are required before release.",
          );
        if (input.expiresAt <= new Date())
          throw conflict("Enter a future expiry time.");
        await changeUnit(tx, unit, "AVAILABLE", "Authorized release", actor, {
          releasedAt: new Date(),
          expiresAt: input.expiresAt,
        });
        await tx.clinicalAuthorization.create({
          data: {
            action: "RELEASE",
            reference: input.reference,
            actorId: actor.userId,
            unitId: unit.id,
            labResultId: result.id,
          },
        });
      });
    },
    async discard(actor: Actor, code: string, reason: string) {
      await database.$transaction(async (tx) => {
        const unit = await getUnit(tx, actor, code);
        assertStatus(unit, discardable);
        await changeUnit(tx, unit, "DISCARDED", reason, actor);
      });
    },
    async relocate(
      actor: Actor,
      code: string,
      storageLocation: string,
      reason: string,
    ) {
      await database.$transaction(async (tx) => {
        const unit = await getUnit(tx, actor, code);
        assertStatus(unit, [
          "QUARANTINED",
          "UNDER_TESTING",
          "AVAILABLE",
          "RESERVED",
          "RETURNED",
          "EXPIRED",
          "RECALLED",
        ]);
        if (unit.storageLocation === storageLocation)
          throw conflict("Choose a different storage location.");
        await changeUnit(tx, unit, unit.status, reason, actor, {
          storageLocation,
        });
        await recordAudit(tx, {
          actorId: actor.userId,
          organizationId: actor.organizationId,
          action: "UNIT_STORAGE_ADJUSTED",
          entityType: "BloodUnit",
          entityId: unit.id,
          requestId: actor.requestId,
          metadata: {
            previous: unit.storageLocation,
            current: storageLocation,
          },
        });
      });
    },
    async bankSearch(query: z.infer<typeof searchSchema>) {
      const banks = await database.organization.findMany({
        where: {
          kind: "BLOOD_BANK",
          status: "VERIFIED",
          city: query.city ? { contains: query.city } : undefined,
        },
        select: {
          id: true,
          name: true,
          city: true,
          address: true,
          phone: true,
          openingHours: true,
          latitude: true,
          longitude: true,
        },
        orderBy: [{ city: "asc" }, { name: "asc" }],
        take: 100,
      });
      const counts = await database.bloodUnit.groupBy({
        by: ["organizationId"],
        where: {
          ...availableWhere(new Date()),
          organizationId: { in: banks.map(({ id }) => id) },
          ...(query.bloodGroup ? { bloodGroup: query.bloodGroup } : {}),
          component: query.component,
        },
        _count: { _all: true },
        _max: { updatedAt: true },
      });
      const byBank = new Map(
        counts.map((entry) => [entry.organizationId, entry]),
      );
      return banks.map((bank) => ({
        ...bank,
        available: byBank.get(bank.id)?._count._all ?? 0,
        lastUpdatedAt: byBank.get(bank.id)?._max.updatedAt ?? null,
      }));
    },
    async expireInventory() {
      const now = new Date();
      const units = await database.bloodUnit.findMany({
        where: { status: "AVAILABLE", expiresAt: { lte: now } },
        take: 100,
      });
      for (const unit of units) {
        await database
          .$transaction(async (tx) => {
            const current = await tx.bloodUnit.findFirst({
              where: {
                id: unit.id,
                status: "AVAILABLE",
                expiresAt: { lte: now },
              },
            });
            if (current)
              await changeUnit(
                tx,
                current,
                "EXPIRED",
                "Recorded expiration reached",
                {
                  organizationId: current.organizationId,
                  userId: null,
                  requestId: randomUUID(),
                },
              );
          })
          .catch((error: unknown) => {
            if (!(error instanceof ApiError && error.status === 409))
              throw error;
          });
      }
    },
  };
}
