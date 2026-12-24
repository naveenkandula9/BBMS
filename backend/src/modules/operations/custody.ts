import type {
  PrismaClient,
  TransferStatus,
} from "../../generated/prisma/client.js";
import { recordAudit } from "../audit/record.js";
import { notifyStaff } from "../notifications/service.js";
import {
  availableWhere,
  changeUnit,
  conflict,
  notFound,
  publicCode,
  recordUnitMovement,
  type Actor,
} from "./shared.js";

const transferActions = {
  approve: { state: "REQUESTED", next: "RESERVED", side: "source" },
  reject: { state: "REQUESTED", next: "REJECTED", side: "source" },
  dispatch: { state: "RESERVED", next: "IN_TRANSIT", side: "source" },
  receive: { state: "IN_TRANSIT", next: "RECEIVED", side: "target" },
  return: { state: "IN_TRANSIT", next: "RETURNED", side: "source" },
} as const;

export function createCustodyService(database: PrismaClient) {
  return {
    transfers(actor: Actor) {
      return database.bloodTransfer.findMany({
        where: {
          OR: [
            { sourceId: actor.organizationId },
            { targetId: actor.organizationId },
          ],
        },
        include: {
          source: { select: { id: true, name: true } },
          target: { select: { id: true, name: true } },
          unit: { select: { code: true, component: true, bloodGroup: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      });
    },
    async requestTransfer(actor: Actor, code: string, targetId: string) {
      if (targetId === actor.organizationId)
        throw conflict("Select a different receiving blood bank.");
      return database.$transaction(async (tx) => {
        const [unit, target] = await Promise.all([
          tx.bloodUnit.findFirst({
            where: {
              code,
              organizationId: actor.organizationId,
              ...availableWhere(new Date()),
            },
          }),
          tx.organization.findFirst({
            where: { id: targetId, kind: "BLOOD_BANK", status: "VERIFIED" },
          }),
        ]);
        if (!unit || !target)
          throw notFound(
            "An available unit and verified destination are required.",
          );
        const transfer = await tx.bloodTransfer.create({
          data: {
            reference: publicCode("TR"),
            unitId: unit.id,
            sourceId: actor.organizationId,
            targetId,
          },
        });
        await recordAudit(tx, {
          actorId: actor.userId,
          organizationId: actor.organizationId,
          action: "TRANSFER_REQUESTED",
          entityType: "BloodTransfer",
          entityId: transfer.id,
          requestId: actor.requestId,
        });
        return transfer;
      });
    },
    async advanceTransfer(
      actor: Actor,
      id: string,
      action: keyof typeof transferActions,
      storageLocation?: string,
    ) {
      const { state, next, side } = transferActions[action];
      return database.$transaction(async (tx) => {
        const verified = {
          status: "VERIFIED" as const,
          kind: "BLOOD_BANK" as const,
        };
        const actorFilter =
          side === "source"
            ? { sourceId: actor.organizationId }
            : { targetId: actor.organizationId };
        const changed = await tx.bloodTransfer.updateMany({
          where: {
            id,
            ...actorFilter,
            status: state,
            source: verified,
            target: verified,
          },
          data: { status: next, version: { increment: 1 } },
        });
        if (!changed.count)
          throw conflict("This transfer action is unavailable.");
        const transfer = await tx.bloodTransfer.findUniqueOrThrow({
          where: { id },
          include: { unit: true },
        });
        const { unit } = transfer;
        if (action !== "reject" && unit.organizationId !== transfer.sourceId)
          throw conflict(
            "The sending bank no longer has custody of this unit.",
          );
        if (action === "approve") {
          await changeUnit(
            tx,
            unit,
            "RESERVED",
            "Reserved for transfer",
            actor,
            {},
            availableWhere(new Date()),
          );
        } else if (action === "dispatch") {
          if (
            unit.status !== "RESERVED" ||
            unit.releasedAt === null ||
            !unit.expiresAt ||
            unit.expiresAt <= new Date()
          )
            throw conflict("This unit is unavailable for transfer dispatch.");
          await changeUnit(
            tx,
            unit,
            "IN_TRANSIT",
            "Dispatched to receiving blood bank",
            actor,
          );
        } else if (action === "receive" || action === "return") {
          if (unit.status !== "IN_TRANSIT" || !storageLocation)
            throw conflict(
              "Confirm an in-transit unit and its storage location.",
            );
          const resultingStatus =
            action === "receive" ? "QUARANTINED" : "RETURNED";
          const organizationId =
            action === "receive" ? transfer.targetId : transfer.sourceId;
          await changeUnit(
            tx,
            unit,
            resultingStatus,
            "Transfer arrived and requires qualified review",
            actor,
            { organizationId, storageLocation, releasedAt: null },
          );
          if (organizationId !== unit.organizationId)
            await recordUnitMovement(
              tx,
              { id: unit.id, organizationId },
              "IN_TRANSIT",
              resultingStatus,
              "Receiving blood bank confirmed custody",
              actor,
            );
        }
        await recordAudit(tx, {
          actorId: actor.userId,
          organizationId: actor.organizationId,
          action: `TRANSFER_${next}`,
          entityType: "BloodTransfer",
          entityId: id,
          requestId: actor.requestId,
        });
        await notifyStaff(
          tx,
          side === "source" ? transfer.targetId : transfer.sourceId,
          "BLOOD_BANK_ADMIN",
          `transfer:${id}:${next}`,
          "Blood bank transfer updated",
          "Open your organization workspace for transfer and custody details.",
        );
        return { status: next satisfies TransferStatus };
      });
    },
    async recall(actor: Actor, code: string, reason: string) {
      await database.$transaction(async (tx) => {
        const unit = await tx.bloodUnit.findFirst({
          where: { code, organizationId: actor.organizationId },
        });
        if (!unit) throw notFound("The unit was not found.");
        if (["DISCARDED", "RECALLED", "IN_TRANSIT"].includes(unit.status))
          throw conflict("Reconcile this unit before recording a recall.");
        await changeUnit(tx, unit, "RECALLED", reason, actor);
        await tx.bloodRecall.create({
          data: {
            unitId: unit.id,
            organizationId: actor.organizationId,
            actorId: actor.userId,
            reason,
          },
        });
        await tx.bloodReservation.updateMany({
          where: { unitId: unit.id, status: "ACTIVE" },
          data: { expiresAt: new Date() },
        });
        const recipients = await tx.bloodReservation.findMany({
          where: {
            unitId: unit.id,
            status: { in: ["ACTIVE", "DISPATCHED", "RECEIVED"] },
          },
          select: { request: { select: { hospitalId: true } } },
        });
        for (const { request } of recipients)
          await notifyStaff(
            tx,
            request.hospitalId,
            "HOSPITAL_STAFF",
            `unit:${unit.id}:recall`,
            "Blood unit recall",
            "Contact the issuing blood bank and review the requisition in your workspace.",
          );
      });
    },
    returns(actor: Actor) {
      return database.bloodReturn.findMany({
        where: {
          reservation: {
            request: {
              OR: [
                { bankId: actor.organizationId },
                { hospitalId: actor.organizationId },
              ],
            },
          },
        },
        include: {
          reservation: {
            select: {
              unit: { select: { code: true } },
              request: {
                select: { reference: true, bankId: true, hospitalId: true },
              },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      });
    },
    async requestReturn(
      actor: Actor,
      requestId: string,
      code: string,
      reason: string,
    ) {
      return database.$transaction(async (tx) => {
        const reservation = await tx.bloodReservation.findFirst({
          where: {
            requestId,
            status: "RECEIVED",
            request: { hospitalId: actor.organizationId },
            unit: { code, status: { in: ["ISSUED", "RECALLED"] } },
          },
          include: { request: true, return: true },
        });
        if (!reservation)
          throw notFound("A received unit was not found in your requisition.");
        if (reservation.return)
          throw conflict("A return already exists for this unit.");
        const created = await tx.bloodReturn.create({
          data: { reservationId: reservation.id, reason },
        });
        await recordAudit(tx, {
          actorId: actor.userId,
          organizationId: actor.organizationId,
          action: "RETURN_REQUESTED",
          entityType: "BloodReturn",
          entityId: created.id,
          requestId: actor.requestId,
        });
        await notifyStaff(
          tx,
          reservation.request.bankId,
          "BLOOD_BANK_ADMIN",
          `return:${created.id}:requested`,
          "Blood unit return requested",
          "Open your organization workspace to review the return.",
        );
        return created;
      });
    },
    async handleReturn(
      actor: Actor,
      id: string,
      action: "APPROVED" | "REJECTED" | "RECEIVED",
    ) {
      return database.$transaction(async (tx) => {
        const changed = await tx.bloodReturn.updateMany({
          where: {
            id,
            status: action === "RECEIVED" ? "APPROVED" : "REQUESTED",
            reservation: { request: { bankId: actor.organizationId } },
          },
          data: { status: action },
        });
        if (!changed.count)
          throw conflict("This return action is unavailable.");
        const entry = await tx.bloodReturn.findUniqueOrThrow({
          where: { id },
          include: { reservation: { include: { unit: true } } },
        });
        if (action === "RECEIVED") {
          const unit = entry.reservation.unit;
          if (
            unit.organizationId !== actor.organizationId ||
            !["ISSUED", "RECALLED"].includes(unit.status)
          )
            throw conflict("The unit requires reconciliation.");
          if (unit.status === "ISSUED")
            await changeUnit(
              tx,
              unit,
              "RETURNED",
              "Hospital return received for review",
              actor,
              { releasedAt: null },
            );
        }
        await recordAudit(tx, {
          actorId: actor.userId,
          organizationId: actor.organizationId,
          action: `RETURN_${action}`,
          entityType: "BloodReturn",
          entityId: id,
          requestId: actor.requestId,
        });
        return { status: action };
      });
    },
  };
}
