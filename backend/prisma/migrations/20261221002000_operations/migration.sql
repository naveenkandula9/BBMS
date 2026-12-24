-- CreateTable
CREATE TABLE `DonorProfile` (
    `id` CHAR(36) NOT NULL,
    `userId` CHAR(36) NOT NULL,
    `bloodGroup` ENUM('A_POS', 'A_NEG', 'B_POS', 'B_NEG', 'AB_POS', 'AB_NEG', 'O_POS', 'O_NEG') NULL,
    `address` VARCHAR(280) NULL,
    `city` VARCHAR(100) NULL,
    `available` BOOLEAN NOT NULL DEFAULT false,
    `contactAllowed` BOOLEAN NOT NULL DEFAULT false,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `DonorProfile_userId_key`(`userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `DonorConsent` (
    `id` CHAR(36) NOT NULL,
    `donorId` CHAR(36) NOT NULL,
    `contactAllowed` BOOLEAN NOT NULL,
    `recordedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `DonorConsent_donorId_recordedAt_idx`(`donorId`, `recordedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `AppointmentSlot` (
    `id` CHAR(36) NOT NULL,
    `organizationId` CHAR(36) NOT NULL,
    `startsAt` DATETIME(3) NOT NULL,
    `endsAt` DATETIME(3) NOT NULL,
    `capacity` INTEGER NOT NULL,
    `booked` INTEGER NOT NULL DEFAULT 0,
    `cancelledAt` DATETIME(3) NULL,

    INDEX `AppointmentSlot_organizationId_cancelledAt_startsAt_idx`(`organizationId`, `cancelledAt`, `startsAt`),
    UNIQUE INDEX `AppointmentSlot_organizationId_startsAt_key`(`organizationId`, `startsAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Appointment` (
    `id` CHAR(36) NOT NULL,
    `donorId` CHAR(36) NOT NULL,
    `slotId` CHAR(36) NOT NULL,
    `status` ENUM('BOOKED', 'CANCELLED', 'COMPLETED') NOT NULL DEFAULT 'BOOKED',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `Appointment_slotId_status_idx`(`slotId`, `status`),
    UNIQUE INDEX `Appointment_donorId_slotId_key`(`donorId`, `slotId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `DonorScreening` (
    `id` CHAR(36) NOT NULL,
    `appointmentId` CHAR(36) NOT NULL,
    `actorId` CHAR(36) NOT NULL,
    `outcome` ENUM('ELIGIBLE', 'TEMPORARILY_DEFERRED', 'PERMANENTLY_DEFERRED') NOT NULL,
    `reason` VARCHAR(500) NOT NULL,
    `deferredUntil` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `DonorScreening_appointmentId_createdAt_idx`(`appointmentId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Donation` (
    `id` CHAR(36) NOT NULL,
    `collectionCode` VARCHAR(32) NOT NULL,
    `organizationId` CHAR(36) NOT NULL,
    `donorId` CHAR(36) NOT NULL,
    `appointmentId` CHAR(36) NOT NULL,
    `screeningId` CHAR(36) NOT NULL,
    `collectedAt` DATETIME(3) NOT NULL,
    `location` VARCHAR(140) NOT NULL,
    `recordedBy` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `Donation_collectionCode_key`(`collectionCode`),
    UNIQUE INDEX `Donation_appointmentId_key`(`appointmentId`),
    UNIQUE INDEX `Donation_screeningId_key`(`screeningId`),
    INDEX `Donation_organizationId_collectedAt_idx`(`organizationId`, `collectedAt`),
    INDEX `Donation_donorId_collectedAt_idx`(`donorId`, `collectedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `BloodUnit` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(32) NOT NULL,
    `donationId` CHAR(36) NOT NULL,
    `organizationId` CHAR(36) NOT NULL,
    `parentUnitId` CHAR(36) NULL,
    `component` ENUM('WHOLE_BLOOD', 'RED_CELLS', 'PLASMA', 'PLATELETS', 'CRYOPRECIPITATE') NOT NULL,
    `bloodGroup` ENUM('A_POS', 'A_NEG', 'B_POS', 'B_NEG', 'AB_POS', 'AB_NEG', 'O_POS', 'O_NEG') NULL,
    `status` ENUM('QUARANTINED', 'UNDER_TESTING', 'AVAILABLE', 'RESERVED', 'ISSUED', 'IN_TRANSIT', 'RETURNED', 'RECALLED', 'EXPIRED', 'DISCARDED') NOT NULL DEFAULT 'QUARANTINED',
    `expiresAt` DATETIME(3) NULL,
    `storageLocation` VARCHAR(140) NOT NULL,
    `releasedAt` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `BloodUnit_code_key`(`code`),
    INDEX `BloodUnit_organizationId_status_bloodGroup_component_expires_idx`(`organizationId`, `status`, `bloodGroup`, `component`, `expiresAt`),
    INDEX `BloodUnit_status_expiresAt_idx`(`status`, `expiresAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `LabResult` (
    `id` CHAR(36) NOT NULL,
    `unitId` CHAR(36) NOT NULL,
    `actorId` CHAR(36) NOT NULL,
    `bloodGroup` ENUM('A_POS', 'A_NEG', 'B_POS', 'B_NEG', 'AB_POS', 'AB_NEG', 'O_POS', 'O_NEG') NOT NULL,
    `outcome` ENUM('CLEARED', 'REJECTED') NOT NULL,
    `reference` VARCHAR(120) NOT NULL,
    `notes` VARCHAR(500) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `LabResult_unitId_createdAt_id_idx`(`unitId`, `createdAt`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ClinicalAuthorization` (
    `id` CHAR(36) NOT NULL,
    `unitId` CHAR(36) NOT NULL,
    `labResultId` CHAR(36) NULL,
    `reservationId` CHAR(36) NULL,
    `actorId` CHAR(36) NOT NULL,
    `action` ENUM('RELEASE', 'ISSUE') NOT NULL,
    `reference` VARCHAR(120) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `ClinicalAuthorization_reservationId_key`(`reservationId`),
    INDEX `ClinicalAuthorization_unitId_action_idx`(`unitId`, `action`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `InventoryMovement` (
    `id` CHAR(36) NOT NULL,
    `unitId` CHAR(36) NOT NULL,
    `organizationId` CHAR(36) NOT NULL,
    `actorId` CHAR(36) NULL,
    `fromStatus` ENUM('QUARANTINED', 'UNDER_TESTING', 'AVAILABLE', 'RESERVED', 'ISSUED', 'IN_TRANSIT', 'RETURNED', 'RECALLED', 'EXPIRED', 'DISCARDED') NULL,
    `toStatus` ENUM('QUARANTINED', 'UNDER_TESTING', 'AVAILABLE', 'RESERVED', 'ISSUED', 'IN_TRANSIT', 'RETURNED', 'RECALLED', 'EXPIRED', 'DISCARDED') NOT NULL,
    `reason` VARCHAR(240) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `InventoryMovement_unitId_createdAt_idx`(`unitId`, `createdAt`),
    INDEX `InventoryMovement_organizationId_createdAt_idx`(`organizationId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `BloodRequest` (
    `id` CHAR(36) NOT NULL,
    `reference` VARCHAR(32) NOT NULL,
    `bankId` CHAR(36) NOT NULL,
    `hospitalId` CHAR(36) NOT NULL,
    `submittedBy` CHAR(36) NOT NULL,
    `patientRef` VARCHAR(100) NOT NULL,
    `bloodGroup` ENUM('A_POS', 'A_NEG', 'B_POS', 'B_NEG', 'AB_POS', 'AB_NEG', 'O_POS', 'O_NEG') NOT NULL,
    `component` ENUM('WHOLE_BLOOD', 'RED_CELLS', 'PLASMA', 'PLATELETS', 'CRYOPRECIPITATE') NOT NULL,
    `quantity` INTEGER NOT NULL,
    `priority` ENUM('ROUTINE', 'URGENT', 'EMERGENCY') NOT NULL DEFAULT 'ROUTINE',
    `requiredAt` DATETIME(3) NOT NULL,
    `notes` VARCHAR(500) NULL,
    `status` ENUM('PENDING', 'UNDER_REVIEW', 'APPROVED', 'PARTIALLY_RESERVED', 'RESERVED', 'PARTIALLY_FULFILLED', 'DISPATCHED', 'FULFILLED', 'REJECTED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
    `version` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `BloodRequest_reference_key`(`reference`),
    INDEX `BloodRequest_bankId_status_priority_createdAt_idx`(`bankId`, `status`, `priority`, `createdAt`),
    INDEX `BloodRequest_hospitalId_status_createdAt_idx`(`hospitalId`, `status`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `BloodReservation` (
    `id` CHAR(36) NOT NULL,
    `requestId` CHAR(36) NOT NULL,
    `unitId` CHAR(36) NOT NULL,
    `status` ENUM('ACTIVE', 'RELEASED', 'DISPATCHED', 'RECEIVED') NOT NULL DEFAULT 'ACTIVE',
    `expiresAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `BloodReservation_requestId_status_idx`(`requestId`, `status`),
    INDEX `BloodReservation_unitId_idx`(`unitId`),
    INDEX `BloodReservation_status_expiresAt_idx`(`status`, `expiresAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `DonorProfile` ADD CONSTRAINT `DonorProfile_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `DonorConsent` ADD CONSTRAINT `DonorConsent_donorId_fkey` FOREIGN KEY (`donorId`) REFERENCES `DonorProfile`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AppointmentSlot` ADD CONSTRAINT `AppointmentSlot_organizationId_fkey` FOREIGN KEY (`organizationId`) REFERENCES `Organization`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Appointment` ADD CONSTRAINT `Appointment_donorId_fkey` FOREIGN KEY (`donorId`) REFERENCES `DonorProfile`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Appointment` ADD CONSTRAINT `Appointment_slotId_fkey` FOREIGN KEY (`slotId`) REFERENCES `AppointmentSlot`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `DonorScreening` ADD CONSTRAINT `DonorScreening_appointmentId_fkey` FOREIGN KEY (`appointmentId`) REFERENCES `Appointment`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Donation` ADD CONSTRAINT `Donation_organizationId_fkey` FOREIGN KEY (`organizationId`) REFERENCES `Organization`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Donation` ADD CONSTRAINT `Donation_donorId_fkey` FOREIGN KEY (`donorId`) REFERENCES `DonorProfile`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Donation` ADD CONSTRAINT `Donation_appointmentId_fkey` FOREIGN KEY (`appointmentId`) REFERENCES `Appointment`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Donation` ADD CONSTRAINT `Donation_screeningId_fkey` FOREIGN KEY (`screeningId`) REFERENCES `DonorScreening`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `BloodUnit` ADD CONSTRAINT `BloodUnit_donationId_fkey` FOREIGN KEY (`donationId`) REFERENCES `Donation`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `BloodUnit` ADD CONSTRAINT `BloodUnit_organizationId_fkey` FOREIGN KEY (`organizationId`) REFERENCES `Organization`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `BloodUnit` ADD CONSTRAINT `BloodUnit_parentUnitId_fkey` FOREIGN KEY (`parentUnitId`) REFERENCES `BloodUnit`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `LabResult` ADD CONSTRAINT `LabResult_unitId_fkey` FOREIGN KEY (`unitId`) REFERENCES `BloodUnit`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ClinicalAuthorization` ADD CONSTRAINT `ClinicalAuthorization_unitId_fkey` FOREIGN KEY (`unitId`) REFERENCES `BloodUnit`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ClinicalAuthorization` ADD CONSTRAINT `ClinicalAuthorization_labResultId_fkey` FOREIGN KEY (`labResultId`) REFERENCES `LabResult`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ClinicalAuthorization` ADD CONSTRAINT `ClinicalAuthorization_reservationId_fkey` FOREIGN KEY (`reservationId`) REFERENCES `BloodReservation`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `InventoryMovement` ADD CONSTRAINT `InventoryMovement_unitId_fkey` FOREIGN KEY (`unitId`) REFERENCES `BloodUnit`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `BloodRequest` ADD CONSTRAINT `BloodRequest_bankId_fkey` FOREIGN KEY (`bankId`) REFERENCES `Organization`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `BloodRequest` ADD CONSTRAINT `BloodRequest_hospitalId_fkey` FOREIGN KEY (`hospitalId`) REFERENCES `Organization`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `BloodRequest` ADD CONSTRAINT `BloodRequest_submittedBy_fkey` FOREIGN KEY (`submittedBy`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `BloodReservation` ADD CONSTRAINT `BloodReservation_requestId_fkey` FOREIGN KEY (`requestId`) REFERENCES `BloodRequest`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `BloodReservation` ADD CONSTRAINT `BloodReservation_unitId_fkey` FOREIGN KEY (`unitId`) REFERENCES `BloodUnit`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
