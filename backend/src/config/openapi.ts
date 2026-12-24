import { z } from "zod";
import {
  changeSchema,
  emailSchema,
  loginSchema,
  registerSchema,
  resetSchema,
  verifySchema,
} from "../modules/auth/schemas.js";
import * as operations from "../modules/operations/schemas.js";
import { organizationSchema } from "../modules/organizations/schemas.js";

type Method = "get" | "post" | "put";
type Operation = Record<string, unknown>;
const paths: Record<string, Record<string, Operation>> = {};

function endpoint(
  method: Method,
  path: string,
  summary: string,
  options: {
    secure?: boolean;
    schema?: z.ZodType;
    status?: number;
    alias?: string;
    query?: Operation[];
    responseContent?: Operation;
    description?: string;
  } = {},
) {
  const {
    secure = false,
    schema,
    status = 200,
    alias,
    query = [],
    responseContent,
    description,
  } = options;
  const parameters: Operation[] = [...path.matchAll(/\{(\w+)\}/g)].map(
    (match) => ({
      name: match[1],
      in: "path",
      required: true,
      schema: { type: "string" },
    }),
  );
  parameters.push(...query);
  if (method !== "get")
    parameters.push({
      name: "X-BBMS-Request",
      in: "header",
      required: true,
      schema: { type: "string", default: "1" },
    });
  const contract = (paths[path] ??= {});
  contract[method] = {
    summary,
    ...(description ? { description } : {}),
    tags: [alias ?? path.split("/")[1]],
    ...(secure ? { security: [{ accessToken: [] }] } : {}),
    parameters,
    ...(schema
      ? {
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: z.toJSONSchema(schema, {
                  io: "input",
                  unrepresentable: "any",
                }),
              },
            },
          },
        }
      : {}),
    responses: {
      [status]: {
        description:
          status === 204 ? "Action completed" : "Successful response",
        ...(responseContent ? { content: responseContent } : {}),
      },
      ...(path === "/ready"
        ? { 503: { description: "Database or schema unavailable" } }
        : {}),
      ...(secure
        ? {
            401: { description: "Authentication required" },
            403: { description: "Permission denied" },
          }
        : {}),
      ...(method !== "get"
        ? {
            409: { description: "Current state does not permit the action" },
            422: { description: "Invalid input" },
          }
        : query.length
          ? { 422: { description: "Invalid query parameters" } }
          : {}),
    },
  };
}

endpoint("get", "/health", "Check API liveness");
endpoint("get", "/ready", "Check database and migration readiness");
endpoint("post", "/auth/register", "Register a donor or public user", {
  schema: registerSchema,
  status: 202,
});
endpoint("post", "/auth/login", "Sign in", { schema: loginSchema });
endpoint(
  "post",
  "/auth/refresh",
  "Rotate the refresh cookie and obtain a new access token",
);
endpoint("post", "/auth/logout", "Revoke the current browser session", {
  status: 204,
});
endpoint("get", "/auth/me", "Get the current user", { secure: true });
endpoint(
  "post",
  "/auth/resend-verification",
  "Request an email verification link",
  { schema: emailSchema, status: 202 },
);
endpoint("post", "/auth/verify-email", "Verify an email address", {
  schema: verifySchema,
  status: 204,
});
endpoint("post", "/auth/forgot-password", "Request a password reset link", {
  schema: emailSchema,
  status: 202,
});
endpoint(
  "post",
  "/auth/reset-password",
  "Reset a password and revoke sessions",
  { schema: resetSchema, status: 204 },
);
endpoint(
  "post",
  "/auth/change-password",
  "Change the authenticated user password",
  { schema: changeSchema, status: 204, secure: true },
);
endpoint("post", "/organizations", "Apply to verify an organization", {
  schema: organizationSchema,
  status: 201,
  secure: true,
});
endpoint(
  "get",
  "/organizations/mine",
  "List the current account organization memberships",
  { secure: true },
);
endpoint("get", "/organizations/pending", "List organization applications", {
  secure: true,
});
endpoint(
  "get",
  "/organizations/admin",
  "List organizations for platform administration",
  { secure: true },
);
endpoint(
  "post",
  "/organizations/{id}/status",
  "Verify or suspend an organization",
  {
    schema: z.object({ status: z.enum(["VERIFIED", "SUSPENDED"]) }),
    secure: true,
  },
);
endpoint("get", "/organizations/{id}/staff", "List staff for an organization", {
  secure: true,
});
endpoint(
  "post",
  "/organizations/{id}/staff",
  "Assign verified staff to an organization",
  {
    schema: z.object({
      email: z.email(),
      role: z.enum(["HOSPITAL_STAFF", "BLOOD_BANK_ADMIN", "LAB_TECHNICIAN"]),
    }),
    status: 201,
    secure: true,
  },
);
endpoint(
  "put",
  "/organizations/{id}/staff/{memberId}/permissions",
  "Grant or revoke a clinical or laboratory permission",
  {
    schema: z.object({
      granted: z.boolean(),
      permission: z.enum([
        "DONOR_SCREEN",
        "LAB_RESULTS",
        "CLINICAL_RELEASE",
        "CLINICAL_ISSUE",
      ]),
    }),
    status: 204,
    secure: true,
  },
);
endpoint(
  "get",
  "/blood-banks",
  "Find verified blood banks and aggregate availability",
);
endpoint(
  "get",
  "/blood-banks/{organizationId}/appointment-slots",
  "List open appointment slots",
);
endpoint("get", "/donors/me", "Get the current donor profile", {
  secure: true,
});
endpoint(
  "put",
  "/donors/me",
  "Save the donor profile and notification consent",
  { schema: operations.profileSchema, secure: true },
);
endpoint("get", "/appointments/mine", "List the current donor appointments", {
  secure: true,
});
endpoint("post", "/appointments", "Book a donation appointment", {
  schema: z.object({ slotId: z.uuid() }),
  secure: true,
  status: 201,
});
endpoint("post", "/appointments/{id}/cancel", "Cancel an appointment", {
  secure: true,
  status: 204,
});
endpoint(
  "post",
  "/appointments/{id}/reschedule",
  "Reschedule an appointment atomically",
  { schema: z.object({ slotId: z.uuid() }), secure: true },
);
endpoint("get", "/donations/mine", "List donor collection history", {
  secure: true,
});
endpoint("get", "/camps", "List public donation camps");
endpoint("get", "/notifications", "List the current user notifications", {
  secure: true,
});
endpoint("get", "/audit-logs", "List authorized audit records", {
  secure: true,
});

