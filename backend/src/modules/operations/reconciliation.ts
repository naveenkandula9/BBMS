import type { PrismaClient } from "../../generated/prisma/client.js";
import { recordAudit } from "../audit/record.js";
import { changeUnit, conflict, notFound, type Actor } from "./shared.js";

export function createReconciliationService(database: PrismaClient) {
  return {
    list(actor: Actor) {
      return database.inventoryCheck.findMany({
        where: { organizationId: actor.organizationId },
        include: {
          unit: { select: { code: true, status: true, storageLocation: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      });
    },
    async check(
      actor: Actor,
      code: string,
      observedPresent: boolean,
      reason: string,
    ) {
      return database.$transaction(async (tx) => {
        const locked = await tx.bloodUnit.updateMany({
          where: {
            organizationId: actor.organizationId,
            code,
            reconciliationChecks: { none: { status: "ADJUSTMENT_REQUESTED" } },
          },
          data: { version: { increment: 1 } },
        });
        if (!locked.count)
          throw conflict(
            "The unit is unavailable or has a pending adjustment.",
          );
        const unit = await tx.bloodUnit.findFirst({
          where: { organizationId: actor.organizationId, code },
        });
        if (!unit) throw notFound("The blood unit was not found.");
        if (
          ![
            "AVAILABLE",
            "QUARANTINED",
            "UNDER_TESTING",
            "RETURNED",
            "EXPIRED",
            "RECALLED",
          ].includes(unit.status)
        )
          throw conflict(
            "This unit cannot be reconciled in its current state.",
          );
        if (!observedPresent && unit.status !== "AVAILABLE")
          throw conflict(
            "This unit is already unavailable and requires manual investigation.",
          );
        const entry = await tx.inventoryCheck.create({
          data: {
            unitId: unit.id,
            organizationId: actor.organizationId,
            recordedVersion: unit.version,
            recordedStatus: unit.status,
            observedPresent,
            reason,
            status: observedPresent ? "VERIFIED" : "ADJUSTMENT_REQUESTED",
            requestedBy: actor.userId,
          },
        });
        await recordAudit(tx, {
          actorId: actor.userId,
          organizationId: actor.organizationId,
          action: observedPresent
            ? "INVENTORY_VERIFIED"
            : "INVENTORY_ADJUSTMENT_REQUESTED",
          entityType: "InventoryCheck",
          entityId: entry.id,
          requestId: actor.requestId,
        });
        return entry;
      });
    },
    async review(actor: Actor, id: string, approve: boolean, reason: string) {
      return database.$transaction(async (tx) => {
        const changed = await tx.inventoryCheck.updateMany({
          where: {
            id,
            organizationId: actor.organizationId,
            status: "ADJUSTMENT_REQUESTED",
            requestedBy: { not: actor.userId },
          },
          data: {
            status: approve ? "APPROVED" : "REJECTED",
            reviewedBy: actor.userId,
            reviewedAt: new Date(),
            reviewReason: reason,
          },
        });
        if (!changed.count)
          throw conflict(
            "This adjustment is no longer pending or requires a different reviewer.",
          );
        const entry = await tx.inventoryCheck.findUniqueOrThrow({
          where: { id },
          include: { unit: true },
        });
        if (approve) {
          if (
            entry.unit.organizationId !== actor.organizationId ||
            entry.unit.version !== entry.recordedVersion ||
            entry.unit.status !== "AVAILABLE"
          )
            throw conflict(
              "The unit changed since verification. Record a new physical check.",
            );
          await changeUnit(tx, entry.unit, "QUARANTINED", reason, actor, {
            releasedAt: null,
          });
        }
        await recordAudit(tx, {
          actorId: actor.userId,
          organizationId: actor.organizationId,
          action: approve
            ? "INVENTORY_ADJUSTMENT_APPROVED"
            : "INVENTORY_ADJUSTMENT_REJECTED",
          entityType: "InventoryCheck",
          entityId: id,
          requestId: actor.requestId,
        });
        return { status: approve ? "APPROVED" : "REJECTED" };
      });
    },
  };
}
