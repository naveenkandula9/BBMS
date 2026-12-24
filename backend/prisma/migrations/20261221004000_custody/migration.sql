-- AlterTable
ALTER TABLE `LabResult` ADD COLUMN `organizationId` CHAR(36) NULL;

-- CreateTable
CREATE TABLE `BloodTransfer` (
    `id` CHAR(36) NOT NULL,
    `reference` VARCHAR(32) NOT NULL,
    `unitId` CHAR(36) NOT NULL,
    `sourceId` CHAR(36) NOT NULL,
    `targetId` CHAR(36) NOT NULL,
    `status` ENUM('REQUESTED', 'RESERVED', 'IN_TRANSIT', 'RECEIVED', 'REJECTED', 'RETURNED') NOT NULL DEFAULT 'REQUESTED',
    `version` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `BloodTransfer_reference_key`(`reference`),
    INDEX `BloodTransfer_sourceId_status_createdAt_idx`(`sourceId`, `status`, `createdAt`),
    INDEX `BloodTransfer_targetId_status_createdAt_idx`(`targetId`, `status`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `BloodReturn` (
    `id` CHAR(36) NOT NULL,
    `reservationId` CHAR(36) NOT NULL,
    `reason` VARCHAR(240) NOT NULL,
    `status` ENUM('REQUESTED', 'APPROVED', 'RECEIVED', 'REJECTED') NOT NULL DEFAULT 'REQUESTED',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `BloodReturn_reservationId_key`(`reservationId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `BloodRecall` (
    `id` CHAR(36) NOT NULL,
    `unitId` CHAR(36) NOT NULL,
    `organizationId` CHAR(36) NOT NULL,
    `actorId` CHAR(36) NOT NULL,
    `reason` VARCHAR(240) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `BloodRecall_unitId_key`(`unitId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ColdChainLimit` (
    `id` CHAR(36) NOT NULL,
    `organizationId` CHAR(36) NOT NULL,
    `storage` VARCHAR(140) NOT NULL,
    `minimum` DECIMAL(7, 2) NOT NULL,
    `maximum` DECIMAL(7, 2) NOT NULL,
    `reference` VARCHAR(120) NOT NULL,
    `recordedBy` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ColdChainLimit_organizationId_storage_createdAt_idx`(`organizationId`, `storage`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `TemperatureReading` (
    `id` CHAR(36) NOT NULL,
    `organizationId` CHAR(36) NOT NULL,
    `limitId` CHAR(36) NULL,
    `storage` VARCHAR(140) NOT NULL,
    `celsius` DECIMAL(7, 2) NOT NULL,
    `excursion` BOOLEAN NULL,
    `recordedBy` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `TemperatureReading_organizationId_storage_createdAt_idx`(`organizationId`, `storage`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `BloodTransfer` ADD CONSTRAINT `BloodTransfer_unitId_fkey` FOREIGN KEY (`unitId`) REFERENCES `BloodUnit`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `BloodTransfer` ADD CONSTRAINT `BloodTransfer_sourceId_fkey` FOREIGN KEY (`sourceId`) REFERENCES `Organization`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `BloodTransfer` ADD CONSTRAINT `BloodTransfer_targetId_fkey` FOREIGN KEY (`targetId`) REFERENCES `Organization`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `BloodReturn` ADD CONSTRAINT `BloodReturn_reservationId_fkey` FOREIGN KEY (`reservationId`) REFERENCES `BloodReservation`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `BloodRecall` ADD CONSTRAINT `BloodRecall_unitId_fkey` FOREIGN KEY (`unitId`) REFERENCES `BloodUnit`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ColdChainLimit` ADD CONSTRAINT `ColdChainLimit_organizationId_fkey` FOREIGN KEY (`organizationId`) REFERENCES `Organization`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `TemperatureReading` ADD CONSTRAINT `TemperatureReading_organizationId_fkey` FOREIGN KEY (`organizationId`) REFERENCES `Organization`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `TemperatureReading` ADD CONSTRAINT `TemperatureReading_limitId_fkey` FOREIGN KEY (`limitId`) REFERENCES `ColdChainLimit`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
