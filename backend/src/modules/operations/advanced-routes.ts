import { Router, type Request } from "express";
import { z } from "zod";
import type { PrismaClient, Role } from "../../generated/prisma/client.js";
import { recordAudit } from "../audit/record.js";
import { requireBrowserMutation } from "../auth/routes.js";
import type { AuthService } from "../auth/service.js";
import { notify } from "../notifications/service.js";
import { denyAccess, organizationAccess } from "../organizations/access.js";
import { createCustodyService } from "./custody.js";
import { availableWhere, notFound } from "./shared.js";

const uuid = z.uuid();
const code = z.string().regex(/^BB-[A-F0-9]{24}$/);
const reason = z.string().trim().min(2).max(240);
const storage = z.string().trim().min(2).max(140);
const bank: Role[] = ["BLOOD_BANK_ADMIN"];
const requestStaff: Role[] = [...bank, "HOSPITAL_STAFF"];
const interval = 86_400_000;

export function advancedRoutes(
  database: PrismaClient,
  auth: AuthService,
  origin: string,
) {
  const router = Router();
  const mutate = requireBrowserMutation(origin);
  const custody = createCustodyService(database);

  async function scope(request: Request, roles: Role[] = bank) {
    const { user } = await auth.authenticate(request.get("Authorization"));
    const organizationId = uuid.parse(request.params.organizationId);
    const member = await organizationAccess(database, user.id, organizationId, {
      roles,
    });
    return {
      actor: { userId: user.id, organizationId, requestId: String(request.id) },
      member,
    };
  }

  router.get(
    "/organizations/:organizationId/transfers",
    async (request, response) => {
      const { actor } = await scope(request);
      response.json({
        data: await custody.transfers(actor),
        requestId: request.id,
      });
    },
  );
  router.post(
    "/organizations/:organizationId/transfers",
    mutate,
    async (request, response) => {
      const { actor } = await scope(request);
      const input = z
        .object({ code, targetId: uuid })
        .strict()
        .parse(request.body);
      response.status(201).json({
        data: await custody.requestTransfer(actor, input.code, input.targetId),
        requestId: request.id,
      });
    },
  );
  router.post(
    "/organizations/:organizationId/transfers/:id/:action",
    mutate,
    async (request, response) => {
      const { actor } = await scope(request);
      const action = z
        .enum(["approve", "reject", "dispatch", "receive", "return"])
        .parse(request.params.action);
      const { storageLocation } = z
        .object({ storageLocation: storage.optional() })
        .strict()
        .parse(request.body);
      response.json({
        data: await custody.advanceTransfer(
          actor,
          uuid.parse(request.params.id),
          action,
          storageLocation,
        ),
        requestId: request.id,
      });
    },
  );
  router.post(
    "/organizations/:organizationId/blood-units/:unitCode/recall",
    mutate,
    async (request, response) => {
      const { actor } = await scope(request);
      await custody.recall(
        actor,
        code.parse(request.params.unitCode),
        z.object({ reason }).strict().parse(request.body).reason,
      );
      response.sendStatus(204);
    },
  );
  router.get(
    "/organizations/:organizationId/returns",
    async (request, response) => {
      const { actor } = await scope(request, requestStaff);
      response.json({
        data: await custody.returns(actor),
        requestId: request.id,
      });
    },
  );
  router.post(
    "/organizations/:organizationId/blood-requests/:id/returns",
    mutate,
    async (request, response) => {
      const { actor } = await scope(request, ["HOSPITAL_STAFF"]);
      const input = z.object({ code, reason }).strict().parse(request.body);
      response.status(201).json({
        data: await custody.requestReturn(
          actor,
          uuid.parse(request.params.id),
          input.code,
          input.reason,
        ),
        requestId: request.id,
      });
    },
  );
  router.post(
    "/organizations/:organizationId/returns/:id/decision",
    mutate,
    async (request, response) => {
      const { actor } = await scope(request);
      const { status } = z
        .object({ status: z.enum(["APPROVED", "REJECTED", "RECEIVED"]) })
        .strict()
        .parse(request.body);
      response.json({
        data: await custody.handleReturn(
          actor,
          uuid.parse(request.params.id),
          status,
        ),
        requestId: request.id,
      });
    },
  );
  router.get(
    "/organizations/:organizationId/cold-chain",
    async (request, response) => {
      const { actor } = await scope(request, [
        "BLOOD_BANK_ADMIN",
        "LAB_TECHNICIAN",
      ]);
      const data = await database.temperatureReading.findMany({
        where: { organizationId: actor.organizationId },
        orderBy: { createdAt: "desc" },
        take: 100,
      });
      response.json({ data, requestId: request.id });
    },
  );
  router.post(
    "/organizations/:organizationId/cold-chain/limits",
    mutate,
    async (request, response) => {
      const { actor } = await scope(request);
      const temperature = z.number().min(-300).max(300);
      const input = z
        .object({
          storage,
          minimum: temperature,
          maximum: temperature,
          reference: z.string().trim().min(2).max(120),
        })
        .strict()
        .refine(
          ({ minimum, maximum }) => minimum < maximum,
          "Minimum temperature must be lower than maximum.",
        )
        .parse(request.body);
      const data = await database.$transaction(async (tx) => {
        const limit = await tx.coldChainLimit.create({
          data: {
            ...input,
            organizationId: actor.organizationId,
            recordedBy: actor.userId,
          },
        });
        await recordAudit(tx, {
          actorId: actor.userId,
          organizationId: actor.organizationId,
          action: "COLD_CHAIN_LIMIT_RECORDED",
          entityType: "ColdChainLimit",
          entityId: limit.id,
          requestId: actor.requestId,
        });
        return limit;
      });
      response.status(201).json({ data, requestId: request.id });
    },
  );
  router.post(
    "/organizations/:organizationId/cold-chain/readings",
    mutate,
    async (request, response) => {
      const { actor } = await scope(request, [
        "BLOOD_BANK_ADMIN",
        "LAB_TECHNICIAN",
      ]);
      const input = z
        .object({ storage, celsius: z.number().min(-300).max(300) })
        .strict()
        .parse(request.body);
      const limit = await database.coldChainLimit.findFirst({
        where: { organizationId: actor.organizationId, storage: input.storage },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      });
      const excursion = limit
        ? input.celsius < Number(limit.minimum) ||
          input.celsius > Number(limit.maximum)
        : null;
      const data = await database.temperatureReading.create({
        data: {
          ...input,
          excursion,
          limitId: limit?.id,
          organizationId: actor.organizationId,
          recordedBy: actor.userId,
        },
      });
      response.status(201).json({ data, requestId: request.id });
    },
  );
  router.get(
    "/organizations/:organizationId/analytics",
    async (request, response) => {
      const { actor, member } = await scope(request, [
        ...requestStaff,
        "LAB_TECHNICIAN",
      ]);
      const days = z.coerce
        .number()
        .int()
        .min(7)
        .max(90)
        .default(28)
        .parse(request.query.days);
      const start = new Date(Date.now() - days * interval);
      const organizationId = actor.organizationId;
      const bankScope = member.role !== "HOSPITAL_STAFF";
      const canViewLab =
        bankScope &&
        member.grants.some(({ permission }) => permission === "LAB_RESULTS");
      const [
        stock,
        donationTrend,
        requestTrend,
        expiring,
        recentActivity,
        requests,
        donations,
        demand,
      ] = await Promise.all([
        bankScope
          ? database.bloodUnit.groupBy({
              by: ["status", "bloodGroup", "component"],
              where: {
                organizationId,
                OR: [
                  { status: { not: "AVAILABLE" } },
                  availableWhere(new Date()),
                ],
              },
              _count: { _all: true },
            })
          : [],
        bankScope
          ? database.$queryRaw<
              { date: string; count: bigint }[]
            >`SELECT DATE_FORMAT(collectedAt, '%Y-%m-%d') AS date, COUNT(*) AS count FROM Donation WHERE organizationId = ${organizationId} AND collectedAt >= ${start} GROUP BY date ORDER BY date`
          : [],
        bankScope
          ? database.$queryRaw<
              { date: string; count: bigint; fulfilled: bigint }[]
            >`SELECT DATE_FORMAT(createdAt, '%Y-%m-%d') AS date, COUNT(*) AS count, SUM(status = 'FULFILLED') AS fulfilled FROM BloodRequest WHERE bankId = ${organizationId} AND createdAt >= ${start} GROUP BY date ORDER BY date`
          : database.$queryRaw<
              { date: string; count: bigint; fulfilled: bigint }[]
            >`SELECT DATE_FORMAT(createdAt, '%Y-%m-%d') AS date, COUNT(*) AS count, SUM(status = 'FULFILLED') AS fulfilled FROM BloodRequest WHERE hospitalId = ${organizationId} AND createdAt >= ${start} GROUP BY date ORDER BY date`,
        bankScope
          ? database.bloodUnit.count({
              where: {
                organizationId,
                ...availableWhere(new Date()),
                expiresAt: {
                  gt: new Date(),
                  lte: new Date(Date.now() + 7 * interval),
                },
              },
            })
          : 0,
        bankScope
          ? database.auditLog.findMany({
              where: { organizationId },
              select: {
                id: true,
                action: true,
                entityType: true,
                createdAt: true,
              },
              orderBy: { createdAt: "desc" },
              take: 8,
            })
          : [],
        database.bloodRequest.groupBy({
          by: ["status", "priority"],
          where: {
            ...(bankScope
              ? { bankId: organizationId }
              : { hospitalId: organizationId }),
            createdAt: { gte: start },
          },
          _count: { _all: true },
        }),
        bankScope
          ? database.donation.count({
              where: { organizationId, collectedAt: { gte: start } },
            })
          : 0,
        bankScope
          ? database.bloodRequest.groupBy({
              by: ["bloodGroup", "component"],
              where: {
                bankId: organizationId,
                createdAt: { gte: start },
                status: { notIn: ["CANCELLED", "REJECTED"] },
              },
              _sum: { quantity: true },
            })
          : [],
      ]);
      const forecast = demand.map((entry) => {
        const available =
          stock.find(
            (row) =>
              row.status === "AVAILABLE" &&
              row.bloodGroup === entry.bloodGroup &&
              row.component === entry.component,
          )?._count._all ?? 0;
        const estimated = Math.ceil(((entry._sum.quantity ?? 0) * 7) / days);
        return {
          bloodGroup: entry.bloodGroup,
          component: entry.component,
          available,
          estimated,
          shortage: Math.max(estimated - available, 0),
        };
      });
      const labSummary = canViewLab
        ? await (async () => {
            const [quarantined, completed, rejected, awaiting] =
              await Promise.all([
                database.bloodUnit.count({
                  where: { organizationId, status: "QUARANTINED" },
                }),
                database.labResult.count({
                  where: { organizationId, createdAt: { gte: start } },
                }),
                database.labResult.count({
                  where: {
                    organizationId,
                    createdAt: { gte: start },
                    outcome: "REJECTED",
                  },
                }),
                database.$queryRaw<
                  { count: bigint }[]
                >`SELECT COUNT(*) AS count FROM BloodUnit u WHERE u.organizationId = ${organizationId} AND u.status = 'UNDER_TESTING' AND u.bloodGroup IS NOT NULL AND EXISTS (SELECT 1 FROM LabResult r WHERE r.unitId = u.id AND r.organizationId = ${organizationId} AND r.outcome = 'CLEARED' AND NOT EXISTS (SELECT 1 FROM LabResult newer WHERE newer.unitId = r.unitId AND newer.organizationId = ${organizationId} AND (newer.createdAt > r.createdAt OR (newer.createdAt = r.createdAt AND newer.id > r.id))))`,
              ]);
            return {
              quarantined,
              completed,
              rejected,
              awaitingRelease: Number(awaiting[0]?.count ?? 0),
            };
          })()
        : null;
      response.json({
        data: {
          days,
          stock,
          requests,
          donations,
          forecast,
          expiring,
          recentActivity,
          labSummary,
          donationTrend: donationTrend.map((row) => ({
            date: row.date,
            count: Number(row.count),
          })),
          requestTrend: requestTrend.map((row) => ({
            date: row.date,
            count: Number(row.count),
            fulfilled: Number(row.fulfilled),
          })),
        },
        requestId: request.id,
      });
    },
  );
  router.get("/analytics/platform", async (request, response) => {
    const { user } = await auth.authenticate(request.get("Authorization"));
    if (user.role !== "SUPER_ADMIN") throw denyAccess();
    const [organizations, donors, available, requests] = await Promise.all([
      database.organization.groupBy({
        by: ["kind", "status"],
        _count: { _all: true },
      }),
      database.user.count({ where: { role: "DONOR", suspendedAt: null } }),
      database.bloodUnit.count({
        where: {
          ...availableWhere(new Date()),
          organization: { status: "VERIFIED" },
        },
      }),
      database.bloodRequest.groupBy({ by: ["status"], _count: { _all: true } }),
    ]);
    response.json({
      data: { organizations, donors, available, requests },
      requestId: request.id,
    });
  });
  router.get("/audit-logs", async (request, response) => {
    const { user } = await auth.authenticate(request.get("Authorization"));
    const organizationId = z
      .uuid()
      .optional()
      .parse(request.query.organizationId);
    if (user.role !== "SUPER_ADMIN") {
      if (!organizationId) throw denyAccess();
      await organizationAccess(database, user.id, organizationId, {
        roles: bank,
      });
    }
    const data = await database.auditLog.findMany({
      where: { organizationId },
      select: {
        id: true,
        actorId: true,
        organizationId: true,
        action: true,
        entityType: true,
        createdAt: true,
        requestId: true,
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 100,
    });
    response.json({ data, requestId: request.id });
  });
  router.get("/settings", async (request, response) => {
    const { user } = await auth.authenticate(request.get("Authorization"));
    if (user.role !== "SUPER_ADMIN") throw denyAccess();
    const rows = await database.systemSetting.findMany({
      where: { key: { in: ["reservationMinutes", "lowStockThreshold"] } },
    });
    const settings = new Map(rows.map(({ key, value }) => [key, value]));
    response.json({
      data: {
        reservationMinutes: settings.get("reservationMinutes") ?? 60,
        lowStockThreshold: settings.get("lowStockThreshold") ?? 0,
      },
      requestId: request.id,
    });
  });
  router.put("/settings", mutate, async (request, response) => {
    const { user } = await auth.authenticate(request.get("Authorization"));
    if (user.role !== "SUPER_ADMIN") throw denyAccess();
    const input = z
      .object({
        reservationMinutes: z.number().int().min(1).max(1440),
        lowStockThreshold: z.number().int().min(0).max(1000),
      })
      .strict()
      .parse(request.body);
    await database.$transaction(async (tx) => {
      for (const [key, value] of Object.entries(input))
        await tx.systemSetting.upsert({
          where: { key },
          create: { key, value },
          update: { value },
        });
      await recordAudit(tx, {
        actorId: user.id,
        action: "PLATFORM_SETTINGS_UPDATED",
        entityType: "SystemSetting",
        requestId: String(request.id),
      });
    });
    response.json({ data: input, requestId: request.id });
  });
  router.post(
    "/organizations/:organizationId/enquiries/:id/notify-donors",
    mutate,
    async (request, response) => {
      const { actor, member } = await scope(request);
      const enquiryId = uuid.parse(request.params.id);
      const count = await database.$transaction(async (tx) => {
        const enquiry = await tx.publicEnquiry.findFirst({
          where: {
            id: enquiryId,
            organizationId: actor.organizationId,
            urgent: true,
            status: { not: "CLOSED" },
          },
        });
        if (!enquiry) throw notFound("An active urgent enquiry was not found.");
        const donors = await tx.donorProfile.findMany({
          where: {
            city: member.organization.city,
            bloodGroup: enquiry.bloodGroup,
            contactAllowed: true,
            available: true,
            user: { suspendedAt: null, emailVerifiedAt: { not: null } },
            appointments: {
              some: {
                slot: { organizationId: actor.organizationId },
                screenings: { some: { outcome: "ELIGIBLE" } },
              },
            },
          },
          select: { userId: true },
          take: 100,
        });
        let sent = 0;
        for (const donor of donors) {
          const assessment = await tx.donorScreening.findFirst({
            where: { appointment: { donor: { userId: donor.userId } } },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            select: {
              outcome: true,
              appointment: {
                select: { slot: { select: { organizationId: true } } },
              },
            },
          });
          if (
            assessment?.outcome !== "ELIGIBLE" ||
            assessment.appointment.slot.organizationId !== actor.organizationId
          )
            continue;
          await notify(
            tx,
            donor.userId,
            `enquiry:${enquiryId}:donor`,
            "A blood bank is seeking donors",
            `Open the blood bank finder and contact ${member.organization.name} for donation information.`,
          );
          sent += 1;
        }
        await recordAudit(tx, {
          actorId: actor.userId,
          organizationId: actor.organizationId,
          action: "DONOR_OUTREACH_REQUESTED",
          entityType: "PublicEnquiry",
          entityId: enquiryId,
          requestId: actor.requestId,
          metadata: { recipients: sent },
        });
        return sent;
      });
      response.json({ data: { count }, requestId: request.id });
    },
  );
  return router;
}
