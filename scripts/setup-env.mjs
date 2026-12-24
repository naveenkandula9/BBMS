import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const envFile = new URL("../.env", import.meta.url);
let settings = await readFile(
  new URL("../.env.example", import.meta.url),
  "utf8",
);
for (const key of ["MYSQL_PASSWORD", "MYSQL_ROOT_PASSWORD", "JWT_SECRET"]) {
  settings = settings.replace(
    `${key}=`,
    `${key}=${randomBytes(32).toString("hex")}`,
  );
}
try {
  await writeFile(envFile, settings, { flag: "wx", mode: 0o600 });
  console.log("Created .env with local development secrets.");
} catch (error) {
  if (error.code !== "EEXIST") throw error;
  console.log("Using existing .env.");
}
