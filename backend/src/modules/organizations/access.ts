import type {
  Permission,
  PrismaClient,
  Role,
} from "../../generated/prisma/client.js";
import { ApiError } from "../../middleware/errors.js";

interface Scope {
  roles?: Role[];
  permission?: Permission;
  allowPending?: boolean;
}

export function denyAccess() {
  return new ApiError(
    403,
    "FORBIDDEN",
    "You do not have permission to perform this action.",
  );
}

export async function organizationAccess(
  database: PrismaClient,
  userId: string,
  organizationId: string,
  scope: Scope = {},
) {
  const membership = await database.membership.findFirst({
    where: {
      userId,
      organizationId,
      suspendedAt: null,
      user: { suspendedAt: null },
      organization: {
        status: scope.allowPending
          ? { in: ["PENDING", "VERIFIED"] }
          : "VERIFIED",
      },
      role: scope.roles ? { in: scope.roles } : undefined,
      grants: scope.permission
        ? { some: { permission: scope.permission } }
        : undefined,
    },
    include: { organization: true, grants: true },
  });
  if (!membership) throw denyAccess();
  return membership;
}
