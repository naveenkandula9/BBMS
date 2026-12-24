import { randomUUID } from "node:crypto";
import type { z } from "zod";
import type {
  BloodRequest,
  Prisma,
  PrismaClient,
  RequestStatus,
} from "../../generated/prisma/client.js";
import { recordAudit } from "../audit/record.js";
import { notifyStaff } from "../notifications/service.js";
import type { decisionSchema, requestSchema } from "./schemas.js";
import {
  availableWhere,
  changeUnit,
  conflict,
  notFound,
  publicCode,
  type Actor,
  type MovementActor,
} from "./shared.js";

const reservable: RequestStatus[] = [
  "APPROVED",
  "PARTIALLY_RESERVED",
  "RESERVED",
  "PARTIALLY_FULFILLED",
];

async function lockRequest(
  tx: Prisma.TransactionClient,
  id: string,
  organizationId: string,
  side: "bank" | "hospital",
) {
  const match =
    side === "bank"
      ? { bankId: organizationId }
      : { hospitalId: organizationId };
  const changed = await tx.bloodRequest.updateMany({
    where: { id, ...match },
    data: { version: { increment: 1 } },
  });
  if (!changed.count) throw notFound("The requisition was not found.");
  return tx.bloodRequest.findUniqueOrThrow({ where: { id } });
}

async function statusFromReservations(
  tx: Prisma.TransactionClient,
  request: BloodRequest,
): Promise<RequestStatus> {
  const reservations = await tx.bloodReservation.groupBy({
    by: ["status"],
    where: { requestId: request.id },
    _count: { _all: true },
  });
  const count = new Map(
    reservations.map((row) => [row.status, row._count._all]),
  );
  const active = count.get("ACTIVE") ?? 0;
  const dispatched = count.get("DISPATCHED") ?? 0;
  const received = count.get("RECEIVED") ?? 0;
  if (received === request.quantity) return "FULFILLED";
  if (dispatched + received === request.quantity) return "DISPATCHED";
  if (dispatched + received > 0) return "PARTIALLY_FULFILLED";
  if (active === request.quantity) return "RESERVED";
  if (active > 0) return "PARTIALLY_RESERVED";
  return "APPROVED";
}

async function auditRequest(
  tx: Prisma.TransactionClient,
  requestId: string,
  actor: MovementActor,
  action: string,
  status: RequestStatus,
) {
  await recordAudit(tx, {
    actorId: actor.userId,
    organizationId: actor.organizationId,
    action,
    entityType: "BloodRequest",
    entityId: requestId,
    requestId: actor.requestId,
    metadata: { status },
  });
}

async function releaseReservations(
  tx: Prisma.TransactionClient,
  request: BloodRequest,
  actor: MovementActor,
  now: Date,
  expiredOnly: boolean,
) {
  const reservations = await tx.bloodReservation.findMany({
    where: {
      requestId: request.id,
      status: "ACTIVE",
      ...(expiredOnly
        ? {
            OR: [
              { expiresAt: { lte: now } },
              { unit: { expiresAt: { lte: now } } },
            ],
          }
        : {}),
    },
    include: { unit: true },
    orderBy: { unitId: "asc" },
  });
  for (const reservation of reservations) {
    const unit = reservation.unit;
    if (unit.status === "RECALLED") {
      await tx.bloodReservation.update({
        where: { id: reservation.id },
        data: { status: "RELEASED" },
      });
      continue;
    }
    if (unit.status !== "RESERVED")
      throw conflict("The reserved unit requires reconciliation.");
    const valid = unit.releasedAt && unit.expiresAt && unit.expiresAt > now;
    const reason = expiredOnly
      ? "Reservation expired"
      : "Requisition cancelled";
    await changeUnit(tx, unit, valid ? "AVAILABLE" : "EXPIRED", reason, {
      ...actor,
      organizationId: request.bankId,
    });
    await tx.bloodReservation.update({
      where: { id: reservation.id },
      data: { status: "RELEASED" },
    });
  }
  return reservations.length;
}

