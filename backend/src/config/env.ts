import { z } from "zod";
import { databaseUrl, loadLocalEnv } from "./database-url.js";

const port = z.coerce.number().int().min(1).max(65535);
const configSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: port.default(5000),
  BIND_ADDRESS: z.enum(["127.0.0.1", "0.0.0.0"]).default("127.0.0.1"),
  APP_ORIGIN: z
    .url()
    .default("http://localhost:5173")
    .transform((value) => new URL(value).origin),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  DATABASE_URL: z.url({ protocol: /^mysql$/ }).refine((value) => {
    const url = new URL(value);
    return Boolean(url.username && url.password && url.pathname.length > 1);
  }, "Provide a MySQL user, password and database"),
  JWT_SECRET: z.string().min(32),
  SMTP_HOST: z.string().default("127.0.0.1"),
  SMTP_PORT: port.default(1025),
  SMTP_FROM: z.string().min(1).default("BBMS <no-reply@bbms.test>"),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_SECURE: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
});

export type Config = z.infer<typeof configSchema>;

export function loadConfig(): Config {
  loadLocalEnv();
  const result = configSchema.safeParse({
    ...process.env,
    DATABASE_URL: databaseUrl(),
  });
  if (!result.success) {
    throw new Error(
      `Invalid environment configuration for ${result.error.issues.map((issue) => issue.path.join(".")).join(", ")}`,
    );
  }
  if (
    result.data.NODE_ENV === "production" &&
    !result.data.APP_ORIGIN.startsWith("https://")
  ) {
    throw new Error("Production APP_ORIGIN must use HTTPS");
  }
  return result.data;
}
