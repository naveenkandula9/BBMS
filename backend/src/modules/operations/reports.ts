import PDFDocument from "pdfkit";
import { Router } from "express";
import { z } from "zod";
import type { PrismaClient } from "../../generated/prisma/client.js";
import type { AuthService } from "../auth/service.js";
import { organizationAccess } from "../organizations/access.js";
import { ApiError } from "../../middleware/errors.js";
import { recordAudit } from "../audit/record.js";

const kinds = [
  "inventory",
  "donors",
  "donations",
  "requests",
  "camps",
  "wastage",
  "performance",
  "movements",
  "laboratory",
  "reconciliation",
] as const;
const date = z.iso
  .date()
  .transform((value) => new Date(`${value}T00:00:00.000Z`));

export function reportRoutes(database: PrismaClient, auth: AuthService) {
  const router = Router();
  router.get(
    "/organizations/:organizationId/reports/:kind",
    async (request, response) => {
      const { user } = await auth.authenticate(request.get("Authorization"));
      const organizationId = z.uuid().parse(request.params.organizationId);
      const kind = z.enum(kinds).parse(request.params.kind);
      const input = z
        .object({ from: date, to: date, format: z.enum(["csv", "pdf"]) })
        .parse(request.query);
      if (
        input.to < input.from ||
        input.to.getTime() - input.from.getTime() > 366 * 86_400_000
      )
        throw new ApiError(
          422,
          "INVALID_DATE_RANGE",
          "Choose a date range of no more than one year.",
        );
      const member = await organizationAccess(
        database,
        user.id,
        organizationId,
        {
          roles: ["BLOOD_BANK_ADMIN", "LAB_TECHNICIAN"],
          permission: kind === "laboratory" ? "LAB_RESULTS" : undefined,
        },
      );
      if (kind !== "laboratory" && member.role !== "BLOOD_BANK_ADMIN")
        throw new ApiError(
          403,
          "FORBIDDEN",
          "You do not have permission to perform this action.",
        );
      const period = {
        gte: input.from,
        lt: new Date(input.to.getTime() + 86_400_000),
      };
      const limit = 5001;
      let columns: string[];
      let rows: string[][];
      const utc = (value: Date | null) => (value ? value.toISOString() : "");
      if (kind === "inventory" || kind === "wastage") {
        const units = await database.bloodUnit.findMany({
          where: {
            organizationId,
            ...(kind === "wastage" ? { updatedAt: period } : {}),
            ...(kind === "wastage"
              ? {
                  OR: [
                    { status: { in: ["EXPIRED", "DISCARDED"] } },
                    { status: "AVAILABLE", expiresAt: { lte: new Date() } },
                  ],
                }
              : {}),
          },
          include: {
            reconciliationChecks: {
              where: { status: "ADJUSTMENT_REQUESTED" },
              select: { id: true },
              take: 1,
            },
          },
          orderBy: { code: "asc" },
          take: limit,
        });
        columns = [
          "Unit ID",
          "Group",
          "Component",
          "Status",
          "Expiry UTC",
          "Storage",
        ];
        rows = units.map((unit) => [
          unit.code,
          unit.bloodGroup ?? "",
          unit.component,
          unit.status === "AVAILABLE" &&
          unit.expiresAt &&
          unit.expiresAt <= new Date()
            ? "EXPIRED"
            : unit.reconciliationChecks.length
              ? "ADJUSTMENT_PENDING"
              : unit.status,
          utc(unit.expiresAt),
          unit.storageLocation,
        ]);
      } else if (kind === "donors") {
        const donors = await database.donorProfile.findMany({
          where: {
            appointments: {
              some: { slot: { organizationId }, createdAt: period },
            },
          },
          select: {
            id: true,
            city: true,
            bloodGroup: true,
            available: true,
            user: { select: { name: true } },
          },
          take: limit,
          orderBy: { id: "asc" },
        });
        columns = ["Donor ID", "Name", "City", "Group", "Available"];
        rows = donors.map((donor) => [
          donor.id,
          donor.user.name,
          donor.city ?? "",
          donor.bloodGroup ?? "",
          String(donor.available),
        ]);
      } else if (kind === "donations") {
        const donations = await database.donation.findMany({
          where: { organizationId, collectedAt: period },
          select: {
            collectionCode: true,
            collectedAt: true,
            location: true,
            donor: { select: { id: true } },
          },
          take: limit,
          orderBy: { collectedAt: "asc" },
        });
        columns = ["Collection ID", "Donor ID", "Collected UTC", "Location"];
        rows = donations.map((entry) => [
          entry.collectionCode,
          entry.donor.id,
          utc(entry.collectedAt),
          entry.location,
        ]);
      } else if (kind === "requests") {
        const requests = await database.bloodRequest.findMany({
          where: { bankId: organizationId, createdAt: period },
          select: {
            reference: true,
            createdAt: true,
            status: true,
            quantity: true,
            bloodGroup: true,
            component: true,
            hospital: { select: { name: true } },
          },
          take: limit,
          orderBy: { createdAt: "asc" },
        });
        columns = [
          "Reference",
          "Hospital",
          "Created UTC",
          "Group",
          "Component",
          "Quantity",
          "Status",
        ];
        rows = requests.map((entry) => [
          entry.reference,
          entry.hospital.name,
          utc(entry.createdAt),
          entry.bloodGroup,
          entry.component,
          String(entry.quantity),
          entry.status,
        ]);
      } else if (kind === "camps") {
        const camps = await database.donationCamp.findMany({
          where: { organizationId, startsAt: period },
          select: {
            name: true,
            venue: true,
            startsAt: true,
            capacity: true,
            booked: true,
            _count: {
              select: {
                registrations: { where: { attendedAt: { not: null } } },
              },
            },
          },
          take: limit,
          orderBy: { startsAt: "asc" },
        });
        columns = [
          "Camp",
          "Venue",
          "Starts UTC",
          "Capacity",
          "Registered",
          "Attended",
        ];
        rows = camps.map((entry) => [
          entry.name,
          entry.venue,
          utc(entry.startsAt),
          String(entry.capacity),
          String(entry.booked),
          String(entry._count.registrations),
        ]);
      } else if (kind === "movements") {
        const movements = await database.inventoryMovement.findMany({
          where: { organizationId, createdAt: period },
          select: {
            createdAt: true,
            fromStatus: true,
            toStatus: true,
            reason: true,
            unit: { select: { code: true } },
          },
          take: limit,
          orderBy: { createdAt: "asc" },
        });
        columns = ["Unit ID", "Date UTC", "From", "To", "Reason"];
        rows = movements.map((entry) => [
          entry.unit.code,
          utc(entry.createdAt),
          entry.fromStatus ?? "",
          entry.toStatus,
          entry.reason,
        ]);
      } else if (kind === "reconciliation") {
        const checks = await database.inventoryCheck.findMany({
          where: { organizationId, createdAt: period },
          select: {
            createdAt: true,
            recordedStatus: true,
            observedPresent: true,
            status: true,
            reason: true,
            reviewReason: true,
            reviewedAt: true,
            requestedBy: true,
            reviewedBy: true,
            unit: { select: { code: true } },
          },
          take: limit,
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        });
        columns = [
          "Unit ID",
          "Checked UTC",
          "Recorded",
          "Physical",
          "Decision",
          "Reason",
          "Requested by",
          "Reviewed by",
          "Review UTC",
          "Review reason",
        ];
        rows = checks.map((entry) => [
          entry.unit.code,
          utc(entry.createdAt),
          entry.recordedStatus,
          entry.observedPresent ? "Present" : "Missing",
          entry.status,
          entry.reason,
          entry.requestedBy,
          entry.reviewedBy ?? "",
          utc(entry.reviewedAt),
          entry.reviewReason ?? "",
        ]);
      } else if (kind === "laboratory") {
        const results = await database.labResult.findMany({
          where: { organizationId, createdAt: period },
          select: {
            createdAt: true,
            reference: true,
            bloodGroup: true,
            outcome: true,
            unit: { select: { code: true } },
          },
          take: limit,
          orderBy: { createdAt: "asc" },
        });
        columns = ["Unit ID", "Date UTC", "Group", "Outcome", "Reference"];
        rows = results.map((entry) => [
          entry.unit.code,
          utc(entry.createdAt),
          entry.bloodGroup,
          entry.outcome,
          entry.reference,
        ]);
      } else {
        const [donations, requests, fulfilled, discarded] = await Promise.all([
          database.donation.count({
            where: { organizationId, collectedAt: period },
          }),
          database.bloodRequest.count({
            where: { bankId: organizationId, createdAt: period },
          }),
          database.bloodRequest.count({
            where: {
              bankId: organizationId,
              status: "FULFILLED",
              createdAt: period,
            },
          }),
          database.inventoryMovement.count({
            where: { organizationId, toStatus: "DISCARDED", createdAt: period },
          }),
        ]);
        columns = ["Measure", "Count"];
        rows = [
          ["Donations", String(donations)],
          ["Requests", String(requests)],
          ["Fulfilled requests", String(fulfilled)],
          ["Disposals", String(discarded)],
        ];
      }
      if (rows.length >= limit)
        throw new ApiError(
          422,
          "REPORT_TOO_LARGE",
          kind === "inventory"
            ? "The inventory snapshot exceeds 5,000 units; a narrower snapshot filter is not available."
            : "Choose a shorter date range for this report.",
        );
      const generated = new Date().toISOString();
      await recordAudit(database, {
        actorId: user.id,
        organizationId,
        action: "REPORT_GENERATED",
        entityType: "Report",
        requestId: String(request.id),
        metadata: { kind, format: input.format },
      });
      response.setHeader("Cache-Control", "no-store");
      response.setHeader(
        "Content-Disposition",
        `attachment; filename="bbms-${kind}.${input.format}"`,
      );
      if (input.format === "csv") {
        const escape = (value: string) =>
          `"${(/^[\s]*[=+\-@\t\r]/.test(value) ? `'${value}` : value).replaceAll('"', '""')}"`;
        response.type("text/csv").send(
          [
            ["Organization", member.organization.name],
            ["Report", kind],
            ["Generated UTC", generated],
            ...(kind === "inventory"
              ? [
                  [
                    "Scope",
                    "Current inventory snapshot; date filter not applied",
                  ],
                ]
              : [
                  ["From UTC", input.from.toISOString()],
                  ["Through UTC", input.to.toISOString().slice(0, 10)],
                ]),
            [],
            columns,
            ...rows,
          ]
            .map((line) => line.map(escape).join(","))
            .join("\r\n"),
        );
        return;
      }
      response.type("application/pdf");
      const pdf = new PDFDocument({
        margin: 40,
        size: "A4",
        layout: "landscape",
        bufferPages: true,
      });
      pdf.pipe(response);
      pdf.fontSize(16).text(`${member.organization.name} — ${kind}`);
      pdf
        .fontSize(9)
        .text(
          kind === "inventory"
            ? `Generated ${generated} | Current inventory snapshot; date filter not applied`
            : `Generated ${generated} | ${input.from.toISOString().slice(0, 10)} to ${input.to.toISOString().slice(0, 10)} UTC`,
        )
        .moveDown();
      const width = (pdf.page.width - 80) / columns.length;
      const draw = (line: string[], header = false) => {
        pdf.font(header ? "Helvetica-Bold" : "Helvetica").fontSize(8);
        const height = Math.max(
          20,
          ...line.map(
            (value) => pdf.heightOfString(value, { width: width - 8 }) + 8,
          ),
        );
        if (pdf.y + height > pdf.page.height - 55) {
          pdf.addPage();
          if (!header) draw(columns, true);
          pdf.font(header ? "Helvetica-Bold" : "Helvetica").fontSize(8);
        }
        const y = pdf.y;
        line.forEach((value, index) =>
          pdf.text(value, 40 + index * width, y, {
            width: width - 8,
            height: height - 4,
            ellipsis: true,
          }),
        );
        pdf.y = y + height;
      };
      draw(columns, true);
      if (!rows.length)
        pdf
          .font("Helvetica")
          .fontSize(8)
          .text("No records found for the selected period.", 40, pdf.y + 4);
      for (const row of rows) draw(row);
      const pages = pdf.bufferedPageRange();
      for (let page = 0; page < pages.count; page++) {
        pdf.switchToPage(page);
        const bottomMargin = pdf.page.margins.bottom;
        // Footers live below the content margin; keep PDFKit from adding a page.
        pdf.page.margins.bottom = 0;
        pdf
          .font("Helvetica")
          .fontSize(8)
          .text(
            `Page ${page + 1} of ${pages.count}`,
            40,
            pdf.page.height - 35,
            { align: "right", width: pdf.page.width - 80, lineBreak: false },
          );
        pdf.page.margins.bottom = bottomMargin;
      }
      pdf.end();
    },
  );
  return router;
}
