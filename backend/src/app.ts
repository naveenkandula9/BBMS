import { randomUUID } from "node:crypto";
import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Router } from "express";
import helmet from "helmet";
import type { Logger } from "pino";
import { pinoHttp } from "pino-http";
import swaggerUi from "swagger-ui-express";
import { apiDocument } from "./config/openapi.js";
import { ApiError, handleError } from "./middleware/errors.js";

interface AppOptions {
  origin: string;
  production?: boolean;
  logger: Logger;
  readiness: () => Promise<unknown>;
  routes?: Router;
}

export function createApp({
  origin,
  production = false,
  logger,
  readiness,
  routes,
}: AppOptions) {
  const app = express();
  app.disable("x-powered-by");
  app.use(
    pinoHttp({
      logger,
      genReqId: (_request, response) => {
        const id = randomUUID();
        response.setHeader("X-Request-ID", id);
        return id;
      },
      wrapSerializers: false,
      serializers: {
        req: (request) => ({ id: request.id, method: request.method }),
        res: (response) => ({ statusCode: response.statusCode }),
      },
    }),
  );
  app.use(
    helmet({
      strictTransportSecurity: production ? undefined : false,
      contentSecurityPolicy: {
        directives: { upgradeInsecureRequests: production ? [] : null },
      },
    }),
  );
  app.use(cors({ origin, credentials: true }));
  app.use(express.json({ limit: "32kb" }));
  app.use(cookieParser());
  app.use("/api/v1", (_request, response, next) => {
    response.setHeader("Cache-Control", "no-store");
    next();
  });

  app.get("/api/v1/health", (request, response) => {
    response.json({ data: { status: "ok" }, requestId: request.id });
  });
  app.get("/api/v1/ready", async (request, response) => {
    try {
      await readiness();
      response.json({ data: { status: "ready" }, requestId: request.id });
    } catch {
      request.log.warn("Database readiness check failed");
      throw new ApiError(
        503,
        "DATABASE_UNAVAILABLE",
        "The database is temporarily unavailable.",
      );
    }
  });

  app.get("/api/v1/openapi.json", (_request, response) =>
    response.json(apiDocument),
  );
  app.use(
    "/api/docs",
    swaggerUi.serve,
    swaggerUi.setup(apiDocument, { swaggerOptions: { validatorUrl: null } }),
  );
  if (routes) app.use("/api/v1", routes);
  app.use((_request, _response, next) =>
    next(
      new ApiError(404, "NOT_FOUND", "The requested resource was not found."),
    ),
  );
  app.use(handleError);
  return app;
}
