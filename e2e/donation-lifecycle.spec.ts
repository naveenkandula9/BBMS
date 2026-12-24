import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { connectDatabase } from "../backend/src/config/database";
import { hashPassword } from "../backend/src/modules/auth/service";

test("donor collection through hospital receipt", async ({ page }) => {
  test.setTimeout(180_000);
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
  const password = "Synthetic lifecycle 2026!";
  const passwordHash = await hashPassword(password);
  const now = new Date();
  const future = (hours: number) => new Date(Date.now() + hours * 3_600_000);
  const localInput = (value: Date) => {
    const local = new Date(
      value.getTime() - value.getTimezoneOffset() * 60_000,
    );
    return local.toISOString().slice(0, 16);
  };
  const bank = await database.organization.create({
    data: {
      kind: "BLOOD_BANK",
      name: `Lifecycle bank ${suffix}`,
      license: suffix,
      address: "Synthetic street",
      city: "Test city",
      phone: "+910000000011",
      status: "VERIFIED",
      appointmentSlots: {
        create: { startsAt: future(2), endsAt: future(3), capacity: 1 },
      },
    },
  });
  const hospital = await database.organization.create({
    data: {
      kind: "HOSPITAL",
      name: `Lifecycle hospital ${suffix}`,
      license: suffix,
      address: "Synthetic street",
      city: "Test city",
      phone: "+910000000012",
      status: "VERIFIED",
    },
  });
  const donorEmail = `lifecycle-donor-${suffix}@bbms.test`;
  const bankEmail = `lifecycle-bank-${suffix}@bbms.test`;
  const reviewerEmail = `lifecycle-reviewer-${suffix}@bbms.test`;
  const hospitalEmail = `lifecycle-hospital-${suffix}@bbms.test`;
  const createUser = (email: string, name: string, role: "DONOR" | "PATIENT") =>
    database.user.create({
      data: {
        email,
        name,
        role,
        passwordHash,
        phone: "+910000000013",
        consentedAt: now,
        emailVerifiedAt: now,
      },
    });
  try {
    const donor = await createUser(
      donorEmail,
      `Lifecycle donor ${suffix}`,
      "DONOR",
    );
    await database.notification.create({
      data: {
        userId: donor.id,
        eventKey: `synthetic-camp:${suffix}`,
        title: "Camp registration confirmed",
        message: "Open donation camps to view your registration.",
      },
    });
    const staff = await createUser(
      bankEmail,
      `Lifecycle bank staff ${suffix}`,
      "PATIENT",
    );
    const hospitalStaff = await createUser(
      hospitalEmail,
      `Lifecycle hospital staff ${suffix}`,
      "PATIENT",
    );
    const reviewer = await createUser(
      reviewerEmail,
      `Lifecycle reviewer ${suffix}`,
      "PATIENT",
    );
    await database.membership.create({
      data: {
        userId: staff.id,
        organizationId: bank.id,
        role: "BLOOD_BANK_ADMIN",
        grants: {
          create: [
            "DONOR_SCREEN",
            "LAB_RESULTS",
            "CLINICAL_RELEASE",
            "CLINICAL_ISSUE",
          ].map((permission) => ({
            permission: permission as
              | "DONOR_SCREEN"
              | "LAB_RESULTS"
              | "CLINICAL_RELEASE"
              | "CLINICAL_ISSUE",
          })),
        },
      },
    });
    await database.membership.create({
      data: {
        userId: hospitalStaff.id,
        organizationId: hospital.id,
        role: "HOSPITAL_STAFF",
      },
    });
    await database.membership.create({
      data: {
        userId: reviewer.id,
        organizationId: bank.id,
        role: "BLOOD_BANK_ADMIN",
        grants: { create: { permission: "CLINICAL_RELEASE" } },
      },
    });
    async function login(email: string) {
      await page.goto("/login");
      await page.getByLabel("Email address").fill(email);
      await page.getByLabel("Password", { exact: true }).fill(password);
      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(
        page.getByRole("heading", { name: "Your dashboard" }),
      ).toBeVisible();
    }
    async function logout() {
      await page.getByRole("button", { name: "Sign out" }).click();
      await expect(
        page.getByRole("heading", { name: "Sign in" }),
      ).toBeVisible();
    }
    async function workspace(name: string, tab: string) {
      await page.getByRole("link", { name: new RegExp(name) }).click();
      await page.getByRole("button", { name: tab, exact: true }).click();
    }
    async function confirmAction(button: string, currentPage: Page) {
      currentPage.once("dialog", (dialog) => dialog.accept());
      await currentPage
        .getByRole("button", { name: button, exact: true })
        .click();
    }

    await login(donorEmail);
    await page.getByRole("link", { name: "1 unread notifications" }).click();
    await expect(page.getByText("Camp registration confirmed")).toBeVisible();
    await page.getByLabel("Language").selectOption("hi");
    await expect(page.getByText("शिविर पंजीकरण की पुष्टि हुई")).toBeVisible();
    await page.locator("nav select").selectOption("te");
    await expect(page.getByText("శిబిర నమోదు నిర్ధారించబడింది")).toBeVisible();
    await page.locator("nav select").selectOption("en");
    await page.getByRole("link", { name: "Dashboard", exact: true }).click();
    await page.getByRole("link", { name: "Open donor portal" }).click();
    await page
      .getByRole("combobox", { name: "Blood bank", exact: true })
      .selectOption({ label: `${bank.name} · Test city` });
    await page.getByRole("button", { name: "Book slot" }).click();
    await expect(page.getByText(bank.name, { exact: true })).toBeVisible();
    await logout();

    await login(bankEmail);
    await page.getByRole("link", { name: /Lifecycle bank/ }).click();
    await expect(
      page.getByRole("heading", { name: "Laboratory overview" }),
    ).toBeVisible();
    await page.getByLabel("Language").selectOption("hi");
    await expect(
      page.getByRole("heading", { name: "प्रयोगशाला अवलोकन" }),
    ).toBeVisible();
    await expect(page.getByLabel("रिपोर्ट की अवधि")).toBeVisible();
    await page.locator("nav select").selectOption("te");
    await expect(
      page.getByRole("heading", { name: "ప్రయోగశాల అవలోకనం" }),
    ).toBeVisible();
    await expect(page.getByLabel("నివేదిక వ్యవధి")).toBeVisible();
    await page.locator("nav select").selectOption("en");
    await page
      .getByRole("button", { name: "Appointments", exact: true })
      .click();
    await page.getByRole("button", { name: "Open appointment" }).click();
    await page
      .getByLabel("Assessment reference or reason")
      .fill("Synthetic staff decision");
    await page.getByRole("button", { name: "Record assessment" }).click();
    await expect(
      page.getByRole("heading", { name: "Record collection" }),
    ).toBeVisible();
    await page
      .getByLabel("Collection location")
      .fill("Synthetic collection room");
    await page
      .getByLabel("Storage location", { exact: true })
      .fill("Synthetic storage");
    await page
      .getByRole("button", { name: "Record collection and quarantine unit" })
      .click();
    let code = "";
    await expect
      .poll(async () => {
        const result = await database.bloodUnit.findFirst({
          where: {
            organizationId: bank.id,
            donation: { donor: { userId: donor.id } },
          },
        });
        code = result?.code ?? "";
        return code;
      })
      .not.toBe("");
    await page.getByRole("button", { name: "Inventory", exact: true }).click();
    for (const failure of ["NotAllowedError", "NotFoundError"]) {
      await page.evaluate((name) => {
        Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
          configurable: true,
          value: async () => {
            throw new DOMException("Synthetic camera failure", name);
          },
        });
      }, failure);
      await page.getByRole("button", { name: "Scan QR code" }).click();
      await expect(page.getByRole("alert")).toContainText(
        "Camera access is unavailable. Search using the unit ID.",
      );
    }
    await page.getByLabel("Unit ID", { exact: true }).fill(code);
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await page
      .getByRole("button", { name: "Details", exact: true })
      .first()
      .click();
    await expect(
      page.getByRole("img", { name: `QR code for ${code}` }),
    ).toBeVisible();
    await page.getByLabel("Language").selectOption("hi");
    await expect(
      page.getByRole("img", { name: `${code} के लिए क्यूआर कोड` }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "क्यूआर कोड स्कैन करें" }),
    ).toBeVisible();
    await page.locator("nav select").selectOption("te");
    await expect(
      page.getByRole("img", { name: `${code} కోసం క్యూఆర్ కోడ్` }),
    ).toBeVisible();
    await page.locator("nav select").selectOption("en");
    const qrImage = await page
      .getByRole("img", { name: `QR code for ${code}` })
      .getAttribute("src");
    if (!qrImage) throw new Error("Expected a generated QR image.");
    // A synthetic video stream exercises the browser's QR decoder without a
    // physical camera or access to any personal media.
    await page.evaluate(async (source) => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = 640;
      canvas.height = 480;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas unavailable.");
      const draw = () => {
        context.fillStyle = "white";
        context.fillRect(0, 0, 640, 480);
        context.imageSmoothingEnabled = false;
        context.drawImage(image, 140, 60, 360, 360);
      };
      Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
        configurable: true,
        value: async () => {
          draw();
          const stream = canvas.captureStream(15);
          const timer = window.setInterval(draw, 100);
          stream
            .getVideoTracks()[0]
            ?.addEventListener("ended", () => window.clearInterval(timer));
          return stream;
        },
      });
    }, qrImage);
    await page
      .getByRole("button", { name: "Appointments", exact: true })
      .click();
    await page.getByRole("button", { name: "Inventory", exact: true }).click();
    await expect(
      page.getByRole("img", { name: `QR code for ${code}` }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "Scan QR code" }).click();
    await expect(
      page.getByRole("img", { name: `QR code for ${code}` }),
    ).toBeVisible({ timeout: 15_000 });
    await page.getByLabel("Recorded blood group").selectOption("O_POS");
    await page.getByLabel("Lab reference").fill("Synthetic lab record");
    await page
      .getByRole("button", { name: "Record laboratory result" })
      .click();
    await expect(
      page.getByRole("button", { name: "Authorize release" }),
    ).toBeVisible();
    await page
      .getByLabel("Approval reference")
      .fill("Synthetic release authorization");
    await page.getByLabel("Staff-approved expiry").fill(localInput(future(24)));
    await confirmAction("Authorize release", page);
    await expect
      .poll(
        async () =>
          (await database.bloodUnit.findUnique({ where: { code } }))?.status,
      )
      .toBe("AVAILABLE");
    await page
      .getByRole("button", { name: "Reconciliation", exact: true })
      .click();
    await page.getByLabel("Blood unit ID").fill(code);
    await page
      .getByRole("combobox", { name: "Physical count" })
      .selectOption("false");
    await page.getByLabel("Verification reason").fill("Synthetic stock check");
    await page.getByRole("button", { name: "Record verification" }).click();
    await expect(page.getByText("Synthetic stock check")).toBeVisible();
    await logout();
    await login(reviewerEmail);
    await workspace("Lifecycle bank", "Reconciliation");
    await page
      .getByRole("combobox", { name: "Decision" })
      .selectOption("reject");
    await page
      .getByLabel("Decision reason")
      .fill("Synthetic recount found the unit");
    await confirmAction("Review adjustment", page);
    await expect
      .poll(async () => {
        const check = await database.inventoryCheck.findFirst({
          where: { organizationId: bank.id, unit: { code } },
        });
        return check?.status;
      })
      .toBe("REJECTED");
    await page.getByLabel("Language").selectOption("hi");
    await expect(
      page.getByRole("heading", { name: "भौतिक भंडार सत्यापन" }),
    ).toBeVisible();
    await expect(page.getByText("अस्वीकृत", { exact: false })).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "भौतिक भंडार सत्यापन" }),
    ).toBeVisible();
    await page.locator("nav select").selectOption("te");
    await expect(
      page.getByRole("heading", { name: "భౌతిక నిల్వ ధృవీకరణ" }),
    ).toBeVisible();
    await page.locator("nav select").selectOption("en");
    await logout();

    await login(hospitalEmail);
    await workspace("Lifecycle hospital", "Requests");
    await page
      .getByRole("combobox", { name: "Blood bank", exact: true })
      .selectOption({ label: bank.name });
    await page.getByLabel("Internal patient reference").fill("SYNTHETIC");
    await page.getByLabel("Requested blood group").selectOption("O_POS");
    await page.getByLabel("Required by").fill(localInput(future(6)));
    await page.getByRole("button", { name: "Submit requisition" }).click();
    let reference = "";
    await expect
      .poll(async () => {
        const result = await database.bloodRequest.findFirst({
          where: { submittedBy: hospitalStaff.id },
        });
        reference = result?.reference ?? "";
        return reference;
      })
      .not.toBe("");
    await logout();

    await login(bankEmail);
    await workspace("Lifecycle bank", "Requests");
    await page
      .locator("div")
      .filter({ has: page.getByText(reference, { exact: true }) })
      .filter({ has: page.getByRole("button", { name: "View request" }) })
      .last()
      .getByRole("button", { name: "View request" })
      .click();
    await page
      .getByRole("combobox", { name: "Decision" })
      .selectOption("APPROVED");
    await page.getByRole("button", { name: "Save decision" }).click();
    await page.getByRole("button", { name: "Reserve units" }).click();
    await page
      .getByRole("button", { name: "Crossmatches", exact: true })
      .click();
    await page
      .getByRole("button", { name: "View crossmatch history" })
      .first()
      .click();
    await page.getByLabel("Laboratory reference").fill("Synthetic crossmatch");
    await page.getByRole("button", { name: "Record crossmatch" }).click();
    await expect(page.getByText("Synthetic crossmatch")).toBeVisible();
    await page.getByRole("button", { name: "Requests", exact: true }).click();
    await page
      .locator("div")
      .filter({ has: page.getByText(reference, { exact: true }) })
      .filter({ has: page.getByRole("button", { name: "View request" }) })
      .last()
      .getByRole("button", { name: "View request" })
      .click();
    await page
      .getByLabel("Recorded compatibility and approval reference")
      .fill("Synthetic issue authorization");
    await confirmAction("Authorize issue and dispatch", page);
    await expect
      .poll(
        async () =>
          (await database.bloodUnit.findUnique({ where: { code } }))?.status,
      )
      .toBe("ISSUED");
    await logout();

    await login(hospitalEmail);
    await workspace("Lifecycle hospital", "Requests");
    await page
      .locator("div")
      .filter({ has: page.getByText(reference, { exact: true }) })
      .filter({ has: page.getByRole("button", { name: "View request" }) })
      .last()
      .getByRole("button", { name: "View request" })
      .click();
    await confirmAction("Confirm receipt", page);
    await expect
      .poll(
        async () =>
          (await database.bloodRequest.findUnique({ where: { reference } }))
            ?.status,
      )
      .toBe("FULFILLED");
  } finally {
    await database.$disconnect();
  }
});
