import { z } from "zod";

export const bloodGroup = z.enum([
  "A_POS",
  "A_NEG",
  "B_POS",
  "B_NEG",
  "AB_POS",
  "AB_NEG",
  "O_POS",
  "O_NEG",
]);
export const component = z.enum([
  "WHOLE_BLOOD",
  "RED_CELLS",
  "PLASMA",
  "PLATELETS",
  "CRYOPRECIPITATE",
]);
const instant = z.iso
  .datetime({ offset: true })
  .transform((value) => new Date(value));
const future = instant.refine(
  (value) => value > new Date(),
  "Enter a future date and time.",
);
const nowOrEarlier = instant.refine(
  (value) => value <= new Date(),
  "Enter a date and time that has already occurred.",
);
const reason = z.string().trim().min(2).max(240);
const reference = z.string().trim().min(2).max(120);
const notes = z.string().trim().max(500).optional();

export const profileSchema = z
  .object({
    address: z.string().trim().max(280),
    city: z.string().trim().max(100),
    available: z.boolean(),
    contactAllowed: z.boolean(),
  })
  .strict();
export const slotSchema = z
  .object({
    startsAt: future,
    endsAt: future,
    capacity: z.number().int().min(1).max(100),
  })
  .strict()
  .refine(
    ({ startsAt, endsAt }) => endsAt > startsAt,
    "The end time must follow the start time.",
  );
export const screeningSchema = z
  .object({
    outcome: z.enum([
      "ELIGIBLE",
      "TEMPORARILY_DEFERRED",
      "PERMANENTLY_DEFERRED",
    ]),
    reason: z.string().trim().min(2).max(500),
    deferredUntil: future.optional(),
  })
  .strict()
  .refine(
    ({ outcome, deferredUntil }) =>
      (outcome === "TEMPORARILY_DEFERRED") === Boolean(deferredUntil),
    "Enter an end date for a temporary deferral.",
  );
export const collectionSchema = z
  .object({
    collectedAt: nowOrEarlier.optional(),
    location: z.string().trim().min(2).max(140),
    storageLocation: z.string().trim().min(2).max(140),
  })
  .strict();
export const labSchema = z
  .object({
    bloodGroup,
    outcome: z.enum(["CLEARED", "REJECTED"]),
    reference,
    notes,
  })
  .strict();
export const releaseSchema = z
  .object({ reference, expiresAt: future })
  .strict();
export const discardSchema = z.object({ reason }).strict();
export const componentSchema = z
  .object({
    outputs: z
      .array(
        z
          .object({
            component: component.exclude(["WHOLE_BLOOD"]),
            storageLocation: z.string().trim().min(2).max(140),
          })
          .strict(),
      )
      .min(1)
      .max(10),
    reference,
  })
  .strict();
export const requestSchema = z
  .object({
    bankId: z.uuid(),
    patientRef: z.string().trim().min(2).max(100),
    bloodGroup,
    component,
    quantity: z.number().int().min(1).max(100),
    priority: z.enum(["ROUTINE", "URGENT", "EMERGENCY"]),
    requiredAt: future,
    notes,
  })
  .strict();
export const decisionSchema = z
  .object({
    status: z.enum(["UNDER_REVIEW", "APPROVED", "REJECTED", "CANCELLED"]),
    reason: reason.optional(),
  })
  .strict();
export const reserveSchema = z
  .object({ quantity: z.number().int().min(1).max(100) })
  .strict();
export const issueSchema = z
  .object({ crossmatchReference: reference })
  .strict();
export const searchSchema = z.object({
  bloodGroup: bloodGroup.optional(),
  component: component.optional(),
  city: z.string().trim().max(100).optional(),
});
