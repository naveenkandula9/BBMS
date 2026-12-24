import type { z } from "zod";
import {
  Prisma,
  type PrismaClient,
  type BloodGroup,
} from "../../generated/prisma/client.js";
import { recordAudit } from "../audit/record.js";
import { denyAccess } from "../organizations/access.js";
import type {
  collectionSchema,
  profileSchema,
  screeningSchema,
  slotSchema,
} from "./schemas.js";
import {
  conflict,
  notFound,
  publicCode,
  recordUnitMovement,
  type Actor,
} from "./shared.js";

export function createDonorService(database: PrismaClient) {
  async function donor(userId: string) {
    const user = await database.user.findFirst({
      where: { id: userId, role: "DONOR", suspendedAt: null },
    });
    if (!user) throw denyAccess();
    try {
      return await database.donorProfile.upsert({
        where: { userId },
        create: { userId },
        update: {},
      });
    } catch (error) {
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== "P2002"
      )
        throw error;
      return database.donorProfile.findUniqueOrThrow({ where: { userId } });
    }
  }

  async function bookSlot(
    tx: Prisma.TransactionClient,
    donorId: string,
    slotId: string,
  ) {
    const slot = await tx.appointmentSlot.findFirst({
      where: { id: slotId, campId: null, organization: { status: "VERIFIED" } },
    });
    if (!slot) throw notFound("The appointment slot was not found.");
    const changed = await tx.appointmentSlot.updateMany({
      where: {
        id: slotId,
        startsAt: { gt: new Date() },
        cancelledAt: null,
        booked: { lt: database.appointmentSlot.fields.capacity },
      },
      data: { booked: { increment: 1 } },
    });
    if (!changed.count)
      throw conflict("This appointment slot is no longer available.");
    const prior = await tx.appointment.findUnique({
      where: { donorId_slotId: { donorId, slotId } },
    });
    if (prior && prior.status !== "CANCELLED")
      throw conflict("You already have an appointment in this slot.");
    const overlap = await tx.appointment.findFirst({
      where: {
        donorId,
        status: "BOOKED",
        slot: { startsAt: { lt: slot.endsAt }, endsAt: { gt: slot.startsAt } },
      },
    });
    if (overlap)
      throw conflict("You already have an appointment at this time.");
    return tx.appointment.upsert({
      where: { donorId_slotId: { donorId, slotId } },
      create: { donorId, slotId },
      update: { status: "BOOKED" },
    });
  }

  async function cancelSlot(
    tx: Prisma.TransactionClient,
    donorId: string,
    appointmentId: string,
  ) {
    const appointment = await tx.appointment.findFirst({
      where: { id: appointmentId, donorId },
      include: { slot: true },
    });
    if (!appointment) throw notFound("The appointment was not found.");
    if (appointment.slot.campId)
      throw conflict("Manage this appointment from your camp registration.");
    if (appointment.slot.startsAt <= new Date())
      throw conflict("This appointment has already started.");
    const changed = await tx.appointment.updateMany({
      where: { id: appointmentId, status: "BOOKED" },
      data: { status: "CANCELLED" },
    });
    if (!changed.count) throw conflict("This appointment cannot be cancelled.");
    await tx.appointmentSlot.update({
      where: { id: appointment.slotId },
      data: { booked: { decrement: 1 } },
    });
    return appointment;
  }

  return {
    donor,
    async summary(userId: string) {
      const profile = await donor(userId);
      const [donations, upcoming, recent, assessment] = await Promise.all([
        database.donation.count({ where: { donorId: profile.id } }),
        database.appointment.findFirst({
          where: {
            donorId: profile.id,
            status: "BOOKED",
            slot: { startsAt: { gt: new Date() } },
          },
          orderBy: { slot: { startsAt: "asc" } },
          select: {
            slot: {
              select: {
                startsAt: true,
                organization: { select: { name: true } },
              },
            },
          },
        }),
        database.donation.findMany({
          where: { donorId: profile.id },
          select: {
            collectionCode: true,
            collectedAt: true,
            organization: { select: { name: true } },
          },
          orderBy: { collectedAt: "desc" },
          take: 5,
        }),
        database.donorScreening.findFirst({
          where: { appointment: { donorId: profile.id } },
          select: { outcome: true, deferredUntil: true, createdAt: true },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        }),
      ]);
      return { donations, upcoming, recent, assessment };
    },
    async directory(
      actor: Actor,
      search: string,
      page: number,
      filters: {
        bloodGroup?: BloodGroup;
        city?: string;
        available?: boolean;
        sort?: "name" | "city" | "recent";
      } = {},
    ) {
      const where: Prisma.DonorProfileWhereInput = {
        appointments: {
          some: {
            slot: { organizationId: actor.organizationId },
            status: { in: ["BOOKED", "COMPLETED"] },
          },
        },
        user: {
          suspendedAt: null,
          name: search ? { contains: search } : undefined,
        },
        bloodGroup: filters.bloodGroup,
        city: filters.city ? { contains: filters.city } : undefined,
        available: filters.available,
      };
      const [entries, total] = await Promise.all([
        database.donorProfile.findMany({
          where,
          skip: (page - 1) * 20,
          take: 20,
          orderBy:
            filters.sort === "city"
              ? [{ city: "asc" }, { id: "asc" }]
              : filters.sort === "recent"
                ? [{ updatedAt: "desc" }, { id: "asc" }]
                : [{ user: { name: "asc" } }, { id: "asc" }],
          select: {
            id: true,
            city: true,
            bloodGroup: true,
            available: true,
            user: { select: { name: true, phone: true } },
          },
        }),
        database.donorProfile.count({ where }),
      ]);
      return { total, page, entries };
    },
    async updateProfile(
      userId: string,
      input: z.infer<typeof profileSchema>,
      requestId: string,
    ) {
      const profile = await donor(userId);
      return database.$transaction(async (tx) => {
        const updated = await tx.donorProfile.update({
          where: { id: profile.id },
          data: input,
        });
        if (updated.contactAllowed !== profile.contactAllowed)
          await tx.donorConsent.create({
            data: { donorId: profile.id, contactAllowed: input.contactAllowed },
          });
        await recordAudit(tx, {
          actorId: userId,
          action: "DONOR_PROFILE_UPDATED",
          entityType: "DonorProfile",
          entityId: profile.id,
          requestId,
        });
        return updated;
      });
    },
    availableSlots(bankId: string) {
      return database.appointmentSlot.findMany({
        where: {
          organizationId: bankId,
          campId: null,
          organization: { kind: "BLOOD_BANK", status: "VERIFIED" },
          startsAt: { gt: new Date() },
          cancelledAt: null,
          booked: { lt: database.appointmentSlot.fields.capacity },
        },
        select: {
          id: true,
          startsAt: true,
          endsAt: true,
          capacity: true,
          booked: true,
        },
        orderBy: { startsAt: "asc" },
        take: 50,
      });
    },
    async createSlot(actor: Actor, input: z.infer<typeof slotSchema>) {
      const duplicate = await database.appointmentSlot.findUnique({
        where: {
          organizationId_startsAt: {
            organizationId: actor.organizationId,
            startsAt: input.startsAt,
          },
        },
      });
      if (duplicate) throw conflict("A slot already starts at this time.");
      return database.appointmentSlot.create({
        data: { organizationId: actor.organizationId, ...input },
      });
    },
    async myAppointments(userId: string) {
      const profile = await donor(userId);
      return database.appointment.findMany({
        where: { donorId: profile.id },
        include: {
          slot: {
            include: {
              organization: {
                select: { name: true, address: true, city: true },
              },
            },
          },
          screenings: {
            select: { outcome: true, deferredUntil: true, createdAt: true },
            orderBy: { createdAt: "desc" },
            take: 1,
          },
        },
        orderBy: { updatedAt: "desc" },
        take: 50,
      });
    },
    async manageAppointment(
      userId: string,
      requestId: string,
      appointmentId?: string,
      slotId?: string,
    ) {
      const profile = await donor(userId);
      return database.$transaction(async (tx) => {
        await tx.donorProfile.update({
          where: { id: profile.id },
          data: { updatedAt: new Date() },
        });
        const cancelled = appointmentId
          ? await cancelSlot(tx, profile.id, appointmentId)
          : undefined;
        const booked = slotId
          ? await bookSlot(tx, profile.id, slotId)
          : undefined;
        if (cancelled)
          await recordAudit(tx, {
            actorId: userId,
            organizationId: cancelled.slot.organizationId,
            action: "APPOINTMENT_CANCELLED",
            entityType: "Appointment",
            entityId: cancelled.id,
            requestId,
          });
        if (booked)
          await recordAudit(tx, {
            actorId: userId,
            action: "APPOINTMENT_BOOKED",
            entityType: "Appointment",
            entityId: booked.id,
            requestId,
          });
        return booked;
      });
    },
    appointments(actor: Actor) {
      return database.appointment.findMany({
        where: {
          slot: { organizationId: actor.organizationId },
          status: { in: ["BOOKED", "COMPLETED"] },
        },
        select: {
          id: true,
          status: true,
          slot: { select: { startsAt: true, endsAt: true } },
          donor: {
            select: { id: true, user: { select: { name: true, phone: true } } },
          },
          screenings: {
            select: { outcome: true, deferredUntil: true, createdAt: true },
            orderBy: { createdAt: "desc" },
            take: 1,
          },
        },
        orderBy: { slot: { startsAt: "desc" } },
        take: 100,
      });
    },
    async screen(
      actor: Actor,
      appointmentId: string,
      input: z.infer<typeof screeningSchema>,
    ) {
      return database.$transaction(async (tx) => {
        const booking = await tx.appointment.updateMany({
          where: {
            id: appointmentId,
            status: "BOOKED",
            slot: { organizationId: actor.organizationId },
          },
          data: { updatedAt: new Date() },
        });
        if (!booking.count)
          throw notFound("An active appointment was not found.");
        const entry = await tx.donorScreening.create({
          data: { ...input, appointmentId, actorId: actor.userId },
        });
        await recordAudit(tx, {
          actorId: actor.userId,
          organizationId: actor.organizationId,
          action: "DONOR_SCREENED",
          entityType: "Appointment",
          entityId: appointmentId,
          requestId: actor.requestId,
        });
        return {
          id: entry.id,
          outcome: entry.outcome,
          deferredUntil: entry.deferredUntil,
          createdAt: entry.createdAt,
        };
      });
    },
    async collect(
      actor: Actor,
      appointmentId: string,
      input: z.infer<typeof collectionSchema>,
    ) {
      return database.$transaction(async (tx) => {
        const locked = await tx.appointment.updateMany({
          where: {
            id: appointmentId,
            status: "BOOKED",
            slot: { organizationId: actor.organizationId },
          },
          data: { status: "COMPLETED" },
        });
        if (!locked.count)
          throw conflict("An active appointment is required for collection.");
        const booking = await tx.appointment.findUniqueOrThrow({
          where: { id: appointmentId },
        });
        const assessment = await tx.donorScreening.findFirst({
          where: { appointmentId },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        });
        const collectedAt = input.collectedAt ?? new Date();
        if (
          !assessment ||
          assessment.outcome !== "ELIGIBLE" ||
          collectedAt < assessment.createdAt
        )
          throw conflict(
            "Record an authorized eligibility assessment before collection.",
          );
        const donation = await tx.donation.create({
          data: {
            appointmentId,
            screeningId: assessment.id,
            recordedBy: actor.userId,
            organizationId: actor.organizationId,
            donorId: booking.donorId,
            collectionCode: publicCode("COL"),
            collectedAt,
            location: input.location,
          },
        });
        const unit = await tx.bloodUnit.create({
          data: {
            donationId: donation.id,
            organizationId: actor.organizationId,
            code: publicCode("BB"),
            component: "WHOLE_BLOOD",
            storageLocation: input.storageLocation,
          },
        });
        await recordUnitMovement(
          tx,
          unit,
          null,
          "QUARANTINED",
          "Collection recorded",
          actor,
        );
        await recordAudit(tx, {
          actorId: actor.userId,
          organizationId: actor.organizationId,
          action: "DONATION_COLLECTED",
          entityType: "Donation",
          entityId: donation.id,
          requestId: actor.requestId,
        });
        return { donation, unit };
      });
    },
    async donations(userId: string) {
      const profile = await donor(userId);
      return database.donation.findMany({
        where: { donorId: profile.id },
        select: {
          id: true,
          collectionCode: true,
          collectedAt: true,
          organization: { select: { name: true } },
        },
        orderBy: { collectedAt: "desc" },
        take: 100,
      });
    },
    async certificate(userId: string, id: string) {
      const profile = await donor(userId);
      const donation = await database.donation.findFirst({
        where: { id, donorId: profile.id },
        select: {
          collectionCode: true,
          collectedAt: true,
          organization: { select: { name: true } },
          donor: { select: { user: { select: { name: true } } } },
        },
      });
      if (!donation) throw notFound("This donation was not found.");
      return donation;
    },
  };
}
