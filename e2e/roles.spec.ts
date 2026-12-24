import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { connectDatabase } from "../backend/src/config/database";
import { hashPassword } from "../backend/src/modules/auth/service";

test("each role reaches its authorized dashboard", async ({ page }) => {
  test.setTimeout(90_000);
  const url = process.env.BBMS_TEST_DATABASE_URL;
  if (
    !url ||
    new URL(url).hostname !== "127.0.0.1" ||
    new URL(url).port !== "3307" ||
    new URL(url).pathname !== "/bbms_test"
  )
    throw new Error("Run against the isolated test database.");
  const database = connectDatabase(url);
  const suffix = randomUUID();
  const password = "Role fixture password 2026!";
  const passwordHash = await hashPassword(password);
  const now = new Date();
  const bank = await database.organization.create({
    data: {
      kind: "BLOOD_BANK",
      name: `Role test bank ${suffix}`,
      license: suffix,
      address: "Synthetic address",
      city: "Test city",
      phone: "+910000000000",
      status: "VERIFIED",
    },
  });
  const hospital = await database.organization.create({
    data: {
      kind: "HOSPITAL",
      name: `Role test hospital ${suffix}`,
      license: suffix,
      address: "Synthetic address",
      city: "Test city",
      phone: "+910000000000",
      status: "VERIFIED",
    },
  });
  const duplicateSlot = await database.appointmentSlot.create({
    data: {
      organizationId: bank.id,
      startsAt: new Date(Date.now() + 3_600_000),
      endsAt: new Date(Date.now() + 7_200_000),
      capacity: 16,
    },
  });
  const duplicateFixtures = Array.from({ length: 16 }, () => ({
    userId: randomUUID(),
    donorId: randomUUID(),
  }));
  await database.user.createMany({
    data: duplicateFixtures.map(({ userId }) => ({
      id: userId,
      name: "Synthetic duplicate candidate",
      email: `${userId}@bbms.test`,
      phone: "+919999999999",
      role: "DONOR" as const,
      passwordHash,
      consentedAt: now,
      emailVerifiedAt: now,
    })),
  });
  await database.donorProfile.createMany({
    data: duplicateFixtures.map(({ userId, donorId }) => ({
      id: donorId,
      userId,
    })),
  });
  await database.appointment.createMany({
    data: duplicateFixtures.map(({ donorId }) => ({
      donorId,
      slotId: duplicateSlot.id,
    })),
  });
  const roles = [
    { name: "admin", role: "SUPER_ADMIN" },
    { name: "donor", role: "DONOR" },
    { name: "patient", role: "PATIENT" },
    {
      name: "bank",
      role: "PATIENT",
      membership: "BLOOD_BANK_ADMIN",
      organizationId: bank.id,
    },
    {
      name: "lab",
      role: "PATIENT",
      membership: "LAB_TECHNICIAN",
      organizationId: bank.id,
    },
    {
      name: "hospital",
      role: "PATIENT",
      membership: "HOSPITAL_STAFF",
      organizationId: hospital.id,
    },
  ] as const;
  try {
    for (const role of roles) {
      const email = `${role.name}-${suffix}@bbms.test`;
      await database.user.create({
        data: {
          email,
          name: `Role test ${role.name}`,
          phone: "+910000000011",
          role: role.role,
          passwordHash,
          consentedAt: now,
          emailVerifiedAt: now,
          ...("membership" in role
            ? {
                memberships: {
                  create: {
                    organizationId: role.organizationId,
                    role: role.membership,
                  },
                },
              }
            : {}),
        },
      });
      await page.goto("/login");
      await page.getByLabel("Email address").fill(email);
      await page.getByLabel("Password", { exact: true }).fill(password);
      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(
        page.getByRole("heading", {
          name:
            role.name === "admin"
              ? "Platform administration"
              : "Your dashboard",
        }),
      ).toBeVisible();
      if ("organizationId" in role) {
        await page
          .getByRole("link", {
            name: new RegExp(
              role.name === "hospital"
                ? "Role test hospital"
                : "Role test bank",
            ),
          })
          .click();
        await expect(
          page.getByRole("heading", {
            name: role.name === "hospital" ? hospital.name : bank.name,
          }),
        ).toBeVisible();
      }
      if (role.name === "donor") {
        await page.getByRole("link", { name: "Open donor portal" }).click();
        await expect(
          page.getByRole("heading", { name: "Donor portal" }),
        ).toBeVisible();
      }
      if (role.name === "bank") {
        await page
          .getByRole("button", { name: "Appointments", exact: true })
          .click();
        const duplicates = page
          .getByRole("heading", { name: "Possible duplicate donors" })
          .locator("..");
        await expect(
          duplicates.getByText("Page 1", { exact: false }),
        ).toBeVisible();
        await duplicates
          .getByRole("button", { name: "Next", exact: true })
          .click();
        await expect(
          duplicates.getByText("Page 2", { exact: false }),
        ).toBeVisible();
        await expect(
          duplicates.getByRole("button", { name: "Next", exact: true }),
        ).toBeDisabled();
        await page
          .getByRole("button", { name: "Reports", exact: true })
          .click();
        const pdfDownload = page.waitForEvent("download");
        await page.getByRole("button", { name: "Download report" }).click();
        expect((await pdfDownload).suggestedFilename()).toBe(
          "bbms-inventory.pdf",
        );
        await page.getByLabel("Format").selectOption("csv");
        const csvDownload = page.waitForEvent("download");
        await page.getByRole("button", { name: "Download report" }).click();
        expect((await csvDownload).suggestedFilename()).toBe(
          "bbms-inventory.csv",
        );
        await page
          .getByRole("button", { name: "Reconciliation", exact: true })
          .click();
        await expect(
          page.getByRole("heading", { name: "Physical stock verification" }),
        ).toBeVisible();
      }
      await page.getByRole("button", { name: "Sign out" }).click();
      await expect(
        page.getByRole("heading", { name: "Sign in" }),
      ).toBeVisible();
    }
  } finally {
    await database.$disconnect();
  }
});
