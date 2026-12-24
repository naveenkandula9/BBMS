import { Router, type Request } from "express";
import { z } from "zod";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { requireBrowserMutation } from "../auth/routes.js";
import type { AuthService } from "../auth/service.js";
import { organizationAccess } from "../organizations/access.js";
import { createLaboratoryService } from "./laboratory.js";

const code = z.string().regex(/^BB-[A-F0-9]{24}$/);
const review = z
  .object({
    outcome: z.enum(["ACCEPTED", "REJECTED"]),
    reference: z.string().trim().min(2).max(120),
    notes: z.string().trim().max(500).optional(),
  })
  .strict();
const quality = review.extend({ checkName: z.string().trim().min(2).max(120) });

export function laboratoryRoutes(
  database: PrismaClient,
  auth: AuthService,
  origin: string,
) {
  const router = Router();
  const service = createLaboratoryService(database);
  const mutation = requireBrowserMutation(origin);
  async function scope(request: Request) {
    const { user } = await auth.authenticate(request.get("Authorization"));
    const organizationId = z.uuid().parse(request.params.organizationId);
    await organizationAccess(database, user.id, organizationId, {
      roles: ["LAB_TECHNICIAN", "BLOOD_BANK_ADMIN"],
      permission: "LAB_RESULTS",
    });
    return { userId: user.id, organizationId, requestId: String(request.id) };
  }
  const qualityPath =
    "/organizations/:organizationId/blood-units/:code/quality-control";
  router.get(qualityPath, async (request, response) => {
    const actor = await scope(request);
    response.json({
      data: await service.qualityHistory(
        actor,
        code.parse(request.params.code),
      ),
      requestId: request.id,
    });
  });
  router.post(qualityPath, mutation, async (request, response) => {
    const actor = await scope(request);
    const data = await service.recordQuality(
      actor,
      code.parse(request.params.code),
      quality.parse(request.body),
    );
    response.status(201).json({ data, requestId: request.id });
  });
  const path = "/organizations/:organizationId/laboratory/crossmatches";
  router.get(path, async (request, response) => {
    const actor = await scope(request);
    response.json({
      data: await service.crossmatchQueue(actor),
      requestId: request.id,
    });
  });
  router.get(`${path}/:id`, async (request, response) => {
    const actor = await scope(request);
    response.json({
      data: await service.crossmatchHistory(
        actor,
        z.uuid().parse(request.params.id),
      ),
      requestId: request.id,
    });
  });
  router.post(`${path}/:id`, mutation, async (request, response) => {
    const actor = await scope(request);
    const data = await service.recordCrossmatch(
      actor,
      z.uuid().parse(request.params.id),
      review.parse(request.body),
    );
    response.status(201).json({ data, requestId: request.id });
  });
  return router;
}
