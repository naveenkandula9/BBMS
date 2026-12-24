import { randomUUID } from "node:crypto";
import { inflateSync } from "node:zlib";
import pino from "pino";
import request from "supertest";
import { Router } from "express";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { connectDatabase } from "../src/config/database.js";
import { loadConfig } from "../src/config/env.js";
import { authRoutes } from "../src/modules/auth/routes.js";
import {
  createAuthService,
  hashPassword,
} from "../src/modules/auth/service.js";
import { createDonorService } from "../src/modules/operations/donors.js";
import { createDonorRegistry } from "../src/modules/operations/donor-registry.js";
import { createCustodyService } from "../src/modules/operations/custody.js";
import { createInventoryService } from "../src/modules/operations/inventory.js";
import { createRequestService } from "../src/modules/operations/requests.js";
import { operationsRoutes } from "../src/modules/operations/routes.js";
import { laboratoryRoutes } from "../src/modules/operations/laboratory-routes.js";
import { createLaboratoryService } from "../src/modules/operations/laboratory.js";
import { reportRoutes } from "../src/modules/operations/reports.js";
import { createReconciliationService } from "../src/modules/operations/reconciliation.js";
import { advancedRoutes } from "../src/modules/operations/advanced-routes.js";
import { communityRoutes } from "../src/modules/community/routes.js";
import { notificationRoutes } from "../src/modules/notifications/routes.js";
import { notificationWorker } from "../src/modules/notifications/worker.js";
import { notify } from "../src/modules/notifications/service.js";
import { publicCode } from "../src/modules/operations/shared.js";

const url = process.env.BBMS_TEST_DATABASE_URL;

function pdfContentStreams(pdf: Buffer) {
  const source = pdf.toString("latin1");
  return [...source.matchAll(/stream\r?\n/g)].flatMap((match) => {
    const start = match.index + match[0].length;
    const end = source.indexOf("endstream", start);
    if (end < 0) return [];
    try {
      const stream = inflateSync(pdf.subarray(start, end)).toString("latin1");
      return [
        [...stream.matchAll(/<([0-9a-fA-F]+)>/g)]
          .map((entry) => Buffer.from(entry[1] ?? "", "hex").toString("latin1"))
          .join(""),
      ];
    } catch {
      return [];
    }
  });
}

