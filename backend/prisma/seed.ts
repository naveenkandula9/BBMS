import { randomBytes } from "node:crypto";
import { connectDatabase } from "../src/config/database.js";
import { loadConfig } from "../src/config/env.js";
import { hashPassword } from "../src/modules/auth/service.js";

const config = loadConfig();
if (
  config.NODE_ENV !== "development" ||
  !["127.0.0.1", "localhost", "mysql"].includes(
    new URL(config.DATABASE_URL).hostname,
  )
) {
  throw new Error(
    "The demo seed is restricted to the local development database.",
  );
}

const database = connectDatabase(config.DATABASE_URL);
const password =
  process.env.BBMS_DEMO_PASSWORD || randomBytes(18).toString("base64url");
const passwordHash = await hashPassword(password);
const now = new Date();

try {
  await database.$transaction(async (tx) => {
    const bank = await tx.organization.upsert({
      where: { kind_license: { kind: "BLOOD_BANK", license: "DEMO-BB-001" } },
      update: {},
      create: {
        kind: "BLOOD_BANK",
        license: "DEMO-BB-001",
        name: "Central Demonstration Blood Bank",
        city: "Hyderabad",
        address: "1 Demo Avenue",
        phone: "+910000000001",
        latitude: 17.385,
        longitude: 78.4867,
        status: "VERIFIED",
        verifiedAt: now,
      },
    });
    await tx.organization.upsert({
      where: { kind_license: { kind: "BLOOD_BANK", license: "DEMO-BB-002" } },
      update: {},
      create: {
        kind: "BLOOD_BANK",
        license: "DEMO-BB-002",
        name: "North Demonstration Blood Bank",
        city: "Secunderabad",
        address: "2 Demo Avenue",
        phone: "+910000000002",
        latitude: 17.4399,
        longitude: 78.4983,
        status: "VERIFIED",
        verifiedAt: now,
      },
    });
    const hospital = await tx.organization.upsert({
      where: { kind_license: { kind: "HOSPITAL", license: "DEMO-HP-001" } },
      update: {},
      create: {
        kind: "HOSPITAL",
        license: "DEMO-HP-001",
        name: "Central Demonstration Hospital",
        city: "Hyderabad",
        address: "3 Demo Avenue",
        phone: "+910000000003",
        status: "VERIFIED",
        verifiedAt: now,
      },
    });
    await tx.organization.upsert({
      where: { kind_license: { kind: "HOSPITAL", license: "DEMO-HP-002" } },
      update: {},
      create: {
        kind: "HOSPITAL",
        license: "DEMO-HP-002",
        name: "North Demonstration Hospital",
        city: "Secunderabad",
        address: "4 Demo Avenue",
        phone: "+910000000004",
        status: "VERIFIED",
        verifiedAt: now,
      },
    });
    const accounts = [
      { handle: "admin", name: "Platform Administrator", role: "SUPER_ADMIN" },
      {
        handle: "bank",
        name: "Blood Bank Administrator",
        role: "PATIENT",
        organizationId: bank.id,
        membershipRole: "BLOOD_BANK_ADMIN",
      },
      {
        handle: "lab",
        name: "Laboratory Technician",
        role: "PATIENT",
        organizationId: bank.id,
        membershipRole: "LAB_TECHNICIAN",
      },
      {
        handle: "hospital",
        name: "Hospital Staff",
        role: "PATIENT",
        organizationId: hospital.id,
        membershipRole: "HOSPITAL_STAFF",
      },
      { handle: "donor", name: "Demo Donor", role: "DONOR" },
      { handle: "patient", name: "Demo Public User", role: "PATIENT" },
    ] as const;
    for (const account of accounts) {
      const email = `${account.handle}@bbms.test`;
      const user = await tx.user.upsert({
        where: { email },
        update: { passwordHash },
        create: {
          email,
          name: account.name,
          phone: "+910000000010",
          role: account.role,
          passwordHash,
          consentedAt: now,
          emailVerifiedAt: now,
        },
      });
      if ("organizationId" in account) {
        const permissions =
          account.handle === "bank"
            ? (["DONOR_SCREEN", "CLINICAL_RELEASE", "CLINICAL_ISSUE"] as const)
            : account.handle === "lab"
              ? (["LAB_RESULTS"] as const)
              : [];
        const member = await tx.membership.upsert({
          where: {
            userId_organizationId: {
              userId: user.id,
              organizationId: account.organizationId,
            },
          },
          update: {},
          create: {
            userId: user.id,
            organizationId: account.organizationId,
            role: account.membershipRole,
          },
        });
        for (const permission of permissions)
          await tx.membershipPermission.upsert({
            where: {
              membershipId_permission: { membershipId: member.id, permission },
            },
            update: {},
            create: { membershipId: member.id, permission },
          });
      }
      await tx.session.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: now },
      });
    }
    const sample = await tx.systemSetting.findUnique({
      where: { key: "demoWorkflowFixture" },
    });
    if (!sample) {
      const donorAccount = await tx.user.findUniqueOrThrow({
        where: { email: "donor@bbms.test" },
      });
      const labAccount = await tx.user.findUniqueOrThrow({
        where: { email: "lab@bbms.test" },
      });
      const bankAccount = await tx.user.findUniqueOrThrow({
        where: { email: "bank@bbms.test" },
      });
      const hospitalAccount = await tx.user.findUniqueOrThrow({
        where: { email: "hospital@bbms.test" },
      });
      const donor = await tx.donorProfile.upsert({
        where: { userId: donorAccount.id },
        update: {},
        create: {
          userId: donorAccount.id,
          city: bank.city,
          bloodGroup: "O_POS",
        },
      });
      const day = 86_400_000;
      const collectedAt = new Date(now.getTime() - day);
      const earlier = new Date(collectedAt.getTime() - 30 * 60_000);
      const slot = await tx.appointmentSlot.create({
        data: {
          organizationId: bank.id,
          startsAt: earlier,
          endsAt: collectedAt,
          capacity: 3,
          booked: 1,
        },
      });
      const appointment = await tx.appointment.create({
        data: { donorId: donor.id, slotId: slot.id, status: "COMPLETED" },
      });
      const screening = await tx.donorScreening.create({
        data: {
          appointmentId: appointment.id,
          actorId: bankAccount.id,
          reason: "Synthetic eligibility assessment",
          outcome: "ELIGIBLE",
          createdAt: earlier,
        },
      });
      const donation = await tx.donation.create({
        data: {
          appointmentId: appointment.id,
          screeningId: screening.id,
          collectionCode: "COL-DEMO-001",
          collectedAt,
          location: "Demo collection room",
          donorId: donor.id,
          organizationId: bank.id,
          recordedBy: bankAccount.id,
        },
      });
      const unit = await tx.bloodUnit.create({
        data: {
          code: "BB-000000000000000000000001",
          donationId: donation.id,
          organizationId: bank.id,
          status: "AVAILABLE",
          component: "WHOLE_BLOOD",
          bloodGroup: "O_POS",
          storageLocation: "DEMO-A",
          expiresAt: new Date(now.getTime() + 5 * day),
          releasedAt: now,
        },
      });
      const result = await tx.labResult.create({
        data: {
          unitId: unit.id,
          organizationId: bank.id,
          actorId: labAccount.id,
          outcome: "CLEARED",
          bloodGroup: "O_POS",
          reference: "SYNTHETIC-LAB-001",
        },
      });
      await tx.clinicalAuthorization.create({
        data: {
          unitId: unit.id,
          actorId: bankAccount.id,
          labResultId: result.id,
          action: "RELEASE",
          reference: "SYNTHETIC-RELEASE-001",
        },
      });
      await tx.inventoryMovement.createMany({
        data: [
          {
            unitId: unit.id,
            organizationId: bank.id,
            actorId: bankAccount.id,
            toStatus: "QUARANTINED",
            reason: "Synthetic collection",
            createdAt: collectedAt,
          },
          {
            unitId: unit.id,
            organizationId: bank.id,
            actorId: labAccount.id,
            fromStatus: "QUARANTINED",
            toStatus: "UNDER_TESTING",
            reason: "Synthetic screening",
          },
          {
            unitId: unit.id,
            organizationId: bank.id,
            actorId: bankAccount.id,
            fromStatus: "UNDER_TESTING",
            toStatus: "AVAILABLE",
            reason: "Synthetic authorized release",
          },
        ],
      });
      await tx.bloodRequest.create({
        data: {
          reference: "REQ-DEMO-001",
          bankId: bank.id,
          hospitalId: hospital.id,
          submittedBy: hospitalAccount.id,
          patientRef: "SYNTHETIC-PATIENT-001",
          quantity: 1,
          bloodGroup: "O_POS",
          component: "WHOLE_BLOOD",
          requiredAt: new Date(now.getTime() + 2 * day),
        },
      });
      await tx.appointmentSlot.create({
        data: {
          organizationId: bank.id,
          startsAt: new Date(now.getTime() + day),
          endsAt: new Date(now.getTime() + day + 3600_000),
          capacity: 8,
        },
      });
      await tx.donationCamp.create({
        data: {
          organizationId: bank.id,
          name: "Community Donation Demo",
          venue: "Demo Community Centre",
          city: bank.city,
          organizer: bank.name,
          startsAt: new Date(now.getTime() + 7 * day),
          endsAt: new Date(now.getTime() + 7 * day + 4 * 3600_000),
          capacity: 40,
        },
      });
      await tx.notification.create({
        data: {
          userId: bankAccount.id,
          eventKey: "demo-welcome",
          title: "Demo requisition awaiting review",
          message:
            "Open the organization workspace to review the synthetic requisition.",
        },
      });
      await tx.systemSetting.create({
        data: { key: "demoWorkflowFixture", value: true },
      });
    }
  });
  console.log(
    "Demo accounts: admin, bank, lab, hospital, donor, patient (all @bbms.test).",
  );
  console.log(`Demo password for this seed run: ${password}`);
} finally {
  await database.$disconnect();
}
