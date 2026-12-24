import { defineConfig } from "prisma/config";
import { databaseUrl, loadLocalEnv } from "./src/config/database-url.js";

loadLocalEnv();

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations", seed: "tsx prisma/seed.ts" },
  datasource: {
    url: databaseUrl(),
    shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL || undefined,
  },
});
