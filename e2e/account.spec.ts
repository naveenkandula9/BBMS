import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { connectDatabase } from "../backend/src/config/database";

test("registers through Mailpit and keeps password visibility independent", async ({
  page,
  request,
}) => {
  const email = `browser-${randomUUID()}@bbms.test`;
  const password = "Synthetic test password 2026!";
  const testDatabaseUrl = process.env.BBMS_TEST_DATABASE_URL;
  if (!testDatabaseUrl || new URL(testDatabaseUrl).pathname !== "/bbms_test")
    throw new Error("Run the browser suite against the isolated database.");
  const database = connectDatabase(testDatabaseUrl);
  const bankName = `Browser Test Bank ${randomUUID().slice(0, 8)}`;
  try {
    await database.organization.create({
      data: {
        name: bankName,
        kind: "BLOOD_BANK",
        license: randomUUID(),
        city: "Test City",
        address: "Synthetic Address",
        phone: "+910000000011",
        status: "VERIFIED",
        appointmentSlots: {
          create: [
            {
              capacity: 1,
              startsAt: new Date(Date.now() + 3_600_000),
              endsAt: new Date(Date.now() + 7_200_000),
            },
            {
              capacity: 1,
              startsAt: new Date(Date.now() + 10_800_000),
              endsAt: new Date(Date.now() + 14_400_000),
            },
          ],
        },
      },
    });
  } finally {
    await database.$disconnect();
  }
  await page.goto("/register");
  await page.getByLabel("Full name").fill("Browser Test Donor");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Phone number").fill("+910000000019");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm password", { exact: true }).fill(password);
  const toggles = page.getByRole("button", {
    name: "Show password",
    exact: true,
  });
  await expect(toggles).toHaveCount(2);
  await toggles.first().click();
  await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute(
    "type",
    "text",
  );
  await expect(
    page.getByLabel("Confirm password", { exact: true }),
  ).toHaveAttribute("type", "password");
  await expect(page.getByLabel("Password", { exact: true })).toHaveValue(
    password,
  );
  await page
    .getByRole("button", { name: "Hide password", exact: true })
    .click();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("status")).toContainText("verification link", {
    timeout: 12_000,
  });
  let messageId = "";
  await expect
    .poll(async () => {
      const result = await request.get(
        `http://127.0.0.1:8025/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`,
      );
      const mail: { messages: { ID: string }[] } = await result.json();
      messageId = mail.messages[0]?.ID ?? "";
      return messageId;
    })
    .not.toBe("");
  const message = await request.get(
    `http://127.0.0.1:8025/api/v1/message/${messageId}`,
  );
  const mail: { Text: string } = await message.json();
  const link = mail.Text.match(
    /http:\/\/localhost:5180\/verify-email#[A-Za-z0-9_-]+/,
  )?.[0];
  expect(link).toBeTruthy();
  await page.goto(link!);
  await page.getByRole("button", { name: "Verify email address" }).click();
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page
    .getByRole("button", { name: "Show password", exact: true })
    .click();
  await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute(
    "type",
    "text",
  );
  await page
    .getByRole("button", { name: "Hide password", exact: true })
    .click();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(
    page.getByRole("heading", { name: "Your dashboard" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Change password" }).click();
  const changeFields = [
    "Current password",
    "New password",
    "Confirm new password",
  ];
  for (const label of changeFields)
    await page.getByLabel(label, { exact: true }).fill(password);
  for (const label of changeFields) {
    const field = page.getByLabel(label, { exact: true });
    const toggle = field
      .locator("..")
      .getByRole("button", { name: "Show password" });
    await toggle.click();
    await expect(field).toHaveAttribute("type", "text");
    await expect(field).toHaveValue(password);
    await field
      .locator("..")
      .getByRole("button", { name: "Hide password" })
      .click();
    await expect(field).toHaveAttribute("type", "password");
  }
  await page.goto("/dashboard");
  await page.getByRole("link", { name: "Open donor portal" }).click();
  await expect(
    page.getByRole("heading", { name: "Donor portal" }),
  ).toBeVisible();
  await page
    .getByRole("combobox", { name: "Blood bank", exact: true })
    .selectOption({ label: `${bankName} · Test City` });
  await page.getByRole("button", { name: "Book slot" }).click();
  await expect(page.getByText(bankName, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Reschedule" }).click();
  await page.getByRole("button", { name: "Save new slot" }).click();
  await expect(
    page.getByRole("heading", { name: "Book an appointment" }),
  ).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Cancel appointment" }).click();
  await expect(page.getByText(/Cancelled/).first()).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.goto("/reset-password#synthetic-token");
  for (const label of ["New password", "Confirm new password"]) {
    const field = page.getByLabel(label, { exact: true });
    await field.fill(password);
    await field
      .locator("..")
      .getByRole("button", { name: "Show password" })
      .click();
    await expect(field).toHaveAttribute("type", "text");
    await expect(field).toHaveValue(password);
    await field
      .locator("..")
      .getByRole("button", { name: "Hide password" })
      .click();
    await expect(field).toHaveAttribute("type", "password");
  }
});

test("loads the verified blood bank finder without a session", async ({
  page,
}) => {
  await page.goto("/find-blood");
  await expect(page.getByRole("heading", { name: "Find blood" })).toBeVisible();
  await page.getByLabel("City").fill("No synthetic test bank uses this city");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(
    page.getByText("No verified blood banks match these filters."),
  ).toBeVisible();
});

test("language selection translates account fields and password controls", async ({
  page,
}) => {
  await page.goto("/register");
  await page.getByLabel("Language").selectOption("hi");
  await expect(page.getByRole("heading", { name: "खाता बनाएँ" })).toBeVisible();
  await expect(page.getByLabel("ईमेल पता")).toBeVisible();
  await expect(page.getByRole("button", { name: "पासवर्ड दिखाएँ" })).toHaveCount(
    2,
  );
  await page.locator("select").first().selectOption("te");
  await expect(page.getByRole("heading", { name: "ఖాతా తెరవండి" })).toBeVisible();
  await expect(page.getByLabel("ఈమెయిల్ చిరునామా")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "ఖాతా తెరవండి" })).toBeVisible();
});
