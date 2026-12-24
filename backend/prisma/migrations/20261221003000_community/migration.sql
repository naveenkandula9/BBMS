-- CreateTable
CREATE TABLE `PublicEnquiry` (
    `id` CHAR(36) NOT NULL,
    `userId` CHAR(36) NOT NULL,
    `organizationId` CHAR(36) NOT NULL,
    `bloodGroup` ENUM('A_POS', 'A_NEG', 'B_POS', 'B_NEG', 'AB_POS', 'AB_NEG', 'O_POS', 'O_NEG') NOT NULL,
    `component` ENUM('WHOLE_BLOOD', 'RED_CELLS', 'PLASMA', 'PLATELETS', 'CRYOPRECIPITATE') NOT NULL,
    `urgent` BOOLEAN NOT NULL DEFAULT false,
    `status` ENUM('OPEN', 'RESPONDED', 'CLOSED') NOT NULL DEFAULT 'OPEN',
    `response` VARCHAR(500) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `PublicEnquiry_organizationId_status_createdAt_idx`(`organizationId`, `status`, `createdAt`),
    INDEX `PublicEnquiry_userId_createdAt_idx`(`userId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `DonationCamp` (
    `id` CHAR(36) NOT NULL,
    `organizationId` CHAR(36) NOT NULL,
    `name` VARCHAR(140) NOT NULL,
    `organizer` VARCHAR(140) NOT NULL,
    `venue` VARCHAR(200) NOT NULL,
    `city` VARCHAR(100) NOT NULL,
    `startsAt` DATETIME(3) NOT NULL,
    `endsAt` DATETIME(3) NOT NULL,
    `capacity` INTEGER NOT NULL,
    `booked` INTEGER NOT NULL DEFAULT 0,
    `cancelledAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `DonationCamp_organizationId_startsAt_idx`(`organizationId`, `startsAt`),
    INDEX `DonationCamp_cancelledAt_startsAt_idx`(`cancelledAt`, `startsAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `CampRegistration` (
    `campId` CHAR(36) NOT NULL,
    `donorId` CHAR(36) NOT NULL,
    `attendedAt` DATETIME(3) NULL,
    `cancelledAt` DATETIME(3) NULL,
    `registeredAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `CampRegistration_donorId_registeredAt_idx`(`donorId`, `registeredAt`),
    PRIMARY KEY (`campId`, `donorId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Notification` (
    `id` CHAR(36) NOT NULL,
    `userId` CHAR(36) NOT NULL,
    `eventKey` VARCHAR(150) NOT NULL,
    `title` VARCHAR(140) NOT NULL,
    `message` VARCHAR(240) NOT NULL,
    `readAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `Notification_userId_readAt_createdAt_idx`(`userId`, `readAt`, `createdAt`),
    UNIQUE INDEX `Notification_userId_eventKey_key`(`userId`, `eventKey`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `NotificationPreference` (
    `userId` CHAR(36) NOT NULL,
    `email` BOOLEAN NOT NULL DEFAULT false,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `NotificationJob` (
    `notificationId` CHAR(36) NOT NULL,
    `status` ENUM('WAITING', 'PROCESSING', 'SENT', 'FAILED') NOT NULL DEFAULT 'WAITING',
    `dueAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `leasedUntil` DATETIME(3) NULL,
    `leaseId` CHAR(36) NULL,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `failedAt` DATETIME(3) NULL,

    INDEX `NotificationJob_status_dueAt_idx`(`status`, `dueAt`),
    INDEX `NotificationJob_status_leasedUntil_idx`(`status`, `leasedUntil`),
    PRIMARY KEY (`notificationId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `PublicEnquiry` ADD CONSTRAINT `PublicEnquiry_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PublicEnquiry` ADD CONSTRAINT `PublicEnquiry_organizationId_fkey` FOREIGN KEY (`organizationId`) REFERENCES `Organization`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `DonationCamp` ADD CONSTRAINT `DonationCamp_organizationId_fkey` FOREIGN KEY (`organizationId`) REFERENCES `Organization`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `CampRegistration` ADD CONSTRAINT `CampRegistration_campId_fkey` FOREIGN KEY (`campId`) REFERENCES `DonationCamp`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `CampRegistration` ADD CONSTRAINT `CampRegistration_donorId_fkey` FOREIGN KEY (`donorId`) REFERENCES `DonorProfile`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Notification` ADD CONSTRAINT `Notification_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `NotificationPreference` ADD CONSTRAINT `NotificationPreference_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `NotificationJob` ADD CONSTRAINT `NotificationJob_notificationId_fkey` FOREIGN KEY (`notificationId`) REFERENCES `Notification`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
