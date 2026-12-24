import { z } from "zod";

export const idSchema = z.uuid();
export const organizationSchema = z
  .object({
    kind: z.enum(["BLOOD_BANK", "HOSPITAL"]),
    name: z.string().trim().min(2).max(140),
    license: z.string().trim().min(2).max(100),
    address: z.string().trim().min(2).max(280),
    city: z.string().trim().min(2).max(100),
    phone: z
      .string()
      .trim()
      .min(7)
      .max(32)
      .regex(/^[+\d][\d ()+-]+$/),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
    openingHours: z.string().trim().max(150).optional(),
  })
  .strict()
  .refine(
    ({ latitude, longitude }) =>
      (latitude === undefined) === (longitude === undefined),
    "Provide both coordinates.",
  );
