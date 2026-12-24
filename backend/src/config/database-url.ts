import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

export function loadLocalEnv() {
  dotenv.config({
    quiet: true,
    path: fileURLToPath(new URL("../../../.env", import.meta.url)),
  });
}

export function databaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  if (env.DATABASE_URL) return env.DATABASE_URL;
  const url = new URL(
    `mysql://${env.MYSQL_HOST || "127.0.0.1"}:${env.MYSQL_PORT || "3306"}`,
  );
  url.username = env.MYSQL_USER || "bbms_app";
  url.password = encodeURIComponent(env.MYSQL_PASSWORD || "");
  url.pathname = env.MYSQL_DATABASE || "bbms";
  return url.href;
}