const prefix = "/organizations/{organizationId}";
endpoint(
  "get",
  `${prefix}/rare-donors`,
  "List staff-approved rare donor classifications",
  { secure: true },
);
endpoint(
  "post",
  `${prefix}/rare-donors/{id}/classifications`,
  "Record an approved classification",
  {
    secure: true,
    schema: z
      .object({
        classification: z.string().trim().min(2).max(120),
        reference: z.string().trim().min(2).max(120),
        active: z.boolean(),
      })
      .strict(),
    status: 201,
  },
);
endpoint(
  "post",
  `${prefix}/rare-donors/{id}/notify`,
  "Notify an available consenting donor",
  { secure: true, status: 204 },
);
endpoint(
  "get",
  `${prefix}/donor-duplicates`,
  "List potential duplicate donor records",
  {
    secure: true,
    query: [
      {
        name: "page",
        in: "query",
        required: false,
        schema: { type: "integer", minimum: 1, maximum: 1000, default: 1 },
        description: "Page of up to 100 matching donor pairs.",
      },
    ],
  },
);
endpoint(
  "post",
  `${prefix}/donor-duplicates/review`,
  "Record a manual duplicate review",
  {
    secure: true,
    schema: z
      .object({
        firstId: z.uuid(),
        secondId: z.uuid(),
        decision: z.enum(["POTENTIAL_DUPLICATE", "DISTINCT"]),
        reason: z.string().trim().min(2).max(240),
      })
      .strict(),
    status: 204,
  },
);
endpoint(
  "get",
  `${prefix}/inventory-checks`,
  "List inventory verification history",
  { secure: true },
);
endpoint(
  "post",
  `${prefix}/inventory-checks`,
  "Record a physical stock check",
  {
    secure: true,
    schema: z
      .object({
        code: z.string().regex(/^BB-[A-F0-9]{24}$/),
        observedPresent: z.boolean(),
        reason: z.string().trim().min(2).max(240),
      })
      .strict(),
    status: 201,
  },
);
endpoint(
  "post",
  `${prefix}/inventory-checks/{id}/review`,
  "Approve or reject an adjustment request",
  {
    secure: true,
    schema: z
      .object({
        approve: z.boolean(),
        reason: z.string().trim().min(2).max(240),
      })
      .strict(),
  },
);
endpoint("get", `${prefix}/reports/{kind}`, "Download an authorized report", {
  secure: true,
  description:
    "Kinds: inventory, donors, donations, requests, camps, wastage, performance, movements, laboratory, reconciliation. Inventory is a current snapshot and does not apply the required date range. Other report types use the supplied UTC date range. Laboratory reports require LAB_RESULTS authorization; other reports require a blood bank administrator.",
  query: [
    {
      name: "from",
      in: "query",
      required: true,
      schema: { type: "string", format: "date" },
    },
    {
      name: "to",
      in: "query",
      required: true,
      schema: { type: "string", format: "date" },
    },
    {
      name: "format",
      in: "query",
      required: true,
      schema: { type: "string", enum: ["csv", "pdf"] },
    },
  ],
  responseContent: {
    "text/csv": { schema: { type: "string" } },
    "application/pdf": { schema: { type: "string", format: "binary" } },
  },
});
const laboratoryReview = z
  .object({
    outcome: z.enum(["ACCEPTED", "REJECTED"]),
    reference: z.string().trim().min(2).max(120),
    notes: z.string().trim().max(500).optional(),
  })
  .strict();
