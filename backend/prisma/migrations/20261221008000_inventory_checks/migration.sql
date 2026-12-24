-- CreateTable
CREATE TABLE `InventoryCheck` (
    `id` CHAR(36) NOT NULL,
    `organizationId` CHAR(36) NOT NULL,
    `unitId` CHAR(36) NOT NULL,
    `observedPresent` BOOLEAN NOT NULL,
    `recordedStatus` ENUM('QUARANTINED', 'UNDER_TESTING', 'AVAILABLE', 'RESERVED', 'ISSUED', 'IN_TRANSIT', 'RETURNED', 'RECALLED', 'EXPIRED', 'DISCARDED') NOT NULL,
    `recordedVersion` INTEGER NOT NULL,
    `status` ENUM('VERIFIED', 'ADJUSTMENT_REQUESTED', 'APPROVED', 'REJECTED') NOT NULL,
    `reason` VARCHAR(240) NOT NULL,
    `requestedBy` CHAR(36) NOT NULL,
    `reviewedBy` CHAR(36) NULL,
    `reviewedAt` DATETIME(3) NULL,
    `reviewReason` VARCHAR(240) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `InventoryCheck_organizationId_status_createdAt_idx`(`organizationId`, `status`, `createdAt`),
    INDEX `InventoryCheck_unitId_createdAt_idx`(`unitId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `InventoryCheck` ADD CONSTRAINT `InventoryCheck_unitId_fkey` FOREIGN KEY (`unitId`) REFERENCES `BloodUnit`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
