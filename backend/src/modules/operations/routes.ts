import { Router, type Request } from "express";
import { z } from "zod";
import type {
  PrismaClient,
  Role,
  Permission,
} from "../../generated/prisma/client.js";
import type { AuthService } from "../auth/service.js";
import { requireBrowserMutation } from "../auth/routes.js";
import { organizationAccess } from "../organizations/access.js";
import { createDonorService } from "./donors.js";
import { createDonorRegistry } from "./donor-registry.js";
import { createReconciliationService } from "./reconciliation.js";
import { createInventoryService } from "./inventory.js";
import { createRequestService } from "./requests.js";
import * as schema from "./schemas.js";

const bankStaff: Role[] = ["BLOOD_BANK_ADMIN", "LAB_TECHNICIAN"];
const bankAdmins: Role[] = ["BLOOD_BANK_ADMIN"];
const hospitalStaff: Role[] = ["HOSPITAL_STAFF"];
const requestStaff: Role[] = [...bankAdmins, ...hospitalStaff];
const uuid = z.uuid();
const unitCode = z.string().regex(/^BB-[A-F0-9]{24}$/);
const statuses = z.enum([
  "QUARANTINED",
  "UNDER_TESTING",
  "AVAILABLE",
  "RESERVED",
  "ISSUED",
  "IN_TRANSIT",
  "RETURNED",
  "RECALLED",
  "EXPIRED",
  "DISCARDED",
]);