export function createRequestService(database: PrismaClient) {
  return {
    list(actor: Actor, side: "bank" | "hospital") {
      return database.bloodRequest.findMany({
        where:
          side === "bank"
            ? { bankId: actor.organizationId }
            : { hospitalId: actor.organizationId },
        select: {
          id: true,
          reference: true,
          status: true,
          bloodGroup: true,
          component: true,
          quantity: true,
          priority: true,
          requiredAt: true,
          notes: true,
          bank: { select: { name: true } },
          hospital: { select: { name: true } },
          reservations: {
            where: { status: { not: "RELEASED" } },
            select: {
              status: true,
              expiresAt: true,
              unit: { select: { code: true } },
            },
          },
          createdAt: true,
          updatedAt: true,
        },
        orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
        take: 100,
      });
    },
    async create(actor: Actor, input: z.infer<typeof requestSchema>) {
      return database.$transaction(async (tx) => {
        const bank = await tx.organization.findFirst({
          where: { id: input.bankId, kind: "BLOOD_BANK", status: "VERIFIED" },
        });
        if (!bank) throw notFound("The verified blood bank was not found.");
        const request = await tx.bloodRequest.create({
          data: {
            ...input,
            hospitalId: actor.organizationId,
            submittedBy: actor.userId,
            reference: publicCode("REQ"),
          },
        });
        await auditRequest(
          tx,
          request.id,
          actor,
          "REQUEST_SUBMITTED",
          request.status,
        );
        await notifyStaff(
          tx,
          input.bankId,
          "BLOOD_BANK_ADMIN",
          `request:${request.id}:created`,
          input.priority === "EMERGENCY"
            ? "Emergency requisition submitted"
            : "New blood requisition",
          "Open your organization workspace to review the requisition.",
        );
        return request;
      });
    },
    async decision(
      actor: Actor,
      id: string,
      side: "bank" | "hospital",
      input: z.infer<typeof decisionSchema>,
    ) {
      return database.$transaction(async (tx) => {
        const request = await lockRequest(tx, id, actor.organizationId, side);
        if (input.status === "CANCELLED") {
          if (
            ![
              "PENDING",
              "UNDER_REVIEW",
              "APPROVED",
              "PARTIALLY_RESERVED",
              "RESERVED",
            ].includes(request.status)
          )
            throw conflict("This requisition can no longer be cancelled.");
          await releaseReservations(tx, request, actor, new Date(), false);
        } else {
          const allowed =
            request.status === "PENDING"
              ? ["UNDER_REVIEW", "APPROVED", "REJECTED"]
              : request.status === "UNDER_REVIEW"
                ? ["APPROVED", "REJECTED"]
                : [];
          if (side !== "bank" || !allowed.includes(input.status))
            throw conflict(
              "This action is unavailable for the current requisition state.",
            );
        }
        const updated = await tx.bloodRequest.update({
          where: { id },
          data: { status: input.status },
        });
        await auditRequest(
          tx,
          id,
          actor,
          "REQUEST_STATUS_CHANGED",
          updated.status,
        );
        await notifyStaff(
          tx,
          side === "hospital" ? request.bankId : request.hospitalId,
          side === "hospital" ? "BLOOD_BANK_ADMIN" : "HOSPITAL_STAFF",
          `request:${id}:${updated.status}`,
          "Blood requisition updated",
          "Open your organization workspace to view the current status.",
        );
        return updated;
      });
    },
    async reserve(actor: Actor, id: string, quantity: number) {
      return database.$transaction(async (tx) => {
        const request = await lockRequest(tx, id, actor.organizationId, "bank");
        if (
          !reservable.includes(request.status) ||
          request.requiredAt <= new Date()
        )
          throw conflict(
            "The requisition must be approved and within its required time.",
          );
        const now = new Date();
        await releaseReservations(tx, request, actor, now, true);
        const assigned = await tx.bloodReservation.count({
          where: { requestId: id, status: { not: "RELEASED" } },
        });
        if (quantity + assigned > request.quantity)
          throw conflict("The quantity exceeds the remaining requisition.");
        const eligible = {
          ...availableWhere(now),
          bloodGroup: request.bloodGroup,
          component: request.component,
        };
        const units = await tx.bloodUnit.findMany({
          where: { organizationId: actor.organizationId, ...eligible },
          orderBy: [{ expiresAt: "asc" }, { id: "asc" }],
          take: quantity,
        });
        if (units.length !== quantity)
          throw conflict(
            "There are too few released units for this reservation. Try a smaller quantity.",
          );
        const setting = await tx.systemSetting.findUnique({
          where: { key: "reservationMinutes" },
        });
        const configured = setting?.value;
        const minutes =
          typeof configured === "number" &&
          Number.isInteger(configured) &&
          configured >= 1 &&
          configured <= 1440
            ? configured
            : 60;
        const holdUntil = Math.min(
          now.getTime() + minutes * 60_000,
          request.requiredAt.getTime(),
        );
        for (const unit of units) {
          await changeUnit(
            tx,
            unit,
            "RESERVED",
            "Reserved for hospital requisition",
            actor,
            {},
            { ...eligible, expiresAt: { gt: new Date() } },
          );
          const expiresAt = new Date(
            Math.min(holdUntil, unit.expiresAt?.getTime() ?? holdUntil),
          );
          await tx.bloodReservation.create({
            data: { requestId: id, unitId: unit.id, expiresAt },
          });
        }
        const status = await statusFromReservations(tx, request);
        await tx.bloodRequest.update({ where: { id }, data: { status } });
        await auditRequest(tx, id, actor, "REQUEST_RESERVED", status);
        await notifyStaff(
          tx,
          request.hospitalId,
          "HOSPITAL_STAFF",
          `request:${id}:reserve:${request.version}`,
          "Blood units reserved",
          "Open your organization workspace to view the reservation.",
        );
        return { status, quantity };
      });
    },
    async dispatch(actor: Actor, id: string, crossmatchReference: string) {
      return database.$transaction(async (tx) => {
        const request = await lockRequest(tx, id, actor.organizationId, "bank");
        if (!reservable.includes(request.status))
          throw conflict("This requisition is unavailable for dispatch.");
        const reservations = await tx.bloodReservation.findMany({
          where: { requestId: id, status: "ACTIVE" },
          include: {
            unit: true,
            crossmatches: {
              where: { organizationId: actor.organizationId },
              orderBy: { sequence: "desc" },
              take: 1,
            },
          },
          orderBy: { unitId: "asc" },
        });
        if (!reservations.length)
          throw conflict("Reserve units before dispatch.");
        for (const reservation of reservations) {
          const unit = reservation.unit;
          const crossmatch = reservation.crossmatches[0];
          if (crossmatch?.outcome !== "ACCEPTED")
            throw conflict(
              "Each reserved unit needs a recorded, accepted crossmatch before dispatch.",
            );
          if (
            reservation.expiresAt <= new Date() ||
            unit.status !== "RESERVED" ||
            unit.organizationId !== actor.organizationId
          )
            throw conflict("A reservation expired or requires reconciliation.");
          await changeUnit(
            tx,
            unit,
            "ISSUED",
            "Authorized issue and dispatch",
            actor,
            {},
            { releasedAt: { not: null }, expiresAt: { gt: new Date() } },
          );
          await tx.clinicalAuthorization.create({
            data: {
              action: "ISSUE",
              reference: crossmatchReference,
              unitId: unit.id,
              reservationId: reservation.id,
              crossmatchId: crossmatch.id,
              actorId: actor.userId,
            },
          });
          await tx.bloodReservation.update({
            where: { id: reservation.id },
            data: { status: "DISPATCHED" },
          });
        }
        const status = await statusFromReservations(tx, request);
        await tx.bloodRequest.update({ where: { id }, data: { status } });
        await auditRequest(tx, id, actor, "REQUEST_DISPATCHED", status);
        await notifyStaff(
          tx,
          request.hospitalId,
          "HOSPITAL_STAFF",
          `request:${id}:dispatch:${request.version}`,
          "Blood units dispatched",
          "Open your organization workspace for dispatch and receipt details.",
        );
        return { status, quantity: reservations.length };
      });
    },
    async receive(actor: Actor, id: string) {
      return database.$transaction(async (tx) => {
        const request = await lockRequest(
          tx,
          id,
          actor.organizationId,
          "hospital",
        );
        const received = await tx.bloodReservation.updateMany({
          where: { requestId: id, status: "DISPATCHED" },
          data: { status: "RECEIVED" },
        });
        if (!received.count)
          throw conflict("This requisition has no dispatch awaiting receipt.");
        const status = await statusFromReservations(tx, request);
        await tx.bloodRequest.update({ where: { id }, data: { status } });
        await auditRequest(tx, id, actor, "REQUEST_RECEIVED", status);
        await notifyStaff(
          tx,
          request.bankId,
          "BLOOD_BANK_ADMIN",
          `request:${id}:receipt:${request.version}`,
          "Hospital receipt confirmed",
          "Open your organization workspace to view the requisition status.",
        );
        return { status, quantity: received.count };
      });
    },
    async expireReservations() {
      const now = new Date();
      const due = await database.bloodRequest.findMany({
        where: {
          reservations: {
            some: {
              status: "ACTIVE",
              OR: [
                { expiresAt: { lte: now } },
                { unit: { expiresAt: { lte: now } } },
              ],
            },
          },
        },
        select: { id: true, bankId: true },
        take: 50,
      });
      for (const { id, bankId } of due) {
        await database.$transaction(async (tx) => {
          const request = await lockRequest(tx, id, bankId, "bank");
          const actor = {
            organizationId: bankId,
            userId: null,
            requestId: randomUUID(),
          };
          const released = await releaseReservations(
            tx,
            request,
            actor,
            now,
            true,
          );
          if (!released) return;
          const status = await statusFromReservations(tx, request);
          await tx.bloodRequest.update({ where: { id }, data: { status } });
          await auditRequest(tx, id, actor, "RESERVATION_EXPIRED", status);
          await notifyStaff(
            tx,
            request.hospitalId,
            "HOSPITAL_STAFF",
            `request:${id}:expired:${request.version}`,
            "Blood reservation expired",
            "Open your organization workspace for updated availability.",
          );
        });
      }
    },
  };
}