endpoint(
  "get",
  `${prefix}/blood-units/{code}/quality-control`,
  "List quality control history",
  { secure: true },
);
endpoint(
  "post",
  `${prefix}/blood-units/{code}/quality-control`,
  "Record quality control",
  {
    secure: true,
    schema: laboratoryReview.extend({
      checkName: z.string().trim().min(2).max(120),
    }),
    status: 201,
  },
);
endpoint(
  "get",
  `${prefix}/laboratory/crossmatches`,
  "List reservations for laboratory review",
  { secure: true },
);
endpoint(
  "get",
  `${prefix}/laboratory/crossmatches/{id}`,
  "List crossmatch history",
  { secure: true },
);
endpoint(
  "post",
  `${prefix}/laboratory/crossmatches/{id}`,
  "Record crossmatch decision",
  { secure: true, schema: laboratoryReview, status: 201 },
);
for (const [method, suffix, title, schema, status] of [
  ["get", "/appointments", "List bank appointments"],
  [
    "post",
    "/appointment-slots",
    "Publish an appointment slot",
    operations.slotSchema,
    201,
  ],
  [
    "post",
    "/appointments/{id}/screening",
    "Record a qualified staff eligibility assessment",
    operations.screeningSchema,
    201,
  ],
  [
    "post",
    "/appointments/{id}/collect",
    "Record a donation and quarantine its unit",
    operations.collectionSchema,
    201,
  ],
  ["get", "/inventory", "List bank inventory"],
  ["get", "/blood-units/{code}", "View permitted unit traceability"],
  [
    "post",
    "/blood-units/{code}/screening-results",
    "Record a laboratory result",
    operations.labSchema,
    201,
  ],
  [
    "post",
    "/blood-units/{code}/components",
    "Prepare components from a source unit",
    operations.componentSchema,
    201,
  ],
  [
    "post",
    "/blood-units/{code}/release",
    "Record authorization and release a unit",
    operations.releaseSchema,
    204,
  ],
  [
    "post",
    "/blood-units/{code}/discard",
    "Record unit disposal",
    operations.discardSchema,
    204,
  ],
  [
    "post",
    "/blood-units/{unitCode}/recall",
    "Record unit recall",
    operations.discardSchema,
    204,
  ],
  ["get", "/blood-requests", "List organization requisitions"],
  [
    "post",
    "/blood-requests",
    "Submit a hospital requisition",
    operations.requestSchema,
    201,
  ],
  [
    "post",
    "/blood-requests/{id}/decision",
    "Record a requisition disposition",
    operations.decisionSchema,
  ],
  [
    "post",
    "/blood-requests/{id}/reserve",
    "Reserve individual released units",
    operations.reserveSchema,
  ],
  [
    "post",
    "/blood-requests/{id}/dispatch",
    "Authorize issue and record dispatch",
    operations.issueSchema,
  ],
  ["post", "/blood-requests/{id}/receipt", "Confirm hospital receipt"],
  ["get", "/camps", "List organization camps and attendance"],
  ["get", "/enquiries", "List public enquiries addressed to the bank"],
  ["get", "/transfers", "List sending and receiving bank transfers"],
  ["get", "/returns", "List returns for the current organization"],
  ["get", "/cold-chain", "List temperature readings"],
  ["get", "/analytics", "Get organization statistics and forecast estimates"],
] as const) {
  endpoint(method, `${prefix}${suffix}`, title, {
    secure: true,
    schema,
    status,
    alias: suffix.split("/")[1],
  });
}

// Additional action endpoints are documented explicitly because they do not
// fit the common inventory and requisition routes above.
const shortReason = z.string().trim().min(2).max(240);
const storageName = z.string().trim().min(2).max(140);
const unitIdentifier = z.string().regex(/^BB-[A-F0-9]{24}$/);
const identifier = z.uuid();
const instant = z.iso.datetime({ offset: true });
const campInput = z
  .object({
    name: z.string().trim().min(2).max(140),
    organizer: z.string().trim().min(2).max(140),
    venue: z.string().trim().min(2).max(200),
    city: z.string().trim().min(2).max(100),
    startsAt: instant,
    endsAt: instant,
    capacity: z.number().int().min(1).max(1000),
  })
  .strict();

