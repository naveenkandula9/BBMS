import type { PrismaClient } from "../../generated/prisma/client.js";
import { recordAudit } from "../audit/record.js";
import { conflict, notFound, type Actor } from "./shared.js";

type Outcome = "ACCEPTED" | "REJECTED";
type Review = { outcome: Outcome; reference: string; notes?: string };

export function createLaboratoryService(database: PrismaClient) {
  return {
    async qualityHistory(actor: Actor, code: string) {
      const unit = await database.bloodUnit.findFirst({
        where: { code, organizationId: actor.organizationId },
        select: { id: true },
      });
      if (!unit) throw notFound("The blood unit was not found.");
      return database.qualityControlRecord.findMany({
        where: { unitId: unit.id, organizationId: actor.organizationId },
        orderBy: { sequence: "desc" },
        take: 100,
      });
    },
    async recordQuality(
      actor: Actor,
      code: string,
      review: Review & { checkName: string },
    ) {
      return database.$transaction(async (tx) => {
        const locked = await tx.bloodUnit.updateMany({
          where: { code, organizationId: actor.organizationId },
          data: { version: { increment: 1 } },
        });
        if (!locked.count) throw notFound("The blood unit was not found.");
        const unit = await tx.bloodUnit.findUniqueOrThrow({ where: { code } });
        const data = await tx.qualityControlRecord.create({
          data: {
            ...review,
            unitId: unit.id,
            organizationId: actor.organizationId,
            recordedBy: actor.userId,
            sequence: unit.version,
          },
        });
        await recordAudit(tx, {
          actorId: actor.userId,
          organizationId: actor.organizationId,
          action: "QUALITY_CONTROL_RECORDED",
          entityType: "QualityControlRecord",
          entityId: data.id,
          requestId: actor.requestId,
        });
        return data;
      });
    },
    crossmatchQueue(actor: Actor) {
      return database.bloodReservation.findMany({
        where: { request: { bankId: actor.organizationId } },
        select: {
          id: true,
          status: true,
          expiresAt: true,
          request: { select: { id: true, reference: true } },
          unit: { select: { code: true } },
          crossmatches: {
            where: { organizationId: actor.organizationId },
            orderBy: { sequence: "desc" },
            take: 1,
            select: { outcome: true },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      });
    },
    async crossmatchHistory(actor: Actor, reservationId: string) {
      const reservation = await database.bloodReservation.findFirst({
        where: { id: reservationId, request: { bankId: actor.organizationId } },
        select: { id: true },
      });
      if (!reservation) throw notFound("The reservation was not found.");
      return database.crossmatchRecord.findMany({
        where: { reservationId, organizationId: actor.organizationId },
        orderBy: { sequence: "desc" },
        take: 100,
      });
    },
    async recordCrossmatch(
      actor: Actor,
      reservationId: string,
      review: Review,
    ) {
      return database.$transaction(
        async (tx) => {
          const candidate = await tx.bloodReservation.findFirst({
            where: {
              id: reservationId,
              request: { bankId: actor.organizationId },
            },
            select: { requestId: true },
          });
          if (!candidate) throw notFound("The reservation was not found.");
          const locked = await tx.bloodRequest.updateMany({
            where: { id: candidate.requestId, bankId: actor.organizationId },
            data: { version: { increment: 1 } },
          });
          if (!locked.count) throw notFound("The reservation was not found.");
          const reservation = await tx.bloodReservation.findUniqueOrThrow({
            where: { id: reservationId },
            include: { unit: true, request: true },
          });
          if (
            reservation.status !== "ACTIVE" ||
            reservation.expiresAt <= new Date() ||
            reservation.unit.status !== "RESERVED"
          )
            throw conflict(
              "An active reservation is required to record a crossmatch.",
            );
          const data = await tx.crossmatchRecord.create({
            data: {
              ...review,
              reservationId,
              organizationId: actor.organizationId,
              recordedBy: actor.userId,
              sequence: reservation.request.version,
            },
          });
          await recordAudit(tx, {
            actorId: actor.userId,
            organizationId: actor.organizationId,
            action: "CROSSMATCH_RECORDED",
            entityType: "CrossmatchRecord",
            entityId: data.id,
            requestId: actor.requestId,
          });
          return data;
        },
        { isolationLevel: "ReadCommitted" },
      );
    },
  };
}
