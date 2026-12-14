-- Area deep dive (location found in the post text or set by hand), private group source flag,
-- project area groups and the Executive summary brief. Metadata-only on existing rows:
-- fill province/city/isGroup with `npm run db:backfill-derived` and "Detect locations" in Settings.
ALTER TABLE `mentions`
    ADD COLUMN `city` VARCHAR(80) NULL,
    ADD COLUMN `locationSource` VARCHAR(10) NULL,
    ADD COLUMN `isGroup` BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX `mentions_province_idx` ON `mentions`(`projectId`, `province`, `publishedAt`);

ALTER TABLE `projects` ADD COLUMN `areaGroups` JSON NULL;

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
