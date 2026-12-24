import { Router } from "express";
import { z } from "zod";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { recordAudit } from "../audit/record.js";
import { requireBrowserMutation } from "../auth/routes.js";
import type { AuthService } from "../auth/service.js";
import { notify, notifyStaff } from "../notifications/service.js";
import { createDonorService } from "../operations/donors.js";
import { bloodGroup, component } from "../operations/schemas.js";
import { conflict, notFound } from "../operations/shared.js";
import { organizationAccess } from "../organizations/access.js";

const id = z.uuid();
const day = z.iso
  .datetime({ offset: true })
  .transform((value) => new Date(value));
const campSchema = z
  .object({
    name: z.string().trim().min(2).max(140),
    organizer: z.string().trim().min(2).max(140),
    venue: z.string().trim().min(2).max(200),
    city: z.string().trim().min(2).max(100),
    startsAt: day,
    endsAt: day,
    capacity: z.number().int().min(1).max(1000),
  })
  .strict()
  .refine(
    ({ startsAt, endsAt }) => startsAt > new Date() && endsAt > startsAt,
    "Enter a future start time and a later end time.",
  );

export function communityRoutes(
  database: PrismaClient,
  auth: AuthService,
  origin: string,
) {
  const router = Router();
  const mutation = requireBrowserMutation(origin);
  const donorService = createDonorService(database);

  router.get("/camps", async (request, response) => {
    const camps = await database.donationCamp.findMany({
      where: {
        cancelledAt: null,
        endsAt: { gt: new Date() },
        organization: { status: "VERIFIED" },
      },
      include: { organization: { select: { name: true } } },
      take: 100,
      orderBy: { startsAt: "asc" },
    });
    response.json({ data: camps, requestId: request.id });
  });
  router.get("/camps/registrations/mine", async (request, response) => {
    const { user } = await auth.authenticate(request.get("Authorization"));
    const data = await database.campRegistration.findMany({
      where: { donor: { userId: user.id }, cancelledAt: null },
      include: {
        camp: {
          select: { id: true, name: true, startsAt: true, cancelledAt: true },
        },
      },
      take: 100,
    });
    response.json({ data, requestId: request.id });
  });
  router.post(
    "/camps/:campId/register",
    mutation,
    async (request, response) => {
      const { user } = await auth.authenticate(request.get("Authorization"));
      const donor = await donorService.donor(user.id);
      const campId = id.parse(request.params.campId);
      await database.$transaction(async (tx) => {
        await tx.donorProfile.update({
          where: { id: donor.id },
          data: { updatedAt: new Date() },
        });
        const camp = await tx.donationCamp.findFirst({
          where: {
            id: campId,
            cancelledAt: null,
            startsAt: { gt: new Date() },
            organization: { status: "VERIFIED" },
          },
          include: { slot: true },
        });
        if (!camp) throw notFound("This camp is unavailable.");
        const key = { campId_donorId: { campId, donorId: donor.id } };
        const past = await tx.campRegistration.findUnique({ where: key });
        if (past && !past.cancelledAt)
          throw conflict("You are already registered for this camp.");
        const overlap = await tx.appointment.findFirst({
          where: {
            donorId: donor.id,
            status: "BOOKED",
            slot: {
              startsAt: { lt: camp.endsAt },
              endsAt: { gt: camp.startsAt },
            },
          },
        });
        if (overlap)
          throw conflict("You are already registered for a camp at this time.");
        const reserved = await tx.donationCamp.updateMany({
          where: {
            id: campId,
            cancelledAt: null,
            booked: { lt: database.donationCamp.fields.capacity },
          },
          data: { booked: { increment: 1 } },
        });
        if (!reserved.count)
          throw conflict("No places are available for this camp.");
        const slot =
          camp.slot ??
          (await tx.appointmentSlot.create({
            data: {
              campId,
              organizationId: camp.organizationId,
              startsAt: camp.startsAt,
              endsAt: camp.endsAt,
              capacity: camp.capacity,
            },
          }));
        await tx.appointmentSlot.update({
          where: { id: slot.id },
          data: { booked: { increment: 1 } },
        });
        await tx.appointment.upsert({
          where: { donorId_slotId: { donorId: donor.id, slotId: slot.id } },
          create: { donorId: donor.id, slotId: slot.id },
          update: { status: "BOOKED" },
        });
        await tx.campRegistration.upsert({
          where: key,
          create: { campId, donorId: donor.id },
          update: { cancelledAt: null, registeredAt: new Date() },
        });
        await notify(
          tx,
          user.id,
          `camp:${campId}:joined`,
          "Camp registration confirmed",
          "Open donation camps to view your registration.",
        );
      });
      response.sendStatus(204);
    },
  );
  router.post("/camps/:campId/cancel", mutation, async (request, response) => {
    const { user } = await auth.authenticate(request.get("Authorization"));
    const donor = await donorService.donor(user.id);
    const campId = id.parse(request.params.campId);
    await database.$transaction(async (tx) => {
      const changed = await tx.campRegistration.updateMany({
        where: {
          campId,
          donorId: donor.id,
          cancelledAt: null,
          attendedAt: null,
          camp: { startsAt: { gt: new Date() }, cancelledAt: null },
        },
        data: { cancelledAt: new Date() },
      });
      if (!changed.count)
        throw conflict("This registration cannot be cancelled.");
      await tx.donationCamp.update({
        where: { id: campId },
        data: { booked: { decrement: 1 } },
      });
      await tx.appointment.updateMany({
        where: { donorId: donor.id, slot: { campId }, status: "BOOKED" },
        data: { status: "CANCELLED" },
      });
      await tx.appointmentSlot.updateMany({
        where: { campId },
        data: { booked: { decrement: 1 } },
      });
    });
    response.sendStatus(204);
  });
  router.get(
    "/organizations/:organizationId/camps",
    async (request, response) => {
      const { user } = await auth.authenticate(request.get("Authorization"));
      const organizationId = id.parse(request.params.organizationId);
      await organizationAccess(database, user.id, organizationId, {
        roles: ["BLOOD_BANK_ADMIN"],
      });
      const data = await database.donationCamp.findMany({
        where: { organizationId },
        include: {
          registrations: {
            where: { cancelledAt: null },
            select: {
              donorId: true,
              attendedAt: true,
              donor: { select: { user: { select: { name: true } } } },
            },
            take: 100,
          },
        },
        orderBy: { startsAt: "desc" },
        take: 50,
      });
      response.json({ data, requestId: request.id });
    },
  );
  router.post(
    "/organizations/:organizationId/camps",
    mutation,
    async (request, response) => {
      const { user } = await auth.authenticate(request.get("Authorization"));
      const organizationId = id.parse(request.params.organizationId);
      await organizationAccess(database, user.id, organizationId, {
        roles: ["BLOOD_BANK_ADMIN"],
      });
      const input = campSchema.parse(request.body);
      const data = await database.donationCamp.create({
        data: {
          organizationId,
          ...input,
          slot: {
            create: {
              organizationId,
              startsAt: input.startsAt,
              endsAt: input.endsAt,
              capacity: input.capacity,
            },
          },
        },
      });
      response.status(201).json({ data, requestId: request.id });
    },
  );
  router.post(
    "/organizations/:organizationId/camps/:campId/attendance",
    mutation,
    async (request, response) => {
      const { user } = await auth.authenticate(request.get("Authorization"));
      const organizationId = id.parse(request.params.organizationId);
      await organizationAccess(database, user.id, organizationId, {
        roles: ["BLOOD_BANK_ADMIN"],
      });
      const campId = id.parse(request.params.campId);
      const { donorId } = z
        .object({ donorId: id })
        .strict()
        .parse(request.body);
      const updated = await database.campRegistration.updateMany({
        where: {
          campId,
          donorId,
          attendedAt: null,
          cancelledAt: null,
          camp: {
            organizationId,
            startsAt: { lte: new Date() },
            cancelledAt: null,
          },
        },
        data: { attendedAt: new Date() },
      });
      if (!updated.count)
        throw conflict("This registration is unavailable for attendance.");
      response.sendStatus(204);
    },
  );
  router.post(
    "/organizations/:organizationId/camps/:campId/cancel",
    mutation,
    async (request, response) => {
      const { user } = await auth.authenticate(request.get("Authorization"));
      const organizationId = id.parse(request.params.organizationId);
      await organizationAccess(database, user.id, organizationId, {
        roles: ["BLOOD_BANK_ADMIN"],
      });
      const campId = id.parse(request.params.campId);
      await database.$transaction(async (tx) => {
        const changed = await tx.donationCamp.updateMany({
          where: { id: campId, organizationId, cancelledAt: null },
          data: { cancelledAt: new Date() },
        });
        if (!changed.count)
          throw conflict("This camp is already closed or unavailable.");
        await tx.appointmentSlot.updateMany({
          where: { campId },
          data: { cancelledAt: new Date() },
        });
        await tx.appointment.updateMany({
          where: { slot: { campId }, status: "BOOKED" },
          data: { status: "CANCELLED" },
        });
        const registrations = await tx.campRegistration.findMany({
          where: { campId, cancelledAt: null },
          select: { donor: { select: { userId: true } } },
        });
        for (const { donor } of registrations)
          await notify(
            tx,
            donor.userId,
            `camp:${campId}:cancelled`,
            "Donation camp cancelled",
            "Open donation camps for your registration status.",
          );
      });
      response.sendStatus(204);
    },
  );

  router.post("/enquiries", mutation, async (request, response) => {
    const { user } = await auth.authenticate(request.get("Authorization"));
    const { organizationId, ...input } = z
      .object({
        organizationId: id,
        bloodGroup,
        component,
        urgent: z.boolean(),
      })
      .strict()
      .parse(request.body);
    const enquiry = await database.$transaction(async (tx) => {
      const bank = await tx.organization.findFirst({
        where: { id: organizationId, status: "VERIFIED", kind: "BLOOD_BANK" },
      });
      if (!bank) throw notFound("A verified blood bank is required.");
      const existing = await tx.publicEnquiry.findFirst({
        where: {
          organizationId,
          userId: user.id,
          bloodGroup: input.bloodGroup,
          component: input.component,
          status: "OPEN",
        },
      });
      if (existing)
        throw conflict(
          "You already have an open enquiry for this blood group and component.",
        );
      const created = await tx.publicEnquiry.create({
        data: { ...input, organizationId, userId: user.id },
      });
      await notifyStaff(
        tx,
        organizationId,
        "BLOOD_BANK_ADMIN",
        `enquiry:${created.id}:created`,
        input.urgent ? "Urgent blood enquiry" : "New blood enquiry",
        "Open your organization workspace to review the enquiry.",
      );
      return created;
    });
    response.status(201).json({ data: enquiry, requestId: request.id });
  });
  router.get("/enquiries/mine", async (request, response) => {
    const { user } = await auth.authenticate(request.get("Authorization"));
    const data = await database.publicEnquiry.findMany({
      where: { userId: user.id },
      include: { organization: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    response.json({ data, requestId: request.id });
  });
  router.get(
    "/organizations/:organizationId/enquiries",
    async (request, response) => {
      const { user } = await auth.authenticate(request.get("Authorization"));
      const organizationId = id.parse(request.params.organizationId);
      await organizationAccess(database, user.id, organizationId, {
        roles: ["BLOOD_BANK_ADMIN"],
      });
      const data = await database.publicEnquiry.findMany({
        where: { organizationId },
        orderBy: [{ urgent: "desc" }, { createdAt: "desc" }],
        take: 100,
      });
      response.json({ data, requestId: request.id });
    },
  );
  router.post(
    "/organizations/:organizationId/enquiries/:enquiryId/respond",
    mutation,
    async (request, response) => {
      const { user } = await auth.authenticate(request.get("Authorization"));
      const organizationId = id.parse(request.params.organizationId);
      const enquiryId = id.parse(request.params.enquiryId);
      await organizationAccess(database, user.id, organizationId, {
        roles: ["BLOOD_BANK_ADMIN"],
      });
      const data = z
        .object({
          response: z.string().trim().min(2).max(500),
          close: z.boolean(),
        })
        .strict()
        .parse(request.body);
      await database.$transaction(async (tx) => {
        const changed = await tx.publicEnquiry.updateMany({
          where: { id: enquiryId, organizationId, status: { not: "CLOSED" } },
          data: {
            response: data.response,
            status: data.close ? "CLOSED" : "RESPONDED",
          },
        });
        if (!changed.count) throw notFound("The open enquiry was not found.");
        const enquiry = await tx.publicEnquiry.findUniqueOrThrow({
          where: { id: enquiryId },
        });
        await notify(
          tx,
          enquiry.userId,
          `enquiry:${enquiry.id}:${enquiry.updatedAt.toISOString()}`,
          "Blood enquiry updated",
          "Sign in to read the blood bank response.",
        );
        await recordAudit(tx, {
          actorId: user.id,
          organizationId,
          action: "ENQUIRY_RESPONDED",
          entityType: "PublicEnquiry",
          entityId: enquiry.id,
          requestId: String(request.id),
        });
      });
      response.sendStatus(204);
    },
  );
  return router;
}
