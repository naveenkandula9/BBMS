import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { loadEnvFile } from "node:process";

loadEnvFile();
const databaseUrl = new URL("mysql://127.0.0.1:3307/bbms_test");
databaseUrl.username = process.env.MYSQL_USER || "bbms_app";
databaseUrl.password = encodeURIComponent(process.env.MYSQL_PASSWORD || "");
const endToEnd = process.argv.includes("--e2e");
const options = {
  env: {
    ...process.env,
    DATABASE_URL: databaseUrl.href,
    BBMS_TEST_DATABASE_URL: databaseUrl.href,
    NODE_ENV: "test",
    PORT: "5500",
    BBMS_WEB_PORT: "5180",
    APP_ORIGIN: "http://localhost:5180",
  },
  stdio: "inherit",
};

execFileSync(
  "docker",
  [
    "compose",
    "up",
    "-d",
    "--wait",
    "mysql-test",
    ...(endToEnd ? ["mailpit"] : []),
  ],
  options,
);
for (const script of [
  "db:generate",
  "db:migrate",
  ...(endToEnd ? [] : ["test"]),
]) {
  execFileSync(
    process.execPath,
    [process.env.npm_execpath, "run", script],
    options,
  );
}
if (endToEnd) {
  const specs = readdirSync("e2e")
    .filter((file) => file.endsWith(".spec.ts"))
    .sort();
  if (!specs.length) throw new Error("No browser test files found.");
  for (const project of ["desktop", "mobile"])
    for (const spec of specs)
      execFileSync(
        process.execPath,
        [
          process.env.npm_execpath,
          "exec",
          "--",
          "playwright",
          "test",
          `e2e/${spec}`,
          `--project=${project}`,
        ],
        options,
      );
}
