import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "../generated/prisma/client.js";

export function connectDatabase(connectionString: string) {
  const url = new URL(connectionString);
  const adapter = new PrismaMariaDb({
    host: url.hostname,
    port: Number(url.port || "3306"),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.slice(1)),
    timezone: "+00:00",
    connectTimeout: 2500,
    acquireTimeout: 3000,
    connectionLimit: 8,
    ssl:
      url.searchParams.get("ssl") === "true"
        ? { rejectUnauthorized: true }
        : undefined,
  });
  return new PrismaClient({ adapter });
}
