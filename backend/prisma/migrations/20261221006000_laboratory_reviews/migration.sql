-- AlterTable
ALTER TABLE `ClinicalAuthorization` ADD COLUMN `crossmatchId` CHAR(36) NULL;

-- CreateTable
CREATE TABLE `QualityControlRecord` (
    `id` CHAR(36) NOT NULL,
    `unitId` CHAR(36) NOT NULL,
    `organizationId` CHAR(36) NOT NULL,
    `recordedBy` CHAR(36) NOT NULL,
    `sequence` INTEGER NOT NULL,
    `checkName` VARCHAR(120) NOT NULL,
    `outcome` ENUM('ACCEPTED', 'REJECTED') NOT NULL,
    `reference` VARCHAR(120) NOT NULL,
    `notes` VARCHAR(500) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `QualityControlRecord_organizationId_unitId_sequence_idx`(`organizationId`, `unitId`, `sequence`),
    UNIQUE INDEX `QualityControlRecord_unitId_sequence_key`(`unitId`, `sequence`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `CrossmatchRecord` (
    `id` CHAR(36) NOT NULL,
    `reservationId` CHAR(36) NOT NULL,
    `organizationId` CHAR(36) NOT NULL,
    `recordedBy` CHAR(36) NOT NULL,
    `sequence` INTEGER NOT NULL,
    `outcome` ENUM('ACCEPTED', 'REJECTED') NOT NULL,
    `reference` VARCHAR(120) NOT NULL,
    `notes` VARCHAR(500) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `CrossmatchRecord_organizationId_reservationId_sequence_idx`(`organizationId`, `reservationId`, `sequence`),
    UNIQUE INDEX `CrossmatchRecord_reservationId_sequence_key`(`reservationId`, `sequence`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `ClinicalAuthorization` ADD CONSTRAINT `ClinicalAuthorization_crossmatchId_fkey` FOREIGN KEY (`crossmatchId`) REFERENCES `CrossmatchRecord`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `QualityControlRecord` ADD CONSTRAINT `QualityControlRecord_unitId_fkey` FOREIGN KEY (`unitId`) REFERENCES `BloodUnit`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `QualityControlRecord` ADD CONSTRAINT `QualityControlRecord_organizationId_fkey` FOREIGN KEY (`organizationId`) REFERENCES `Organization`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `CrossmatchRecord` ADD CONSTRAINT `CrossmatchRecord_reservationId_fkey` FOREIGN KEY (`reservationId`) REFERENCES `BloodReservation`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `CrossmatchRecord` ADD CONSTRAINT `CrossmatchRecord_organizationId_fkey` FOREIGN KEY (`organizationId`) REFERENCES `Organization`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
