import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { apiDocument } from "../src/config/openapi.js";

describe("OpenAPI route coverage", () => {
  it("documents every directly registered versioned application route", () => {
    const files = [
      "auth/routes.ts",
      "organizations/routes.ts",
      "operations/routes.ts",
      "operations/laboratory-routes.ts",
      "operations/reports.ts",
      "operations/advanced-routes.ts",
      "community/routes.ts",
      "notifications/routes.ts",
    ];
    const normalize = (value: string) =>
      value.replace(/\{[^}]+\}|:[A-Za-z0-9_]+/g, "{}");
    const documented = new Set(
      Object.entries(apiDocument.paths).flatMap(([path, operations]) =>
        Object.keys(operations).map((method) => `${method} ${normalize(path)}`),
      ),
    );
    const missing: string[] = [];
    for (const file of files) {
      const source = readFileSync(`backend/src/modules/${file}`, "utf8");
      const prefix = file === "auth/routes.ts" ? "/auth" : "";
      const registrations = source.matchAll(
        /router\.(get|post|put|patch|delete)\s*\(\s*["']([^"']+)["']/g,
      );
      for (const [, method, path] of registrations) {
        const route = `${method} ${normalize(`${prefix}${path}`)}`;
        if (!documented.has(route)) missing.push(`${route} (${file})`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("documents the required report filters and download formats", () => {
    const operation = apiDocument.paths[
      "/organizations/{organizationId}/reports/{kind}"
    ]?.get as {
      parameters: { name: string; required: boolean }[];
      responses: { "200": { content: Record<string, unknown> } };
    };
    for (const name of ["from", "to", "format"])
      expect(operation.parameters).toContainEqual(
        expect.objectContaining({ name, required: true }),
      );
    expect(Object.keys(operation.responses["200"].content).sort()).toEqual([
      "application/pdf",
      "text/csv",
    ]);
  });
});
