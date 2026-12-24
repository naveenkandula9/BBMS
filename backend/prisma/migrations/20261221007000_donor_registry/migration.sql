-- CreateTable
CREATE TABLE `RareDonorClassification` (
    `sequence` INTEGER NOT NULL AUTO_INCREMENT,
    `id` CHAR(36) NOT NULL,
    `donorId` CHAR(36) NOT NULL,
    `organizationId` CHAR(36) NOT NULL,
    `classification` VARCHAR(120) NOT NULL,
    `reference` VARCHAR(120) NOT NULL,
    `active` BOOLEAN NOT NULL,
    `recordedBy` CHAR(36) NOT NULL,
    `recordedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `RareDonorClassification_sequence_key`(`sequence`),
    INDEX `RareDonorClassification_organizationId_donorId_recordedAt_idx`(`organizationId`, `donorId`, `recordedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `DonorDuplicateReview` (
    `sequence` INTEGER NOT NULL AUTO_INCREMENT,
    `id` CHAR(36) NOT NULL,
    `organizationId` CHAR(36) NOT NULL,
    `donorLeftId` CHAR(36) NOT NULL,
    `donorRightId` CHAR(36) NOT NULL,
    `decision` VARCHAR(32) NOT NULL,
    `reason` VARCHAR(240) NOT NULL,
    `reviewedBy` CHAR(36) NOT NULL,
    `reviewedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `DonorDuplicateReview_sequence_key`(`sequence`),
    INDEX `DonorDuplicateReview_organizationId_donorLeftId_donorRightId_idx`(`organizationId`, `donorLeftId`, `donorRightId`, `reviewedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `RareDonorClassification` ADD CONSTRAINT `RareDonorClassification_donorId_fkey` FOREIGN KEY (`donorId`) REFERENCES `DonorProfile`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `DonorDuplicateReview` ADD CONSTRAINT `DonorDuplicateReview_donorLeftId_fkey` FOREIGN KEY (`donorLeftId`) REFERENCES `DonorProfile`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `DonorDuplicateReview` ADD CONSTRAINT `DonorDuplicateReview_donorRightId_fkey` FOREIGN KEY (`donorRightId`) REFERENCES `DonorProfile`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
