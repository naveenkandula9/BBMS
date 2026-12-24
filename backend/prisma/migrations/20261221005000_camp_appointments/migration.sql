-- AlterTable
ALTER TABLE `AppointmentSlot` ADD COLUMN `campId` CHAR(36) NULL;

-- CreateIndex
CREATE UNIQUE INDEX `AppointmentSlot_campId_key` ON `AppointmentSlot`(`campId`);

-- AddForeignKey
ALTER TABLE `AppointmentSlot` ADD CONSTRAINT `AppointmentSlot_campId_fkey` FOREIGN KEY (`campId`) REFERENCES `DonationCamp`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- Operational constraints supplement the generated Prisma schema.
ALTER TABLE `AppointmentSlot` ADD CONSTRAINT `AppointmentSlot_capacity_checked` CHECK (`capacity` > 0 AND `booked` BETWEEN 0 AND `capacity` AND `endsAt` > `startsAt`);
ALTER TABLE `DonationCamp` ADD CONSTRAINT `DonationCamp_capacity_checked` CHECK (`capacity` > 0 AND `booked` BETWEEN 0 AND `capacity` AND `endsAt` > `startsAt`);
ALTER TABLE `BloodRequest` ADD CONSTRAINT `BloodRequest_positive_quantity` CHECK (`quantity` > 0);
ALTER TABLE `BloodUnit` ADD CONSTRAINT `BloodUnit_available_release_required` CHECK (`status` <> 'AVAILABLE' OR (`releasedAt` IS NOT NULL AND `expiresAt` IS NOT NULL AND `bloodGroup` IS NOT NULL));
ALTER TABLE `ColdChainLimit` ADD CONSTRAINT `ColdChainLimit_ordered_limits` CHECK (`minimum` < `maximum`);
