import { Router } from "express";
import { z } from "zod";
import type { PrismaClient } from "../../generated/prisma/client.js";
import type { AuthService } from "../auth/service.js";
import { requireBrowserMutation } from "../auth/routes.js";

export function notificationRoutes(
  database: PrismaClient,
  auth: AuthService,
  origin: string,
) {
  const router = Router();
  const mutation = requireBrowserMutation(origin);
  router.get("/notifications", async (request, response) => {
    const { user } = await auth.authenticate(request.get("Authorization"));
    const [items, unread, preferences] = await Promise.all([
      database.notification.findMany({
        where: { userId: user.id },
        select: {
          id: true,
          title: true,
          message: true,
          readAt: true,
          createdAt: true,
        },
        take: 100,
        orderBy: { createdAt: "desc" },
      }),
      database.notification.count({ where: { userId: user.id, readAt: null } }),
      database.notificationPreference.findUnique({
        where: { userId: user.id },
      }),
    ]);
    response.json({
      data: { items, unread, email: preferences?.email ?? false },
      requestId: request.id,
    });
  });
  router.post(
    "/notifications/read-all",
    mutation,
    async (request, response) => {
      const { user } = await auth.authenticate(request.get("Authorization"));
      await database.notification.updateMany({
        where: { userId: user.id, readAt: null },
        data: { readAt: new Date() },
      });
      response.sendStatus(204);
    },
  );
  router.post(
    "/notifications/:id/read",
    mutation,
    async (request, response) => {
      const { user } = await auth.authenticate(request.get("Authorization"));
      await database.notification.updateMany({
        where: {
          userId: user.id,
          id: z.uuid().parse(request.params.id),
          readAt: null,
        },
        data: { readAt: new Date() },
      });
      response.sendStatus(204);
    },
  );
  router.put(
    "/notifications/preferences",
    mutation,
    async (request, response) => {
      const { user } = await auth.authenticate(request.get("Authorization"));
      const { email } = z
        .object({ email: z.boolean() })
        .strict()
        .parse(request.body);
      await database.notificationPreference.upsert({
        where: { userId: user.id },
        create: { userId: user.id, email },
        update: { email },
      });
      response.sendStatus(204);
    },
  );
  return router;
}
