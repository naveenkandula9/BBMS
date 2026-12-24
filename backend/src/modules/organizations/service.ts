import type { z } from "zod";
import type {
  Permission,
  PrismaClient,
  Role,
  VerificationStatus,
} from "../../generated/prisma/client.js";
import { Prisma } from "../../generated/prisma/client.js";
import { ApiError } from "../../middleware/errors.js";
import { recordAudit } from "../audit/record.js";
import { denyAccess, organizationAccess } from "./access.js";
import type { organizationSchema } from "./schemas.js";

export function createOrganizationService(database: PrismaClient) {
  return {
    updateUser(
      userId: string,
      input: { name: string; phone: string },
      requestId: string,
    ) {
      return database.$transaction(async (tx) => {
        const user = await tx.user.update({
          where: { id: userId },
          data: input,
          select: { name: true, phone: true, email: true },
        });
        await recordAudit(tx, {
          actorId: userId,
          action: "ACCOUNT_PROFILE_UPDATED",
          entityType: "User",
          entityId: userId,
          requestId,
        });
        return user;
      });
    },
    listForUser(userId: string) {
      return database.membership.findMany({
        where: { userId, suspendedAt: null },
        select: {
          role: true,
          organization: {
            select: {
              id: true,
              name: true,
              kind: true,
              status: true,
              city: true,
            },
          },
          grants: { select: { permission: true } },
        },
        orderBy: { createdAt: "asc" },
      });
    },

    listForReview() {
      return database.organization.findMany({
        where: { status: "PENDING" },
        orderBy: { createdAt: "asc" },
        take: 100,
      });
    },

    listForAdmin() {
      return database.organization.findMany({
        orderBy: [{ status: "asc" }, { name: "asc" }],
        take: 100,
      });
    },

    async apply(
      input: z.infer<typeof organizationSchema>,
      userId: string,
      requestId: string,
    ) {
      try {
        return await database.$transaction(async (tx) => {
          const organization = await tx.organization.create({
            data: {
              ...input,
              memberships: {
                create: {
                  userId,
                  role:
                    input.kind === "BLOOD_BANK"
                      ? "BLOOD_BANK_ADMIN"
                      : "HOSPITAL_STAFF",
                },
              },
            },
          });
          await recordAudit(tx, {
            actorId: userId,
            organizationId: organization.id,
            action: "ORGANIZATION_APPLIED",
            entityType: "Organization",
            entityId: organization.id,
            requestId,
          });
          return organization;
        });
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2002"
        )
          throw new ApiError(
            409,
            "LICENSE_EXISTS",
            "This organization is already registered.",
          );
        throw error;
      }
    },

    async review(
      organizationId: string,
      status: VerificationStatus,
      actorId: string,
      requestId: string,
    ) {
      return database.$transaction(async (tx) => {
        const changed = await tx.organization.updateMany({
          where: { id: organizationId, status: { not: status } },
          data: {
            status,
            ...(status === "VERIFIED" ? { verifiedAt: new Date() } : {}),
          },
        });
        if (!changed.count)
          throw new ApiError(
            409,
            "INVALID_ORGANIZATION_STATE",
            "The organization cannot be updated from its current state.",
          );
        await recordAudit(tx, {
          actorId,
          organizationId,
          action: "ORGANIZATION_STATUS_CHANGED",
          entityType: "Organization",
          entityId: organizationId,
          metadata: { status },
          requestId,
        });
        return tx.organization.findUniqueOrThrow({
          where: { id: organizationId },
        });
      });
    },

    async listStaff(
      organizationId: string,
      actorId: string,
      platformAdmin: boolean,
    ) {
      if (!platformAdmin)
        await organizationAccess(database, actorId, organizationId, {
          roles: ["BLOOD_BANK_ADMIN"],
        });
      return database.membership.findMany({
        where: { organizationId },
        select: {
          id: true,
          role: true,
          suspendedAt: true,
          user: { select: { id: true, name: true, email: true } },
          grants: { select: { permission: true } },
        },
        orderBy: { createdAt: "asc" },
        take: 100,
      });
    },

    async assignStaff(
      organizationId: string,
      email: string,
      role: Role,
      actorId: string,
      platformAdmin: boolean,
      requestId: string,
    ) {
      if (!platformAdmin) {
        await organizationAccess(database, actorId, organizationId, {
          roles: ["BLOOD_BANK_ADMIN"],
        });
        if (role !== "LAB_TECHNICIAN") throw denyAccess();
      }
      return database.$transaction(async (tx) => {
        const organization = await tx.organization.findFirst({
          where: { id: organizationId, status: "VERIFIED" },
        });
        if (!organization)
          throw new ApiError(
            404,
            "ORGANIZATION_NOT_FOUND",
            "Verified organization not found.",
          );
        if ((organization.kind === "HOSPITAL") !== (role === "HOSPITAL_STAFF"))
          throw new ApiError(
            422,
            "INVALID_STAFF_ROLE",
            "This role is unavailable for the organization type.",
          );
        const user = await tx.user.findFirst({
          where: {
            email,
            suspendedAt: null,
            emailVerifiedAt: { not: null },
            role: { not: "SUPER_ADMIN" },
          },
        });
        if (!user)
          throw new ApiError(
            404,
            "ACCOUNT_NOT_FOUND",
            "Verified account not found.",
          );
        const prior = await tx.membership.findUnique({
          where: { userId_organizationId: { userId: user.id, organizationId } },
        });
        if (prior && !platformAdmin)
          throw new ApiError(
            409,
            "MEMBERSHIP_EXISTS",
            "This account already belongs to the organization.",
          );
        if (prior && prior.role !== role)
          await tx.membershipPermission.deleteMany({
            where: { membershipId: prior.id },
          });
        const membership = await tx.membership.upsert({
          where: { userId_organizationId: { userId: user.id, organizationId } },
          create: { userId: user.id, organizationId, role },
          update: { role, suspendedAt: null },
        });
        await recordAudit(tx, {
          actorId,
          organizationId,
          action: "MEMBERSHIP_ASSIGNED",
          entityType: "Membership",
          entityId: membership.id,
          metadata: { role },
          requestId,
        });
        return membership;
      });
    },

    async setGrant(
      organizationId: string,
      membershipId: string,
      permission: Permission,
      granted: boolean,
      actorId: string,
      requestId: string,
    ) {
      return database.$transaction(async (tx) => {
        const member = await tx.membership.findFirst({
          where: {
            id: membershipId,
            organizationId,
            suspendedAt: null,
            organization: { kind: "BLOOD_BANK", status: "VERIFIED" },
          },
        });
        if (!member)
          throw new ApiError(
            404,
            "MEMBERSHIP_NOT_FOUND",
            "Membership not found.",
          );
        if (granted) {
          await tx.membershipPermission.upsert({
            where: { membershipId_permission: { membershipId, permission } },
            create: { membershipId, permission },
            update: {},
          });
        } else {
          await tx.membershipPermission.deleteMany({
            where: { membershipId, permission },
          });
        }
        await recordAudit(tx, {
          actorId,
          organizationId,
          action: granted ? "PERMISSION_GRANTED" : "PERMISSION_REVOKED",
          entityType: "Membership",
          entityId: membershipId,
          metadata: { permission },
          requestId,
        });
      });
    },

    async setAccountStatus(
      userId: string,
      suspended: boolean,
      actorId: string,
      requestId: string,
    ) {
      if (userId === actorId) throw denyAccess();
      await database.$transaction(async (tx) => {
        const now = new Date();
        const result = await tx.user.updateMany({
          where: { id: userId, role: { not: "SUPER_ADMIN" } },
          data: { suspendedAt: suspended ? now : null },
        });
        if (!result.count)
          throw new ApiError(404, "ACCOUNT_NOT_FOUND", "Account not found.");
        if (suspended)
          await tx.session.updateMany({
            where: { userId, revokedAt: null },
            data: { revokedAt: now },
          });
        await recordAudit(tx, {
          actorId,
          action: suspended ? "ACCOUNT_SUSPENDED" : "ACCOUNT_ACTIVATED",
          entityType: "User",
          entityId: userId,
          requestId,
        });
      });
    },
  };
}
