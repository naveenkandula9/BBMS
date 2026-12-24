import { randomUUID } from "node:crypto";
import nodemailer from "nodemailer";
import type { Logger } from "pino";
import type { Config } from "../../config/env.js";
import type { PrismaClient } from "../../generated/prisma/client.js";

const ATTEMPTS = 5;

export function notificationWorker(
  database: PrismaClient,
  config: Config,
  logger: Logger,
) {
  const transporter = nodemailer.createTransport({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: config.SMTP_SECURE,
    auth: config.SMTP_USER
      ? { user: config.SMTP_USER, pass: config.SMTP_PASSWORD }
      : undefined,
    connectionTimeout: 5000,
    socketTimeout: 8000,
  });
  return async function deliver() {
    const now = new Date();
    await database.notificationJob.updateMany({
      where: {
        status: "PROCESSING",
        leasedUntil: { lt: now },
        attempts: { gte: ATTEMPTS },
      },
      data: { status: "FAILED", failedAt: now },
    });
    const pending = {
      OR: [
        { status: "WAITING" as const, dueAt: { lte: now } },
        { status: "PROCESSING" as const, leasedUntil: { lt: now } },
      ],
      attempts: { lt: ATTEMPTS },
    };
    const jobs = await database.notificationJob.findMany({
      where: pending,
      take: 25,
      orderBy: { dueAt: "asc" },
      include: {
        notification: {
          include: { user: { include: { notificationPreference: true } } },
        },
      },
    });
    for (const job of jobs) {
      const leaseId = randomUUID();
      const claimed = await database.notificationJob.updateMany({
        where: { notificationId: job.notificationId, ...pending },
        data: {
          status: "PROCESSING",
          leasedUntil: new Date(Date.now() + 120_000),
          leaseId,
          attempts: { increment: 1 },
        },
      });
      if (!claimed.count) continue;
      try {
        const { user, title, message } = job.notification;
        if (
          user.notificationPreference?.email &&
          !user.suspendedAt &&
          user.emailVerifiedAt
        ) {
          await transporter.sendMail({
            from: config.SMTP_FROM,
            to: user.email,
            subject: title,
            text: `${message}\n\nSign in to BBMS to view your notifications.`,
            messageId: `<${job.notificationId}@${new URL(config.APP_ORIGIN).hostname}>`,
          });
        }
        await database.notificationJob.updateMany({
          where: { notificationId: job.notificationId, leaseId },
          data: { status: "SENT", leasedUntil: null, leaseId: null },
        });
      } catch {
        const terminal = job.attempts + 1 >= ATTEMPTS;
        await database.notificationJob.updateMany({
          where: { notificationId: job.notificationId, leaseId },
          data: {
            status: terminal ? "FAILED" : "WAITING",
            failedAt: terminal ? new Date() : null,
            dueAt: new Date(Date.now() + 60_000 * 2 ** job.attempts),
            leaseId: null,
            leasedUntil: null,
          },
        });
        logger.warn(
          { notificationId: job.notificationId, terminal },
          "Notification delivery failed",
        );
      }
    }
  };
}
