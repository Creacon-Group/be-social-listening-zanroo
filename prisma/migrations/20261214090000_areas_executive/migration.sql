-- Area deep dive (location from Zanroo HASC, found in the post text, or set by hand; region and
-- area from the client's area master), private group source flag and the Executive summary brief.
-- Metadata-only on existing rows: fill them with `npm run db:backfill-derived` and
-- "Detect locations again" on the Areas page.
ALTER TABLE `mentions` ADD COLUMN `city` VARCHAR(80) NULL;
ALTER TABLE `mentions` ADD COLUMN `region` VARCHAR(40) NULL;
ALTER TABLE `mentions` ADD COLUMN `area` VARCHAR(60) NULL;
ALTER TABLE `mentions` ADD COLUMN `locationSource` VARCHAR(10) NULL;
ALTER TABLE `mentions` ADD COLUMN `isGroup` BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX `mentions_province_idx` ON `mentions`(`projectId`, `province`, `publishedAt`);
CREATE INDEX `mentions_region_idx` ON `mentions`(`projectId`, `region`, `publishedAt`);

CREATE TABLE `executive_briefs` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `projectId` INTEGER NOT NULL,
    `periodFrom` DATE NOT NULL,
    `periodTo` DATE NOT NULL,
    `filter` JSON NOT NULL,
    `content` JSON NOT NULL,
    `model` VARCHAR(100) NULL,
    `createdById` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `executive_briefs_projectId_periodFrom_periodTo_idx`(`projectId`, `periodFrom`, `periodTo`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `executive_briefs` ADD CONSTRAINT `executive_briefs_projectId_fkey` FOREIGN KEY (`projectId`) REFERENCES `projects`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
