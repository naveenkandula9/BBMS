import { createServer } from "node:http";
import { Router } from "express";
import pino from "pino";
import { createApp } from "./app.js";
import { connectDatabase } from "./config/database.js";
import { loadConfig } from "./config/env.js";
import { createAuthMailer } from "./modules/auth/mail.js";
import { authRoutes } from "./modules/auth/routes.js";
import { createAuthService } from "./modules/auth/service.js";
import { organizationRoutes } from "./modules/organizations/routes.js";
import { createOrganizationService } from "./modules/organizations/service.js";
import { operationsRoutes } from "./modules/operations/routes.js";
import { laboratoryRoutes } from "./modules/operations/laboratory-routes.js";
import { reportRoutes } from "./modules/operations/reports.js";
import { communityRoutes } from "./modules/community/routes.js";
import { notificationRoutes } from "./modules/notifications/routes.js";
import { notificationSocket } from "./modules/notifications/realtime.js";
import { sendReminders } from "./modules/notifications/reminders.js";
import { notificationWorker } from "./modules/notifications/worker.js";
import { createInventoryService } from "./modules/operations/inventory.js";
import { createRequestService } from "./modules/operations/requests.js";
import { advancedRoutes } from "./modules/operations/advanced-routes.js";

const config = loadConfig();
const logger = pino({ level: config.LOG_LEVEL });
const database = connectDatabase(config.DATABASE_URL);
const auth = createAuthService(
  database,
  config,
  createAuthMailer(config),
  logger,
);
const routes = Router();
routes.use("/auth", authRoutes(auth, config));
routes.use(
  organizationRoutes(
    auth,
    createOrganizationService(database),
    config.APP_ORIGIN,
  ),
);
routes.use(operationsRoutes(database, auth, config.APP_ORIGIN));
routes.use(laboratoryRoutes(database, auth, config.APP_ORIGIN));
routes.use(reportRoutes(database, auth));
routes.use(communityRoutes(database, auth, config.APP_ORIGIN));
routes.use(notificationRoutes(database, auth, config.APP_ORIGIN));
routes.use(advancedRoutes(database, auth, config.APP_ORIGIN));
const app = createApp({
  origin: config.APP_ORIGIN,
  production: config.NODE_ENV === "production",
  logger,
  readiness: () => database.systemSetting.findFirst({ select: { key: true } }),
  routes,
});
const server = createServer(app);
const sockets = notificationSocket(server, database, auth, config.APP_ORIGIN);
server.listen(config.PORT, config.BIND_ADDRESS, () =>
  logger.info({ port: config.PORT }, "BBMS API listening"),
);
const inventory = createInventoryService(database);
const requests = createRequestService(database);
const notificationJobs = notificationWorker(database, config, logger);
let processing = false;
const jobs = setInterval(async () => {
  if (processing) return;
  processing = true;
  try {
    const outcomes = await Promise.allSettled([
      inventory.expireInventory(),
      requests.expireReservations(),
      sendReminders(database),
      notificationJobs(),
    ]);
    const names = ["inventory", "reservations", "reminders", "notifications"];
    outcomes.forEach((result, index) => {
      if (result.status === "rejected")
        logger.warn(
          {
            job: names[index],
            errorType:
              result.reason instanceof Error
                ? result.reason.name
                : "UnknownError",
          },
          "Background job will be retried",
        );
    });
  } finally {
    processing = false;
  }
}, 30_000);

let shuttingDown = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, "Shutting down");
    clearInterval(jobs);
    sockets.close(async (error?: Error) => {
      await database.$disconnect();
      if (error) process.exitCode = 1;
    });
  });
}
