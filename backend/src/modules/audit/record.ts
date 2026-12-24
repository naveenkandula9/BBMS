import type { Prisma } from "../../generated/prisma/client.js";

export function recordAudit(
  database: Prisma.TransactionClient,
  data: Prisma.AuditLogUncheckedCreateInput,
) {
  return database.auditLog.create({ data });
}