describe.skipIf(!url)("BBMS workflows against dedicated MySQL", () => {
  if (!url) return;
  const parsed = new URL(url);
  if (
    parsed.pathname !== "/bbms_test" ||
    parsed.port !== "3307" ||
    parsed.hostname !== "127.0.0.1"
  )
    throw new Error("Use the isolated Compose test database.");
  const database = connectDatabase(url);
  const config = loadConfig();
  const logger = pino({ level: "silent" });
  const sent = new Map<string, string>();
  const auth = createAuthService(
    database,
    config,
    async (email, purpose, token) => {
      sent.set(`${email}/${purpose}`, token);
    },
    logger,
  );
  const routes = Router();
  routes.use("/auth", authRoutes(auth, config));
  routes.use(operationsRoutes(database, auth, config.APP_ORIGIN));
  routes.use(laboratoryRoutes(database, auth, config.APP_ORIGIN));
  routes.use(reportRoutes(database, auth));
  routes.use(advancedRoutes(database, auth, config.APP_ORIGIN));
  routes.use(communityRoutes(database, auth, config.APP_ORIGIN));
  routes.use(notificationRoutes(database, auth, config.APP_ORIGIN));
  const app = createApp({
    origin: config.APP_ORIGIN,
    logger,
    routes,
    readiness: async () => database.systemSetting.findFirst(),
  });
  const password = "Only for isolated test 98!";
  const write = (path: string) =>
    request(app)
      .post(`/api/v1${path}`)
      .set("Origin", config.APP_ORIGIN)
      .set("X-BBMS-Request", "1");
  const id = randomUUID();
  const now = () => new Date();
  const later = (minutes: number) => new Date(Date.now() + minutes * 60_000);

  afterAll(() => database.$disconnect());

  it("verifies an account, rotates refresh credentials and invalidates sessions after a reset", async () => {
    const email = `${id}@bbms.test`;
    await request(app)
      .post("/api/v1/auth/login")
      .send({ email, password })
      .expect(403);
    await write("/auth/register")
      .send({
        email,
        password,
        accountType: "SUPER_ADMIN",
        consent: true,
        name: "Demo donor",
        phone: "+910000000001",
      })
      .expect(422);
    await write("/auth/register")
      .send({
        email,
        password,
        accountType: "DONOR",
        consent: true,
        name: "Demo donor",
        phone: "+910000000001",
      })
      .expect(202);
    await write("/auth/login").send({ email, password }).expect(403);
    await write("/auth/verify-email")
      .send({ token: sent.get(`${email}/EMAIL_VERIFICATION`) })
      .expect(204);
    const signedIn = await write("/auth/login")
      .send({ email, password, remember: true })
      .expect(200);
    const initialCookie =
      String(signedIn.headers["set-cookie"]?.[0]).split(";")[0] ?? "";
    expect(signedIn.headers["set-cookie"]?.[0]).toContain("HttpOnly");
    const rotated = await write("/auth/refresh")
      .set("Cookie", initialCookie)
      .expect(200);
    expect(rotated.headers["set-cookie"]?.[0]).not.toContain(initialCookie);
    await write("/auth/refresh").set("Cookie", initialCookie).expect(401);
    await request(app)
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${rotated.body.data.accessToken}`)
      .expect(401);
    const second = await write("/auth/login")
      .send({ email, password })
      .expect(200);
    await write("/auth/forgot-password").send({ email }).expect(202);
    const reset = sent.get(`${email}/PASSWORD_RESET`);
    await write("/auth/reset-password")
      .send({ token: reset, password: "Different isolated test password 98!" })
      .expect(204);
    await write("/auth/reset-password")
      .send({ token: reset, password })
      .expect(400);
    await request(app)
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${second.body.data.accessToken}`)
      .expect(401);
  });

  it("deduplicates notification jobs and retries failed delivery with a limit", async () => {
    const user = await database.user.create({
      data: {
        name: "Synthetic notification recipient",
        email: `${randomUUID()}@bbms.test`,
        phone: "+910000000003",
        role: "DONOR",
        passwordHash: "synthetic fixture",
        consentedAt: now(),
        emailVerifiedAt: now(),
        notificationPreference: { create: { email: true } },
      },
    });
    const eventKey = `retry-test:${randomUUID()}`;
    await notify(
      database,
      user.id,
      eventKey,
      "Synthetic notice",
      "Synthetic message",
    );
    await notify(
      database,
      user.id,
      eventKey,
      "Synthetic notice",
      "Synthetic message",
    );
    const notification = await database.notification.findUniqueOrThrow({
      where: { userId_eventKey: { userId: user.id, eventKey } },
    });
    expect(
      await database.notification.count({
        where: { userId: user.id, eventKey },
      }),
    ).toBe(1);
    await database.notificationJob.update({
      where: { notificationId: notification.id },
      data: { dueAt: new Date(0) },
    });
    const worker = notificationWorker(
      database,
      { ...config, SMTP_HOST: "127.0.0.1", SMTP_PORT: 9 },
      logger,
    );
    await Promise.all([worker(), worker()]);
    const retried = await database.notificationJob.findUniqueOrThrow({
      where: { notificationId: notification.id },
    });
    expect(retried).toMatchObject({
      status: "WAITING",
      attempts: 1,
      leaseId: null,
    });
    expect(retried.dueAt.getTime()).toBeGreaterThan(Date.now());
    await database.notificationJob.update({
      where: { notificationId: notification.id },
      data: { attempts: 4, dueAt: new Date(0) },
    });
    await worker();
    const failed = await database.notificationJob.findUniqueOrThrow({
      where: { notificationId: notification.id },
    });
    expect(failed).toMatchObject({
      status: "FAILED",
      attempts: 5,
      leaseId: null,
    });
    expect(failed.failedAt).not.toBeNull();
  });

  it("registers and cancels camp attendance with scoped notifications", async () => {
    const bank = await database.organization.create({
      data: {
        name: "Synthetic camp bank",
        kind: "BLOOD_BANK",
        license: randomUUID(),
        city: "Test city",
        address: "Synthetic address",
        phone: "+910000000001",
        status: "VERIFIED",
      },
    });
    const otherBank = await database.organization.create({
      data: {
        name: "Other synthetic bank",
        kind: "BLOOD_BANK",
        license: randomUUID(),
        city: "Test city",
        address: "Synthetic address",
        phone: "+910000000002",
        status: "VERIFIED",
      },
    });
    const passwordHash = await hashPassword(password);
    const createUser = (role: "DONOR" | "PATIENT") =>
      database.user.create({
        data: {
          name: "Synthetic camp user",
          email: `${randomUUID()}@bbms.test`,
          phone: "+910000000003",
          role,
          passwordHash,
          consentedAt: now(),
          emailVerifiedAt: now(),
        },
      });
    const [staff, volunteer, secondVolunteer] = await Promise.all([
      createUser("PATIENT"),
      createUser("DONOR"),
      createUser("DONOR"),
    ]);
    await database.membership.create({
      data: {
        organizationId: bank.id,
        userId: staff.id,
        role: "BLOOD_BANK_ADMIN",
      },
    });
    const staffLogin = await write("/auth/login")
      .send({ email: staff.email, password })
      .expect(200);
    const donorLogin = await write("/auth/login")
      .send({ email: volunteer.email, password })
      .expect(200);
    const secondLogin = await write("/auth/login")
      .send({ email: secondVolunteer.email, password })
      .expect(200);
    const staffToken = `Bearer ${staffLogin.body.data.accessToken}`;
    const donorToken = `Bearer ${donorLogin.body.data.accessToken}`;
    const secondToken = `Bearer ${secondLogin.body.data.accessToken}`;
    const camp = await write(`/organizations/${bank.id}/camps`)
      .set("Authorization", staffToken)
      .send({
        name: "Synthetic camp",
        organizer: "Synthetic organizer",
        venue: "Test venue",
        city: "Test city",
        startsAt: later(120).toISOString(),
        endsAt: later(180).toISOString(),
        capacity: 1,
      })
      .expect(201);
    const campId: string = camp.body.data.id;
    await write(`/camps/${campId}/register`)
      .set("Authorization", donorToken)
      .expect(204);
    await write(`/camps/${campId}/register`)
      .set("Authorization", donorToken)
      .expect(409);
    await write(`/camps/${campId}/register`)
      .set("Authorization", secondToken)
      .expect(409);
    const registrations = await request(app)
      .get("/api/v1/camps/registrations/mine")
      .set("Authorization", donorToken)
      .expect(200);
    expect(
      registrations.body.data.some(
        (entry: { campId: string }) => entry.campId === campId,
      ),
    ).toBe(true);
    const notifications = await request(app)
      .get("/api/v1/notifications")
      .set("Authorization", donorToken)
      .expect(200);
    const notice = notifications.body.data.items.find(
      (entry: { title: string }) =>
        entry.title === "Camp registration confirmed",
    );
    expect(notice).toBeDefined();
    await write(`/notifications/${notice.id}/read`)
      .set("Authorization", staffToken)
      .expect(204);
    expect(
      (
        await database.notification.findUniqueOrThrow({
          where: { id: notice.id },
        })
      ).readAt,
    ).toBeNull();
    await write(`/notifications/${notice.id}/read`)
      .set("Authorization", donorToken)
      .expect(204);
    expect(
      (
        await database.notification.findUniqueOrThrow({
          where: { id: notice.id },
        })
      ).readAt,
    ).not.toBeNull();
    await write(`/organizations/${otherBank.id}/camps/${campId}/cancel`)
      .set("Authorization", staffToken)
      .expect(403);
    await write(`/camps/${campId}/cancel`)
      .set("Authorization", donorToken)
      .expect(204);
    expect(
      (await database.donationCamp.findUniqueOrThrow({ where: { id: campId } }))
        .booked,
    ).toBe(0);
    await write(`/camps/${campId}/register`)
      .set("Authorization", donorToken)
      .expect(204);
    await write(`/organizations/${bank.id}/camps/${campId}/cancel`)
      .set("Authorization", staffToken)
      .expect(204);
    expect(
      await database.appointment.count({
        where: { slot: { campId }, status: "BOOKED" },
      }),
    ).toBe(0);
  });

  it("paginates duplicate candidates beyond the first 500 scoped donors", async () => {
    const bank = await database.organization.create({
      data: {
        name: "Duplicate pagination bank",
        kind: "BLOOD_BANK",
        license: randomUUID(),
        city: "Test city",
        address: "Synthetic address",
        phone: "+910000000001",
        status: "VERIFIED",
      },
    });
    const actorUser = await database.user.create({
      data: {
        name: "Synthetic reviewer",
        email: `${randomUUID()}@bbms.test`,
        phone: "+910000000001",
        role: "PATIENT",
        emailVerifiedAt: now(),
        consentedAt: now(),
        passwordHash: "synthetic fixture",
      },
    });
    const actor = {
      userId: actorUser.id,
      organizationId: bank.id,
      requestId: id,
    };
    const slot = await database.appointmentSlot.create({
      data: {
        organizationId: bank.id,
        startsAt: later(1000),
        endsAt: later(1015),
        capacity: 520,
      },
    });
    const profileIds = Array.from({ length: 520 }, () => randomUUID()).sort();
    const fixtures = profileIds.map((profileId, index) => ({
      profileId,
      userId: randomUUID(),
      phone:
        index >= 504
          ? "+919999999999"
          : `+91${String(index).padStart(10, "0")}`,
      name: `Synthetic donor ${index}`,
    }));
    await database.user.createMany({
      data: fixtures.map((fixture) => ({
        id: fixture.userId,
        name: fixture.name,
        email: `${fixture.userId}@bbms.test`,
        phone: fixture.phone,
        role: "DONOR" as const,
        emailVerifiedAt: now(),
        consentedAt: now(),
        passwordHash: "synthetic fixture",
      })),
    });
    await database.donorProfile.createMany({
      data: fixtures.map((fixture) => ({
        id: fixture.profileId,
        userId: fixture.userId,
      })),
    });
    await database.appointment.createMany({
      data: fixtures.map((fixture) => ({
        donorId: fixture.profileId,
        slotId: slot.id,
      })),
    });
    const registry = createDonorRegistry(database);
    const first = await registry.duplicateCandidates(actor, 1);
    const second = await registry.duplicateCandidates(actor, 2);
    expect(first.candidates).toHaveLength(100);
    expect(first.hasMore).toBe(true);
    expect(second.candidates).toHaveLength(20);
    expect(second.hasMore).toBe(false);
    const keys = [...first.candidates, ...second.candidates].map(
      ({ left, right }) => `${left.id}:${right.id}`,
    );
    expect(new Set(keys).size).toBe(120);
    expect(
      first.candidates.every(({ left }) =>
        profileIds.slice(504).includes(left.id),
      ),
    ).toBe(true);
    const pair = second.candidates[0];
    if (!pair) throw new Error("Expected a second-page pair.");
    await registry.reviewDuplicate(
      actor,
      pair.left.id,
      pair.right.id,
      "DISTINCT",
      "Reviewed synthetic records",
    );
    expect(
      (await registry.duplicateCandidates(actor, 2)).candidates[0]?.review
        ?.decision,
    ).toBe("DISTINCT");
    expect(
      (
        await registry.duplicateCandidates({
          ...actor,
          organizationId: randomUUID(),
        })
      ).candidates,
    ).toHaveLength(0);
  });

  it("keeps collected units quarantined and allows only one requisition to reserve the last released unit", async () => {
    const city = `Test city ${id}`;
    const organization = (name: string, kind: "BLOOD_BANK" | "HOSPITAL") =>
      database.organization.create({
        data: {
          name,
          kind,
          license: randomUUID(),
          city,
          address: "Test address",
          phone: "+910000000001",
          status: "VERIFIED",
        },
      });
    const [bank, otherBank, hospital] = await Promise.all([
      organization("Test bank", "BLOOD_BANK"),
      organization("Other test bank", "BLOOD_BANK"),
      organization("Test hospital", "HOSPITAL"),
    ]);
    const digest = await hashPassword(password);
    const makeUser = (handle: string, role: "PATIENT" | "DONOR") =>
      database.user.create({
        data: {
          name: handle,
          email: `${handle}-${id}@bbms.test`,
          phone: "+910000000001",
          role,
          emailVerifiedAt: now(),
          consentedAt: now(),
          passwordHash: digest,
        },
      });
    const [staff, volunteer, agent] = await Promise.all([
      makeUser("staff", "PATIENT"),
      makeUser("volunteer", "DONOR"),
      makeUser("hospital", "PATIENT"),
    ]);
    await database.membership.create({
      data: {
        organizationId: bank.id,
        userId: staff.id,
        role: "BLOOD_BANK_ADMIN",
      },
    });
    const actor = { userId: staff.id, organizationId: bank.id, requestId: id };
    const hospitalActor = {
      userId: agent.id,
      organizationId: hospital.id,
      requestId: id,
    };
    const donors = createDonorService(database);
    const profiles = await Promise.all([
      donors.donor(volunteer.id),
      donors.donor(volunteer.id),
      donors.donor(volunteer.id),
    ]);
    expect(new Set(profiles.map(({ id }) => id)).size).toBe(1);
    const inventory = createInventoryService(database);
    const requisitions = createRequestService(database);
    const slot = await donors.createSlot(actor, {
      startsAt: later(60),
      endsAt: later(75),
      capacity: 1,
    });
    const appointment = await donors.manageAppointment(
      volunteer.id,
      id,
      undefined,
      slot.id,
    );
    if (!appointment) throw new Error("Expected an appointment");
    expect((await donors.directory(actor, "volunteer", 1)).total).toBe(1);
    expect(
      (
        await donors.directory(
          { ...actor, organizationId: otherBank.id },
          "volunteer",
          1,
        )
      ).total,
    ).toBe(0);
    await expect(
      donors.collect(actor, appointment.id, {
        location: "Test venue",
        storageLocation: "Test storage",
      }),
    ).rejects.toMatchObject({ status: 409 });
    await donors.screen(actor, appointment.id, {
      outcome: "ELIGIBLE",
      reason: "Synthetic assessment",
    });
    const { unit } = await donors.collect(actor, appointment.id, {
      location: "Test venue",
      storageLocation: "Test storage",
    });
    const rareRegistry = createDonorRegistry(database);
    const profile = await donors.donor(volunteer.id);
    const secondVolunteer = await makeUser("volunteer-two", "DONOR");
    const secondProfile = await donors.donor(secondVolunteer.id);
    const secondSlot = await donors.createSlot(actor, {
      startsAt: later(180),
      endsAt: later(195),
      capacity: 1,
    });
    await donors.manageAppointment(
      secondVolunteer.id,
      id,
      undefined,
      secondSlot.id,
    );
    const pairs = await rareRegistry.duplicateCandidates(actor);
    expect(
      pairs.candidates.some(
        ({ left, right }) =>
          [left.id, right.id].includes(profile.id) &&
          [left.id, right.id].includes(secondProfile.id),
      ),
    ).toBe(true);
    await rareRegistry.reviewDuplicate(
      actor,
      profile.id,
      secondProfile.id,
      "DISTINCT",
      "Staff reviewed synthetic records",
    );
    const reviewed = await rareRegistry.duplicateCandidates(actor);
    expect(
      reviewed.candidates.find(
        ({ left, right }) =>
          [left.id, right.id].includes(profile.id) &&
          [left.id, right.id].includes(secondProfile.id),
      )?.review?.decision,
    ).toBe("DISTINCT");
    await expect(
      rareRegistry.reviewDuplicate(
        { ...actor, organizationId: otherBank.id },
        profile.id,
        secondProfile.id,
        "DISTINCT",
        "Not authorized",
      ),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      rareRegistry.classify(actor, profile.id, {
        classification: "Reviewed synthetic classification",
        reference: "Approval-1",
        active: true,
      }),
    ).rejects.toMatchObject({ status: 404 });
    const availability = async () =>
      (await inventory.bankSearch({ city })).find(
        (organization) => organization.id === bank.id,
      )?.available;
    expect(await availability()).toBe(0);
    const login = await write("/auth/login")
      .send({ email: staff.email, password })
      .expect(200);
    const bearer = `Bearer ${login.body.data.accessToken}`;
    await request(app)
      .get(`/api/v1/organizations/${bank.id}/donor-duplicates?page=0`)
      .set("Authorization", bearer)
      .expect(422);
    await request(app)
      .get(`/api/v1/organizations/${otherBank.id}/donor-duplicates?page=1`)
      .set("Authorization", bearer)
      .expect(403);
    const analytics = await request(app)
      .get(`/api/v1/organizations/${bank.id}/analytics?days=28`)
      .set("Authorization", bearer)
      .expect(200);
    expect(analytics.body.data.donations).toBe(1);
    expect(analytics.body.data.labSummary).toBeNull();
    expect(
      analytics.body.data.donationTrend.reduce(
        (sum: number, row: { count: number }) => sum + row.count,
        0,
      ),
    ).toBe(1);
    const reportQuery = "?from=2026-01-01&to=2026-12-31";
    await request(app)
      .get(
        `/api/v1/organizations/${otherBank.id}/reports/inventory${reportQuery}&format=csv`,
      )
      .set("Authorization", bearer)
      .expect(403);
    await request(app)
      .get(
        `/api/v1/organizations/${bank.id}/reports/laboratory${reportQuery}&format=pdf`,
      )
      .set("Authorization", bearer)
      .expect(403);
    const csv = await request(app)
      .get(
        `/api/v1/organizations/${bank.id}/reports/inventory${reportQuery}&format=csv`,
      )
      .set("Authorization", bearer)
      .expect(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.text).toContain(unit.code);
    const snapshot = await request(app)
      .get(
        `/api/v1/organizations/${bank.id}/reports/inventory?from=2020-01-01&to=2020-01-02&format=csv`,
      )
      .set("Authorization", bearer)
      .expect(200);
    expect(snapshot.text).toContain(unit.code);
    expect(snapshot.text).toContain(
      "Current inventory snapshot; date filter not applied",
    );
    const pdf = await request(app)
      .get(
        `/api/v1/organizations/${bank.id}/reports/inventory${reportQuery}&format=pdf`,
      )
      .set("Authorization", bearer)
      .expect(200);
    expect(pdf.headers["content-type"]).toContain("application/pdf");
    expect(Buffer.from(pdf.body).subarray(0, 5).toString()).toBe("%PDF-");
    expect(Buffer.from(pdf.body).toString("latin1")).toMatch(/\/Count\s+1\b/);
    expect(pdfContentStreams(Buffer.from(pdf.body)).join(" ")).toContain(
      "Page 1 of 1",
    );
    await database.inventoryMovement.createMany({
      data: Array.from({ length: 80 }, (_, index) => ({
        organizationId: bank.id,
        unitId: unit.id,
        actorId: actor.userId,
        fromStatus: "QUARANTINED" as const,
        toStatus: "UNDER_TESTING" as const,
        reason: `Synthetic report pagination ${index}`,
      })),
    });
    const multipage = await request(app)
      .get(
        `/api/v1/organizations/${bank.id}/reports/movements${reportQuery}&format=pdf`,
      )
      .set("Authorization", bearer)
      .expect(200);
    const multipageBuffer = Buffer.from(multipage.body);
    const pageCount = Number(
      multipageBuffer.toString("latin1").match(/\/Count\s+(\d+)/)?.[1],
    );
    expect(pageCount).toBeGreaterThan(1);
    const contentPages = pdfContentStreams(multipageBuffer).filter((text) =>
      text.includes("Page "),
    );
    expect(contentPages).toHaveLength(pageCount);
    contentPages.forEach((text, index) => {
      expect(text).toContain(`Page ${index + 1} of ${pageCount}`);
      expect(text).toContain("Unit ID");
    });
    for (const kind of [
      "donors",
      "donations",
      "requests",
      "camps",
      "wastage",
      "performance",
      "movements",
      "reconciliation",
    ]) {
      const result = await request(app)
        .get(
          `/api/v1/organizations/${bank.id}/reports/${kind}${reportQuery}&format=csv`,
        )
        .set("Authorization", bearer)
        .expect(200);
      expect(result.headers["content-type"]).toContain("text/csv");
      const pdfResult = await request(app)
        .get(
          `/api/v1/organizations/${bank.id}/reports/${kind}${reportQuery}&format=pdf`,
        )
        .set("Authorization", bearer)
        .expect(200);
      expect(pdfResult.headers["content-type"]).toContain("application/pdf");
      expect(Buffer.from(pdfResult.body).subarray(0, 5).toString()).toBe(
        "%PDF-",
      );
      if (kind === "camps")
        expect(
          pdfContentStreams(Buffer.from(pdfResult.body)).join(" "),
        ).toContain("No records found for the selected period.");
    }
    await request(app)
      .get(`/api/v1/organizations/${otherBank.id}/inventory`)
      .set("Authorization", bearer)
      .expect(403);
    await write(
      `/organizations/${bank.id}/blood-units/${unit.code}/screening-results`,
    )
      .set("Authorization", bearer)
      .send({
        outcome: "CLEARED",
        bloodGroup: "O_POS",
        reference: "Synthetic result",
      })
      .expect(403);
    await inventory.lab(actor, unit.code, {
      outcome: "CLEARED",
      bloodGroup: "O_POS",
      reference: "Synthetic result",
    });
    await rareRegistry.classify(actor, profile.id, {
      classification: "Reviewed synthetic classification",
      reference: "Approval-1",
      active: true,
    });
    expect(
      (await rareRegistry.list(actor, { page: 1 })).entries.map(({ id }) => id),
    ).toContain(profile.id);
    expect(
      (
        await rareRegistry.list(
          { ...actor, organizationId: otherBank.id },
          { page: 1 },
        )
      ).entries,
    ).toHaveLength(0);
    await expect(
      rareRegistry.notifyDonor(actor, profile.id),
    ).rejects.toMatchObject({ status: 409 });
    await donors.updateProfile(
      volunteer.id,
      {
        address: "Synthetic address",
        city: "Test city",
        available: true,
        contactAllowed: true,
      },
      id,
    );
    await rareRegistry.notifyDonor(actor, profile.id);
    await rareRegistry.notifyDonor(actor, profile.id);
    const matchingDonors = await donors.directory(actor, "volunteer", 1, {
      bloodGroup: "O_POS",
      city: "Test city",
      available: true,
      sort: "city",
    });
    expect(matchingDonors.entries.map((entry) => entry.id)).toContain(
      profile.id,
    );
    expect(
      await database.notification.count({
        where: { userId: volunteer.id, title: "Blood bank donor enquiry" },
      }),
    ).toBe(1);
    await rareRegistry.classify(actor, profile.id, {
      classification: "Reviewed synthetic classification",
      reference: "Withdrawal-1",
      active: false,
    });
    expect((await rareRegistry.list(actor, { page: 1 })).entries).toHaveLength(
      0,
    );
    const laboratory = createLaboratoryService(database);
    const qualityPath = `/organizations/${bank.id}/blood-units/${unit.code}/quality-control`;
    const quality = {
      outcome: "ACCEPTED",
      reference: "Synthetic QC reference",
      checkName: "Synthetic QC check",
    };
    await write(qualityPath)
      .set("Authorization", bearer)
      .send(quality)
      .expect(403);
    const membership = await database.membership.findFirstOrThrow({
      where: { organizationId: bank.id, userId: actor.userId },
    });
    await database.membershipPermission.create({
      data: { membershipId: membership.id, permission: "LAB_RESULTS" },
    });
    const laboratoryAnalytics = async () => {
      const response = await request(app)
        .get(`/api/v1/organizations/${bank.id}/analytics?days=28`)
        .set("Authorization", bearer)
        .expect(200);
      return response.body.data.labSummary;
    };
    expect(await laboratoryAnalytics()).toMatchObject({
      completed: 1,
      rejected: 0,
      awaitingRelease: 1,
    });
    await inventory.lab(actor, unit.code, {
      outcome: "REJECTED",
      bloodGroup: "O_POS",
      reference: "Synthetic amended result",
    });
    expect(await laboratoryAnalytics()).toMatchObject({
      completed: 2,
      rejected: 1,
      awaitingRelease: 0,
    });
    await inventory.lab(actor, unit.code, {
      outcome: "CLEARED",
      bloodGroup: "O_POS",
      reference: "Synthetic amended clearance",
    });
    expect(await laboratoryAnalytics()).toMatchObject({
      completed: 3,
      rejected: 1,
      awaitingRelease: 1,
    });
    for (const format of ["csv", "pdf"]) {
      const laboratoryReport = await request(app)
        .get(
          `/api/v1/organizations/${bank.id}/reports/laboratory${reportQuery}&format=${format}`,
        )
        .set("Authorization", bearer)
        .expect(200);
      expect(laboratoryReport.headers["content-type"]).toContain(
        format === "pdf" ? "application/pdf" : "text/csv",
      );
      if (format === "pdf")
        expect(
          Buffer.from(laboratoryReport.body).subarray(0, 5).toString(),
        ).toBe("%PDF-");
    }
    await write(qualityPath)
      .set("Authorization", bearer)
      .send(quality)
      .expect(201);
    expect(await laboratory.qualityHistory(actor, unit.code)).toHaveLength(1);
    await request(app)
      .get(
        `/api/v1/organizations/${otherBank.id}/blood-units/${unit.code}/quality-control`,
      )
      .set("Authorization", bearer)
      .expect(403);
    await write(`/organizations/${bank.id}/blood-units/${unit.code}/release`)
      .set("Authorization", bearer)
      .send({
        reference: "Synthetic approval",
        expiresAt: later(90).toISOString(),
      })
      .expect(403);
    expect(await availability()).toBe(0);
    await inventory.release(actor, unit.code, {
      reference: "Synthetic approval",
      expiresAt: later(90),
    });
    await database.bloodUnit.create({
      data: {
        code: publicCode("BB"),
        organizationId: bank.id,
        donationId: unit.donationId,
        storageLocation: "Test storage",
        status: "AVAILABLE",
        component: "WHOLE_BLOOD",
        bloodGroup: "O_POS",
        releasedAt: now(),
        expiresAt: new Date(0),
      },
    });
    expect(await availability()).toBe(1);
    const create = () =>
      requisitions.create(hospitalActor, {
        bankId: bank.id,
        patientRef: "SYNTHETIC",
        bloodGroup: "O_POS",
        component: "WHOLE_BLOOD",
        priority: "EMERGENCY",
        quantity: 1,
        requiredAt: later(45),
      });
    const a = await create();
    const b = await create();
    await requisitions.decision(actor, a.id, "bank", { status: "APPROVED" });
    await requisitions.decision(actor, b.id, "bank", { status: "APPROVED" });
    const reserve = await Promise.allSettled([
      requisitions.reserve(actor, a.id, 1),
      requisitions.reserve(actor, b.id, 1),
    ]);
    expect(reserve.map(({ status }) => status).sort()).toEqual([
      "fulfilled",
      "rejected",
    ]);
    const winner = reserve[0]?.status === "fulfilled" ? a : b;
    const loser = winner.id === a.id ? b : a;
    await write(
      `/organizations/${bank.id}/blood-requests/${winner.id}/dispatch`,
    )
      .set("Authorization", bearer)
      .send({ crossmatchReference: "Synthetic reference" })
      .expect(403);
    await requisitions.decision(hospitalActor, winner.id, "hospital", {
      status: "CANCELLED",
    });
    expect(await availability()).toBe(1);
    await requisitions.reserve(actor, loser.id, 1);
    await expect(
      requisitions.dispatch(actor, loser.id, "Synthetic issue approval"),
    ).rejects.toMatchObject({ status: 409 });
    const reservation = await database.bloodReservation.findFirstOrThrow({
      where: { requestId: loser.id, status: "ACTIVE" },
    });
    await laboratory.recordCrossmatch(actor, reservation.id, {
      outcome: "REJECTED",
      reference: "Synthetic rejected result",
    });
    await expect(
      requisitions.dispatch(actor, loser.id, "Synthetic issue approval"),
    ).rejects.toMatchObject({ status: 409 });
    const applied = await laboratory.recordCrossmatch(actor, reservation.id, {
      outcome: "ACCEPTED",
      reference: "Synthetic amended result",
    });
    expect(
      (await laboratory.crossmatchHistory(actor, reservation.id)).map(
        ({ outcome }) => outcome,
      ),
    ).toEqual(["ACCEPTED", "REJECTED"]);
    await requisitions.dispatch(
      actor,
      loser.id,
      "Synthetic compatibility reference",
    );
    const received = await requisitions.receive(hospitalActor, loser.id);
    expect(
      (
        await database.clinicalAuthorization.findUniqueOrThrow({
          where: { reservationId: reservation.id },
        })
      ).crossmatchId,
    ).toBe(applied.id);
    expect(received.status).toBe("FULFILLED");
    expect(await availability()).toBe(0);
    const custody = createCustodyService(database);
    await custody.recall(actor, unit.code, "Synthetic recall investigation");
    expect(
      (await database.bloodUnit.findUniqueOrThrow({ where: { id: unit.id } }))
        .status,
    ).toBe("RECALLED");
    const returned = await custody.requestReturn(
      hospitalActor,
      loser.id,
      unit.code,
      "Synthetic return request",
    );
    await expect(
      custody.handleReturn(
        { ...actor, organizationId: otherBank.id },
        returned.id,
        "APPROVED",
      ),
    ).rejects.toMatchObject({ status: 409 });
    await custody.handleReturn(actor, returned.id, "APPROVED");
    await custody.handleReturn(actor, returned.id, "RECEIVED");
    expect(
      (await database.bloodUnit.findUniqueOrThrow({ where: { id: unit.id } }))
        .status,
    ).toBe("RECALLED");
    expect(await availability()).toBe(0);

    const transferable = await database.bloodUnit.create({
      data: {
        code: publicCode("BB"),
        organizationId: bank.id,
        donationId: unit.donationId,
        storageLocation: "Test storage",
        status: "AVAILABLE",
        component: "WHOLE_BLOOD",
        bloodGroup: "O_POS",
        releasedAt: now(),
        expiresAt: later(90),
      },
    });
    const transfer = await custody.requestTransfer(
      actor,
      transferable.code,
      otherBank.id,
    );
    await custody.advanceTransfer(actor, transfer.id, "approve");
    expect(await availability()).toBe(0);
    await custody.advanceTransfer(actor, transfer.id, "dispatch");
    await expect(
      custody.advanceTransfer(actor, transfer.id, "receive", "Test location"),
    ).rejects.toMatchObject({ status: 409 });
    await custody.advanceTransfer(
      { ...actor, organizationId: otherBank.id },
      transfer.id,
      "receive",
      "Test location",
    );
    const arrived = await database.bloodUnit.findUniqueOrThrow({
      where: { id: transferable.id },
    });
    expect(arrived).toMatchObject({
      status: "QUARANTINED",
      organizationId: otherBank.id,
      releasedAt: null,
    });
    const testBanks = (await inventory.bankSearch({ city })).filter(
      ({ id }) => id === bank.id || id === otherBank.id,
    );
    expect(testBanks).toHaveLength(2);
    expect(testBanks.every(({ available }) => available === 0)).toBe(true);
    const reconcileUnit = await database.bloodUnit.create({
      data: {
        code: publicCode("BB"),
        organizationId: bank.id,
        donationId: unit.donationId,
        storageLocation: "Test storage",
        status: "AVAILABLE",
        component: "WHOLE_BLOOD",
        bloodGroup: "O_POS",
        releasedAt: now(),
        expiresAt: later(90),
      },
    });
    const reconciliation = createReconciliationService(database);
    const check = await reconciliation.check(
      actor,
      reconcileUnit.code,
      false,
      "Physical count missing",
    );
    expect(await availability()).toBe(0);
    const blockedRequest = await create();
    await requisitions.decision(actor, blockedRequest.id, "bank", {
      status: "APPROVED",
    });
    await expect(
      requisitions.reserve(actor, blockedRequest.id, 1),
    ).rejects.toMatchObject({ status: 409 });
    await database.membershipPermission.create({
      data: { membershipId: membership.id, permission: "CLINICAL_RELEASE" },
    });
    await write(`/organizations/${bank.id}/inventory-checks/${check.id}/review`)
      .set("Authorization", bearer)
      .send({ approve: false, reason: "Recount required" })
      .expect(409);
    expect(
      (
        await database.inventoryCheck.findUniqueOrThrow({
          where: { id: check.id },
        })
      ).status,
    ).toBe("ADJUSTMENT_REQUESTED");
    expect(await availability()).toBe(0);
    const reviewer = await makeUser("reviewer", "PATIENT");
    const reviewerMembership = await database.membership.create({
      data: {
        organizationId: bank.id,
        userId: reviewer.id,
        role: "BLOOD_BANK_ADMIN",
      },
    });
    const reviewerLogin = await write("/auth/login")
      .send({ email: reviewer.email, password })
      .expect(200);
    const reviewerBearer = `Bearer ${reviewerLogin.body.data.accessToken}`;
    await write(`/organizations/${bank.id}/inventory-checks/${check.id}/review`)
      .set("Authorization", reviewerBearer)
      .send({ approve: false, reason: "Recount required" })
      .expect(403);
    await database.membership.update({
      where: { id: reviewerMembership.id },
      data: { grants: { create: { permission: "CLINICAL_RELEASE" } } },
    });
    await write(`/organizations/${bank.id}/inventory-checks/${check.id}/review`)
      .set("Authorization", reviewerBearer)
      .send({ approve: false, reason: "Recount required" })
      .expect(200);
    expect(await availability()).toBe(1);
    const missing = await reconciliation.check(
      actor,
      reconcileUnit.code,
      false,
      "Physical count missing again",
    );
    const review = () =>
      write(`/organizations/${bank.id}/inventory-checks/${missing.id}/review`)
        .set("Authorization", reviewerBearer)
        .send({ approve: true, reason: "Quarantine pending investigation" });
    const decisions = await Promise.all([review(), review()]);
    expect(decisions.map((result) => result.status).sort()).toEqual([200, 409]);
    expect(
      await database.auditLog.count({
        where: {
          entityId: missing.id,
          action: "INVENTORY_ADJUSTMENT_APPROVED",
          actorId: reviewer.id,
        },
      }),
    ).toBe(1);
    expect(
      await database.inventoryMovement.count({
        where: { unitId: reconcileUnit.id, toStatus: "QUARANTINED" },
      }),
    ).toBe(1);
    expect(
      (
        await database.bloodUnit.findUniqueOrThrow({
          where: { id: reconcileUnit.id },
        })
      ).status,
    ).toBe("QUARANTINED");
    expect(await availability()).toBe(0);
    const reconciliationReport = await request(app)
      .get(
        `/api/v1/organizations/${bank.id}/reports/reconciliation${reportQuery}&format=csv`,
      )
      .set("Authorization", bearer)
      .expect(200);
    expect(reconciliationReport.text).toContain(reconcileUnit.code);
    expect(reconciliationReport.text).toContain(
      "Quarantine pending investigation",
    );
    await request(app)
      .get(
        `/api/v1/organizations/${otherBank.id}/reports/reconciliation${reportQuery}&format=csv`,
      )
      .set("Authorization", bearer)
      .expect(403);
  });
});