export function operationsRoutes(
  database: PrismaClient,
  auth: AuthService,
  origin: string,
) {
  const router = Router();
  const mutation = requireBrowserMutation(origin);
  const donor = createDonorService(database);
  const registry = createDonorRegistry(database);
  const reconciliation = createReconciliationService(database);
  const inventory = createInventoryService(database);
  const requisition = createRequestService(database);

  const session = (request: Request) =>
    auth.authenticate(request.get("Authorization"));
  async function scope(
    request: Request,
    roles: Role[],
    permission?: Permission,
  ) {
    const { user } = await session(request);
    const organizationId = uuid.parse(request.params.organizationId);
    const membership = await organizationAccess(
      database,
      user.id,
      organizationId,
      { roles, permission },
    );
    return {
      actor: { userId: user.id, organizationId, requestId: String(request.id) },
      membership,
    };
  }

  router.get("/blood-banks", async (request, response) => {
    response.json({
      data: await inventory.bankSearch(
        schema.searchSchema.parse(request.query),
      ),
      requestId: request.id,
    });
  });
  router.get(
    "/blood-banks/:organizationId/appointment-slots",
    async (request, response) => {
      response.json({
        data: await donor.availableSlots(
          uuid.parse(request.params.organizationId),
        ),
        requestId: request.id,
      });
    },
  );
  router.get("/donors/me", async (request, response) => {
    const { user } = await session(request);
    response.json({ data: await donor.donor(user.id), requestId: request.id });
  });
  router.put("/donors/me", mutation, async (request, response) => {
    const { user } = await session(request);
    response.json({
      data: await donor.updateProfile(
        user.id,
        schema.profileSchema.parse(request.body),
        String(request.id),
      ),
      requestId: request.id,
    });
  });
  router.get("/appointments/mine", async (request, response) => {
    const { user } = await session(request);
    response.json({
      data: await donor.myAppointments(user.id),
      requestId: request.id,
    });
  });
  router.post("/appointments", mutation, async (request, response) => {
    const { user } = await session(request);
    const { slotId } = z.object({ slotId: uuid }).strict().parse(request.body);
    response.status(201).json({
      data: await donor.manageAppointment(
        user.id,
        String(request.id),
        undefined,
        slotId,
      ),
      requestId: request.id,
    });
  });
  router.post(
    "/appointments/:id/cancel",
    mutation,
    async (request, response) => {
      const { user } = await session(request);
      await donor.manageAppointment(
        user.id,
        String(request.id),
        uuid.parse(request.params.id),
      );
      response.sendStatus(204);
    },
  );
  router.post(
    "/appointments/:id/reschedule",
    mutation,
    async (request, response) => {
      const { user } = await session(request);
      const { slotId } = z
        .object({ slotId: uuid })
        .strict()
        .parse(request.body);
      response.json({
        data: await donor.manageAppointment(
          user.id,
          String(request.id),
          uuid.parse(request.params.id),
          slotId,
        ),
        requestId: request.id,
      });
    },
  );
  router.get("/donations/mine", async (request, response) => {
    const { user } = await session(request);
    response.json({
      data: await donor.donations(user.id),
      requestId: request.id,
    });
  });
  router.get("/donations/:id/certificate", async (request, response) => {
    const { user } = await session(request);
    response.json({
      data: await donor.certificate(user.id, uuid.parse(request.params.id)),
      requestId: request.id,
    });
  });

  router.post(
    "/organizations/:organizationId/appointment-slots",
    mutation,
    async (request, response) => {
      const { actor } = await scope(request, bankAdmins);
      response.status(201).json({
        data: await donor.createSlot(
          actor,
          schema.slotSchema.parse(request.body),
        ),
        requestId: request.id,
      });
    },
  );
  router.get(
    "/organizations/:organizationId/appointments",
    async (request, response) => {
      const { actor } = await scope(request, bankStaff);
      response.json({
        data: await donor.appointments(actor),
        requestId: request.id,
      });
    },
  );
  router.post(
    "/organizations/:organizationId/appointments/:id/screening",
    mutation,
    async (request, response) => {
      const { actor } = await scope(request, bankStaff, "DONOR_SCREEN");
      response.status(201).json({
        data: await donor.screen(
          actor,
          uuid.parse(request.params.id),
          schema.screeningSchema.parse(request.body),
        ),
        requestId: request.id,
      });
    },
  );
  router.post(
    "/organizations/:organizationId/appointments/:id/collect",
    mutation,
    async (request, response) => {
      const { actor } = await scope(request, bankStaff, "DONOR_SCREEN");
      response.status(201).json({
        data: await donor.collect(
          actor,
          uuid.parse(request.params.id),
          schema.collectionSchema.parse(request.body),
        ),
        requestId: request.id,
      });
    },
  );
  router.get(
    "/organizations/:organizationId/inventory",
    async (request, response) => {
      const { actor } = await scope(request, bankStaff);
      const query = z
        .object({
          status: statuses.optional(),
          code: z.string().trim().max(32).optional(),
        })
        .parse(request.query);
      response.json({
        data: await inventory.list(actor, query),
        requestId: request.id,
      });
    },
  );
  router.get(
    "/organizations/:organizationId/blood-units/:code",
    async (request, response) => {
      const { actor, membership } = await scope(request, bankStaff);
      const labGranted = membership.grants.some(
        ({ permission }) => permission === "LAB_RESULTS",
      );
      response.json({
        data: await inventory.detail(
          actor,
          unitCode.parse(request.params.code),
          labGranted,
        ),
        requestId: request.id,
      });
    },
  );
  router.post(
    "/organizations/:organizationId/blood-units/:code/screening-results",
    mutation,
    async (request, response) => {
      const { actor } = await scope(request, bankStaff, "LAB_RESULTS");
      response.status(201).json({
        data: await inventory.lab(
          actor,
          unitCode.parse(request.params.code),
          schema.labSchema.parse(request.body),
        ),
        requestId: request.id,
      });
    },
  );
  router.post(
    "/organizations/:organizationId/blood-units/:code/components",
    mutation,
    async (request, response) => {
      const { actor } = await scope(request, bankStaff, "LAB_RESULTS");
      response.status(201).json({
        data: await inventory.prepare(
          actor,
          unitCode.parse(request.params.code),
          schema.componentSchema.parse(request.body),
        ),
        requestId: request.id,
      });
    },
  );
  router.post(
    "/organizations/:organizationId/blood-units/:code/release",
    mutation,
    async (request, response) => {
      const { actor } = await scope(request, bankStaff, "CLINICAL_RELEASE");
      await inventory.release(
        actor,
        unitCode.parse(request.params.code),
        schema.releaseSchema.parse(request.body),
      );
      response.sendStatus(204);
    },
  );
  router.post(
    "/organizations/:organizationId/blood-units/:code/discard",
    mutation,
    async (request, response) => {
      const { actor } = await scope(request, bankStaff, "LAB_RESULTS");
      const { reason } = schema.discardSchema.parse(request.body);
      await inventory.discard(
        actor,
        unitCode.parse(request.params.code),
        reason,
      );
      response.sendStatus(204);
    },
  );

  router.get(
    "/organizations/:organizationId/blood-requests",
    async (request, response) => {
      const { actor, membership } = await scope(request, requestStaff);
      response.json({
        data: await requisition.list(
          actor,
          membership.role === "HOSPITAL_STAFF" ? "hospital" : "bank",
        ),
        requestId: request.id,
      });
    },
  );
  router.post(
    "/organizations/:organizationId/blood-units/:code/storage",
    mutation,
    async (request, response) => {
      const { actor } = await scope(request, bankAdmins);
      const input = schema.discardSchema
        .extend({ storageLocation: z.string().trim().min(2).max(140) })
        .parse(request.body);
      await inventory.relocate(
        actor,
        unitCode.parse(request.params.code),
        input.storageLocation,
        input.reason,
      );
      response.sendStatus(204);
    },
  );
  router.post(
    "/organizations/:organizationId/blood-requests",
    mutation,
    async (request, response) => {
      const { actor } = await scope(request, hospitalStaff);
      response.status(201).json({
        data: await requisition.create(
          actor,
          schema.requestSchema.parse(request.body),
        ),
        requestId: request.id,
      });
    },
  );
  router.post(
    "/organizations/:organizationId/blood-requests/:id/decision",
    mutation,
    async (request, response) => {
      const { actor, membership } = await scope(request, requestStaff);
      response.json({
        data: await requisition.decision(
          actor,
          uuid.parse(request.params.id),
          membership.role === "HOSPITAL_STAFF" ? "hospital" : "bank",
          schema.decisionSchema.parse(request.body),
        ),
        requestId: request.id,
      });
    },
  );
  router.post(
    "/organizations/:organizationId/blood-requests/:id/reserve",
    mutation,
    async (request, response) => {
      const { actor } = await scope(request, bankAdmins);
      response.json({
        data: await requisition.reserve(
          actor,
          uuid.parse(request.params.id),
          schema.reserveSchema.parse(request.body).quantity,
        ),
        requestId: request.id,
      });
    },
  );
  router.post(
    "/organizations/:organizationId/blood-requests/:id/dispatch",
    mutation,
    async (request, response) => {
      const { actor } = await scope(request, bankAdmins, "CLINICAL_ISSUE");
      response.json({
        data: await requisition.dispatch(
          actor,
          uuid.parse(request.params.id),
          schema.issueSchema.parse(request.body).crossmatchReference,
        ),
        requestId: request.id,
      });
    },
  );
  router.post(
    "/organizations/:organizationId/blood-requests/:id/receipt",
    mutation,
    async (request, response) => {
      const { actor } = await scope(request, hospitalStaff);
      response.json({
        data: await requisition.receive(actor, uuid.parse(request.params.id)),
        requestId: request.id,
      });
    },
  );
  router.get(
    "/organizations/:organizationId/donors",
    async (request, response) => {
      const { actor } = await scope(request, bankAdmins);
      const { search, page, ...filters } = z
        .object({
          search: z.string().trim().max(120).default(""),
          page: z.coerce.number().int().min(1).max(1000).default(1),
          bloodGroup: schema.bloodGroup.optional(),
          city: z.string().trim().max(100).optional(),
          available: z
            .enum(["true", "false"])
            .transform((value) => value === "true")
            .optional(),
          sort: z.enum(["name", "city", "recent"]).optional(),
        })
        .parse(request.query);
      response.json({
        data: await donor.directory(actor, search, page, filters),
        requestId: request.id,
      });
    },
  );
  router.get(
    "/organizations/:organizationId/rare-donors",
    async (request, response) => {
      const { actor } = await scope(request, bankAdmins, "DONOR_SCREEN");
      const filters = z
        .object({
          bloodGroup: schema.bloodGroup.optional(),
          city: z.string().trim().max(100).optional(),
          search: z.string().trim().max(120).optional(),
          available: z
            .enum(["true", "false"])
            .transform((value) => value === "true")
            .optional(),
          eligible: z
            .enum(["true", "false"])
            .transform((value) => value === "true")
            .optional(),
          page: z.coerce.number().int().min(1).max(1000).default(1),
        })
        .parse(request.query);
      response.json({
        data: await registry.list(actor, filters),
        requestId: request.id,
      });
    },
  );
  router.get(
    "/organizations/:organizationId/donor-duplicates",
    async (request, response) => {
      const { actor } = await scope(request, bankAdmins);
      const { page } = z
        .object({ page: z.coerce.number().int().min(1).max(1000).default(1) })
        .parse(request.query);
      response.json({
        data: await registry.duplicateCandidates(actor, page),
        requestId: request.id,
      });
    },
  );
  router.post(
    "/organizations/:organizationId/donor-duplicates/review",
    mutation,
    async (request, response) => {
      const { actor } = await scope(request, bankAdmins);
      const input = z
        .object({
          firstId: uuid,
          secondId: uuid,
          decision: z.enum(["POTENTIAL_DUPLICATE", "DISTINCT"]),
          reason: z.string().trim().min(2).max(240),
        })
        .strict()
        .parse(request.body);
      await registry.reviewDuplicate(
        actor,
        input.firstId,
        input.secondId,
        input.decision,
        input.reason,
      );
      response.sendStatus(204);
    },
  );
  router.post(
    "/organizations/:organizationId/rare-donors/:id/classifications",
    mutation,
    async (request, response) => {
      const { actor } = await scope(request, bankAdmins, "DONOR_SCREEN");
      const input = z
        .object({
          classification: z.string().trim().min(2).max(120),
          reference: z.string().trim().min(2).max(120),
          active: z.boolean(),
        })
        .strict()
        .parse(request.body);
      response.status(201).json({
        data: await registry.classify(
          actor,
          uuid.parse(request.params.id),
          input,
        ),
        requestId: request.id,
      });
    },
  );
  router.post(
    "/organizations/:organizationId/rare-donors/:id/notify",
    mutation,
    async (request, response) => {
      const { actor } = await scope(request, bankAdmins, "DONOR_SCREEN");
      await registry.notifyDonor(actor, uuid.parse(request.params.id));
      response.sendStatus(204);
    },
  );
  router.get(
    "/organizations/:organizationId/inventory-checks",
    async (request, response) => {
      const { actor } = await scope(request, bankAdmins);
      response.json({
        data: await reconciliation.list(actor),
        requestId: request.id,
      });
    },
  );
  router.post(
    "/organizations/:organizationId/inventory-checks",
    mutation,
    async (request, response) => {
      const { actor } = await scope(request, bankAdmins);
      const input = z
        .object({
          code: unitCode,
          observedPresent: z.boolean(),
          reason: z.string().trim().min(2).max(240),
        })
        .strict()
        .parse(request.body);
      response.status(201).json({
        data: await reconciliation.check(
          actor,
          input.code,
          input.observedPresent,
          input.reason,
        ),
        requestId: request.id,
      });
    },
  );
  router.post(
    "/organizations/:organizationId/inventory-checks/:id/review",
    mutation,
    async (request, response) => {
      const { actor } = await scope(request, bankAdmins, "CLINICAL_RELEASE");
      const input = z
        .object({
          approve: z.boolean(),
          reason: z.string().trim().min(2).max(240),
        })
        .strict()
        .parse(request.body);
      response.json({
        data: await reconciliation.review(
          actor,
          uuid.parse(request.params.id),
          input.approve,
          input.reason,
        ),
        requestId: request.id,
      });
    },
  );
  router.get("/donors/me/summary", async (request, response) => {
    const { user } = await session(request);
    response.json({
      data: await donor.summary(user.id),
      requestId: request.id,
    });
  });
  return router;
}
