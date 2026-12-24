import { Router } from "express";
import { z } from "zod";
import { requireBrowserMutation } from "../auth/routes.js";
import { email } from "../auth/schemas.js";
import type { AuthService } from "../auth/service.js";
import { denyAccess } from "./access.js";
import { idSchema, organizationSchema } from "./schemas.js";
import type { createOrganizationService } from "./service.js";

export function organizationRoutes(
  auth: AuthService,
  service: ReturnType<typeof createOrganizationService>,
  origin: string,
) {
  const router = Router();
  const mutation = requireBrowserMutation(origin);
  router.put("/users/me", mutation, async (request, response) => {
    const { user } = await auth.authenticate(request.get("Authorization"));
    const input = z
      .object({
        name: z.string().trim().min(2).max(120),
        phone: z
          .string()
          .trim()
          .min(7)
          .max(32)
          .regex(/^[+\d][\d ()+-]+$/),
      })
      .strict()
      .parse(request.body);
    response.json({
      data: await service.updateUser(user.id, input, String(request.id)),
      requestId: request.id,
    });
  });
  router.get("/organizations/mine", async (request, response) => {
    const { user } = await auth.authenticate(request.get("Authorization"));
    response.json({
      data: await service.listForUser(user.id),
      requestId: request.id,
    });
  });
  router.get("/organizations/pending", async (request, response) => {
    const { user } = await auth.authenticate(request.get("Authorization"));
    if (user.role !== "SUPER_ADMIN") throw denyAccess();
    response.json({
      data: await service.listForReview(),
      requestId: request.id,
    });
  });
  router.get("/organizations/admin", async (request, response) => {
    const { user } = await auth.authenticate(request.get("Authorization"));
    if (user.role !== "SUPER_ADMIN") throw denyAccess();
    response.json({
      data: await service.listForAdmin(),
      requestId: request.id,
    });
  });
  router.post("/organizations", mutation, async (request, response) => {
    const { user } = await auth.authenticate(request.get("Authorization"));
    const data = await service.apply(
      organizationSchema.parse(request.body),
      user.id,
      String(request.id),
    );
    response.status(201).json({ data, requestId: request.id });
  });
  router.post(
    "/organizations/:id/status",
    mutation,
    async (request, response) => {
      const { user } = await auth.authenticate(request.get("Authorization"));
      if (user.role !== "SUPER_ADMIN") throw denyAccess();
      const id = idSchema.parse(request.params.id);
      const { status } = z
        .object({ status: z.enum(["VERIFIED", "SUSPENDED"]) })
        .strict()
        .parse(request.body);
      response.json({
        data: await service.review(id, status, user.id, String(request.id)),
        requestId: request.id,
      });
    },
  );
  router.get("/organizations/:id/staff", async (request, response) => {
    const { user } = await auth.authenticate(request.get("Authorization"));
    const id = idSchema.parse(request.params.id);
    response.json({
      data: await service.listStaff(id, user.id, user.role === "SUPER_ADMIN"),
      requestId: request.id,
    });
  });
  router.post(
    "/organizations/:id/staff",
    mutation,
    async (request, response) => {
      const { user } = await auth.authenticate(request.get("Authorization"));
      const id = idSchema.parse(request.params.id);
      const input = z
        .object({
          email,
          role: z.enum([
            "HOSPITAL_STAFF",
            "BLOOD_BANK_ADMIN",
            "LAB_TECHNICIAN",
          ]),
        })
        .strict()
        .parse(request.body);
      response.status(201).json({
        data: await service.assignStaff(
          id,
          input.email,
          input.role,
          user.id,
          user.role === "SUPER_ADMIN",
          String(request.id),
        ),
        requestId: request.id,
      });
    },
  );
  router.put(
    "/organizations/:id/staff/:memberId/permissions",
    mutation,
    async (request, response) => {
      const { user } = await auth.authenticate(request.get("Authorization"));
      if (user.role !== "SUPER_ADMIN") throw denyAccess();
      const id = idSchema.parse(request.params.id);
      const memberId = idSchema.parse(request.params.memberId);
      const input = z
        .object({
          permission: z.enum([
            "DONOR_SCREEN",
            "LAB_RESULTS",
            "CLINICAL_RELEASE",
            "CLINICAL_ISSUE",
          ]),
          granted: z.boolean(),
        })
        .strict()
        .parse(request.body);
      await service.setGrant(
        id,
        memberId,
        input.permission,
        input.granted,
        user.id,
        String(request.id),
      );
      response.sendStatus(204);
    },
  );
  router.post("/users/:id/suspension", mutation, async (request, response) => {
    const { user } = await auth.authenticate(request.get("Authorization"));
    if (user.role !== "SUPER_ADMIN") throw denyAccess();
    const id = idSchema.parse(request.params.id);
    const { suspended } = z
      .object({ suspended: z.boolean() })
      .strict()
      .parse(request.body);
    await service.setAccountStatus(id, suspended, user.id, String(request.id));
    response.sendStatus(204);
  });
  return router;
}
