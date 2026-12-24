import { randomUUID } from "node:crypto";
import type {
  BloodUnit,
  Prisma,
  UnitStatus,
} from "../../generated/prisma/client.js";
import { ApiError } from "../../middleware/errors.js";
import { recordAudit } from "../audit/record.js";

export type Actor = {
  userId: string;
  organizationId: string;
  requestId: string;
};
export type MovementActor = Omit<Actor, "userId"> & { userId: string | null };

export function publicCode(prefix: string) {
  return `${prefix}-${randomUUID().replaceAll("-", "").slice(0, 24).toUpperCase()}`;
}

export function conflict(
  message = "The record changed. Refresh and try again.",
) {
  return new ApiError(409, "STATE_CONFLICT", message);
}

export function notFound(message = "The record was not found.") {
  return new ApiError(404, "NOT_FOUND", message);
}

export function availableWhere(now: Date): Prisma.BloodUnitWhereInput {
  return {
    status: "AVAILABLE",
    releasedAt: { not: null },
    expiresAt: { gt: now },
    bloodGroup: { not: null },
    reconciliationChecks: { none: { status: "ADJUSTMENT_REQUESTED" } },
  };
}

export async function recordUnitMovement(
  tx: Prisma.TransactionClient,
  unit: Pick<BloodUnit, "id" | "organizationId">,
  fromStatus: UnitStatus | null,
  toStatus: UnitStatus,
  reason: string,
  actor: MovementActor,
) {
  await tx.inventoryMovement.create({
    data: {
      unitId: unit.id,
      organizationId: unit.organizationId,
      actorId: actor.userId,
      fromStatus,
      toStatus,
      reason,
    },
  });
  await recordAudit(tx, {
    actorId: actor.userId,
    organizationId: unit.organizationId,
    action: `UNIT_${toStatus}`,
    entityType: "BloodUnit",
    entityId: unit.id,
    requestId: actor.requestId,
    metadata: { fromStatus, toStatus },
  });
}

export async function changeUnit(
  tx: Prisma.TransactionClient,
  unit: BloodUnit,
  status: UnitStatus,
  reason: string,
  actor: MovementActor,
  data: Prisma.BloodUnitUncheckedUpdateManyInput = {},
  where: Prisma.BloodUnitWhereInput = {},
) {
  const changed = await tx.bloodUnit.updateMany({
    where: {
      AND: [
        {
          id: unit.id,
          organizationId: unit.organizationId,
          version: unit.version,
          status: unit.status,
        },
        where,
      ],
    },
    data: { ...data, status, version: { increment: 1 } },
  });
  if (!changed.count) throw conflict();
  await recordUnitMovement(tx, unit, unit.status, status, reason, actor);
}
