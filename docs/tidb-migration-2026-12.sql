-- TiDB migration for feat/indosat-requirements (Dec 2026): run on TiDB before deploying the code.
-- Same as prisma/migrations/20261214090000_areas_executive/migration.sql, plus the row that tells
-- Prisma the migration is applied, plus backfills. Try it on sociallisteningdev first.
-- The DB is shared by the Creacon and Zanroo deployments: the new columns are nullable / have
-- defaults, so the code that is live now keeps working before and after this script.

-- ── 1. Schema (each ALTER on its own: one DDL job per statement in TiDB; ADD INDEX is online) ──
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

-- ── 2. Mark the migration as applied, so `prisma migrate deploy` skips it later ──
-- checksum = sha256 of prisma/migrations/20261214090000_areas_executive/migration.sql
INSERT INTO `_prisma_migrations` (`id`, `checksum`, `finished_at`, `migration_name`, `logs`, `rolled_back_at`, `started_at`, `applied_steps_count`)
VALUES (UUID(), '6c8b932e7f879f17d6bf8da96ccd15f21cd41ef0a80b43024cbe03c18aa531bc', NOW(3), '20261214090000_areas_executive', NULL, NULL, NOW(3), 1);

-- ── 3. Backfill existing rows (non-transactional batches, TiDB 6.1+) ──
-- Posts in Facebook groups (only rows uploaded after this release carry extra.group).
BATCH ON id LIMIT 5000
UPDATE mentions SET isGroup = 1
WHERE JSON_UNQUOTE(JSON_EXTRACT(extra, '$.group')) = 'true' AND isGroup = 0;

-- Region from Zanroo's HASC province (Jawa Barat has no single region and stays empty).
BATCH ON id LIMIT 5000
UPDATE mentions SET
  locationSource = 'hasc',
  region = CASE province
    WHEN 'ID.AC' THEN 'NORTH SUMATERA'
    WHEN 'ID.BA' THEN 'BALI NUSRA'
    WHEN 'ID.BB' THEN 'SOUTH SUMATERA'
    WHEN 'ID.BE' THEN 'SOUTH SUMATERA'
    WHEN 'ID.BT' THEN 'OUTER JAKARTA'
    WHEN 'ID.GO' THEN 'MAPA'
    WHEN 'ID.JA' THEN 'CENTRAL SUMATERA'
    WHEN 'ID.JI' THEN 'EAST JAVA'
    WHEN 'ID.JK' THEN 'INNER JAKARTA'
    WHEN 'ID.JT' THEN 'CENTRAL JAVA'
    WHEN 'ID.KB' THEN 'WESTERN KALIMANTAN'
    WHEN 'ID.KI' THEN 'EASTERN KALIMANTAN'
    WHEN 'ID.KR' THEN 'CENTRAL SUMATERA'
    WHEN 'ID.KS' THEN 'EASTERN KALIMANTAN'
    WHEN 'ID.KT' THEN 'WESTERN KALIMANTAN'
    WHEN 'ID.KU' THEN 'EASTERN KALIMANTAN'
    WHEN 'ID.LA' THEN 'SOUTH SUMATERA'
    WHEN 'ID.MA' THEN 'MAPA'
    WHEN 'ID.MU' THEN 'MAPA'
    WHEN 'ID.NB' THEN 'BALI NUSRA'
    WHEN 'ID.NT' THEN 'BALI NUSRA'
    WHEN 'ID.PA' THEN 'MAPA'
    WHEN 'ID.PB' THEN 'MAPA'
    WHEN 'ID.RI' THEN 'CENTRAL SUMATERA'
    WHEN 'ID.SA' THEN 'MAPA'
    WHEN 'ID.SB' THEN 'CENTRAL SUMATERA'
    WHEN 'ID.SG' THEN 'SULAWESI'
    WHEN 'ID.SN' THEN 'SULAWESI'
    WHEN 'ID.SR' THEN 'SULAWESI'
    WHEN 'ID.SS' THEN 'SOUTH SUMATERA'
    WHEN 'ID.ST' THEN 'SULAWESI'
    WHEN 'ID.SU' THEN 'NORTH SUMATERA'
    WHEN 'ID.YO' THEN 'CENTRAL JAVA'
    WHEN 'ID.SL' THEN 'SOUTH SUMATERA'
    WHEN 'ID.KM' THEN 'EASTERN KALIMANTAN'
    WHEN 'ID.SW' THEN 'MAPA'
    WHEN 'ID.SE' THEN 'SULAWESI'
    WHEN 'ID.IB' THEN 'MAPA'
    WHEN 'ID.IJ' THEN 'MAPA'
    WHEN 'ID.PS' THEN 'MAPA'
    WHEN 'ID.PT' THEN 'MAPA'
    WHEN 'ID.PP' THEN 'MAPA'
    WHEN 'ID.PD' THEN 'MAPA'
    ELSE NULL END
WHERE province IS NOT NULL AND locationSource IS NULL;

-- ── 4. Places named in the text of existing posts ──
-- Not possible in SQL (the place list lives in the code). After deploy, open Areas and click
-- "Detect locations again" (admin), or call POST /api/projects/:id/locations/detect until done.

-- ── Check ──
SELECT COUNT(*) AS mentions, SUM(isGroup) AS in_groups, SUM(region IS NOT NULL) AS with_region,
       SUM(province IS NOT NULL) AS with_province
FROM mentions;
SELECT migration_name, finished_at FROM _prisma_migrations ORDER BY started_at DESC LIMIT 3;

-- ── Rollback (only if needed, before any data is written to the new columns) ──
-- DROP TABLE executive_briefs;
-- ALTER TABLE mentions DROP INDEX mentions_region_idx;
-- ALTER TABLE mentions DROP INDEX mentions_province_idx;
-- ALTER TABLE mentions DROP COLUMN isGroup;
-- ALTER TABLE mentions DROP COLUMN locationSource;
-- ALTER TABLE mentions DROP COLUMN area;
-- ALTER TABLE mentions DROP COLUMN region;
-- ALTER TABLE mentions DROP COLUMN city;
-- DELETE FROM _prisma_migrations WHERE migration_name = '20261214090000_areas_executive';
