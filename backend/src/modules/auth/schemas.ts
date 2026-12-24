import { z } from "zod";

export const email = z
  .email()
  .max(254)
  .transform((value) => value.toLowerCase());
export const password = z
  .string()
  .min(12, "Use at least 12 characters.")
  .max(128);
const submittedPassword = z.string().min(1).max(128);
const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export const registerSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    email,
    phone: z
      .string()
      .trim()
      .min(7)
      .max(32)
      .regex(/^[+\d][\d ()+-]+$/),
    accountType: z.enum(["DONOR", "PATIENT"]),
    password,
    consent: z.literal(true),
  })
  .strict();

export const loginSchema = z
  .object({
    email,
    password: submittedPassword,
    remember: z.boolean().default(false),
  })
  .strict();
export const emailSchema = z.object({ email }).strict();
export const verifySchema = z.object({ token }).strict();
export const resetSchema = z.object({ token, password }).strict();
export const changeSchema = z
  .object({ currentPassword: submittedPassword, password })
  .strict();
