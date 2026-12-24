import pino from "pino";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";

const options = {
  origin: "http://localhost:5173",
  logger: pino({ level: "silent" }),
};

describe("foundation endpoints", () => {
  it("reports liveness independently from database readiness", async () => {
    const readiness = vi
      .fn()
      .mockRejectedValue(new Error("Database unavailable"));
    const app = createApp({ ...options, readiness });
    const live = await request(app).get("/api/v1/health").expect(200);
    expect(live.body.data.status).toBe("ok");
    expect(live.body.requestId).toEqual(live.headers["x-request-id"]);
    expect(readiness).not.toHaveBeenCalled();
    const ready = await request(app).get("/api/v1/ready").expect(503);
    expect(ready.body.error.code).toBe("DATABASE_UNAVAILABLE");
  });

  it("publishes readiness and the OpenAPI document", async () => {
    const app = createApp({ ...options, readiness: async () => null });
    await request(app).get("/api/v1/ready").expect(200);
    const spec = await request(app).get("/api/v1/openapi.json").expect(200);
    expect(spec.body.paths["/ready"].get.responses["503"]).toBeDefined();
  });
});