for (const [method, path, title, schema, status] of [
  ["get", "/camps/registrations/mine", "List my camp registrations"],
  [
    "post",
    "/camps/{campId}/register",
    "Register for a donation camp",
    undefined,
    204,
  ],
  [
    "post",
    "/camps/{campId}/cancel",
    "Cancel my camp registration",
    undefined,
    204,
  ],
  ["post", `${prefix}/camps`, "Create a donation camp", campInput, 201],
  [
    "post",
    `${prefix}/camps/{campId}/attendance`,
    "Record camp attendance",
    z.object({ donorId: identifier }).strict(),
    204,
  ],
  [
    "post",
    `${prefix}/camps/{campId}/cancel`,
    "Cancel a donation camp",
    undefined,
    204,
  ],
  [
    "post",
    "/enquiries",
    "Submit a public blood enquiry",
    z
      .object({
        organizationId: identifier,
        bloodGroup: operations.bloodGroup,
        component: operations.component,
        urgent: z.boolean(),
      })
      .strict(),
    201,
  ],
  ["get", "/enquiries/mine", "List my blood enquiries"],
  [
    "post",
    `${prefix}/enquiries/{enquiryId}/respond`,
    "Respond to a blood enquiry",
    z
      .object({
        response: z.string().trim().min(2).max(500),
        close: z.boolean(),
      })
      .strict(),
    204,
  ],
  [
    "post",
    "/notifications/read-all",
    "Mark my notifications as read",
    undefined,
    204,
  ],
  [
    "post",
    "/notifications/{id}/read",
    "Mark my notification as read",
    undefined,
    204,
  ],
  [
    "put",
    "/notifications/preferences",
    "Update notification preferences",
    z.object({ email: z.boolean() }).strict(),
    204,
  ],
  [
    "post",
    `${prefix}/transfers`,
    "Request an inter-bank transfer",
    z.object({ code: unitIdentifier, targetId: identifier }).strict(),
    201,
  ],
  [
    "post",
    `${prefix}/transfers/{id}/{action}`,
    "Approve, reject, dispatch, receive or return a transfer",
    z.object({ storageLocation: storageName.optional() }).strict(),
  ],
  [
    "post",
    `${prefix}/blood-requests/{id}/returns`,
    "Request return of an issued unit",
    z.object({ code: unitIdentifier, reason: shortReason }).strict(),
    201,
  ],
  [
    "post",
    `${prefix}/returns/{id}/decision`,
    "Record a return decision",
    z.object({ status: z.enum(["APPROVED", "REJECTED", "RECEIVED"]) }).strict(),
  ],
  [
    "post",
    `${prefix}/cold-chain/limits`,
    "Record approved cold-chain limits",
    z
      .object({
        storage: storageName,
        minimum: z.number().min(-300).max(300),
        maximum: z.number().min(-300).max(300),
        reference: z.string().trim().min(2).max(120),
      })
      .strict(),
    201,
  ],
  [
    "post",
    `${prefix}/cold-chain/readings`,
    "Record a storage temperature",
    z
      .object({ storage: storageName, celsius: z.number().min(-300).max(300) })
      .strict(),
    201,
  ],
  ["get", "/analytics/platform", "Get platform-wide statistics"],
  ["get", "/settings", "Get platform settings"],
  [
    "put",
    "/settings",
    "Update platform settings",
    z
      .object({
        reservationMinutes: z.number().int().min(1).max(1440),
        lowStockThreshold: z.number().int().min(0).max(1000),
      })
      .strict(),
  ],
  [
    "post",
    `${prefix}/enquiries/{id}/notify-donors`,
    "Notify eligible consenting donors about an enquiry",
  ],
  ["get", "/donations/{id}/certificate", "Get my donation certificate data"],
  [
    "post",
    `${prefix}/blood-units/{code}/storage`,
    "Record a unit storage change",
    operations.discardSchema.extend({ storageLocation: storageName }),
    204,
  ],
  ["get", `${prefix}/donors`, "Search organization donors"],
  ["get", "/donors/me/summary", "Get my donor overview"],
  [
    "put",
    "/users/me",
    "Update my profile",
    z
      .object({
        name: z.string().trim().min(2).max(120),
        phone: z
          .string()
          .trim()
          .min(7)
          .max(32)
          .regex(/^[+\d][\d ()+-]+$/),
      })
      .strict(),
  ],
  [
    "post",
    "/users/{id}/suspension",
    "Suspend or restore an account",
    z.object({ suspended: z.boolean() }).strict(),
    204,
  ],
] as const) {
  endpoint(method, path, title, { secure: true, schema, status });
}

export const apiDocument = {
  openapi: "3.1.0",
  info: { title: "BBMS API", version: "0.1.0" },
  servers: [{ url: "/api/v1" }],
  components: {
    securitySchemes: {
      accessToken: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
    },
  },
  paths,
};
