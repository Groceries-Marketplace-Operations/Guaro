BEGIN;

ALTER TABLE "sftp_application"
  ADD COLUMN "purpose" TEXT NOT NULL DEFAULT 'catalog',
  ADD COLUMN "links_updated_at" TIMESTAMPTZ,
  ADD COLUMN "links_updated_by" UUID REFERENCES "account"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "sftp_application_purpose_check" CHECK ("purpose" IN ('catalog', 'promotions'));

UPDATE "sftp_application" AS s
SET "purpose" = 'promotions'
WHERE s."name" ILIKE '%promo%'
   OR EXISTS (
     SELECT 1 FROM "file_integration_rule" AS r
     WHERE r."sftp_application_id" = s."id"
       AND r."kind" = 'complex_promotion_reader'
       AND r."deleted_at" IS NULL
   );

CREATE TABLE "sftp_application_brand" (
  "sftp_application_id" UUID NOT NULL REFERENCES "sftp_application"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "brand_id" UUID NOT NULL REFERENCES "brand"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  PRIMARY KEY ("sftp_application_id", "brand_id")
);
CREATE INDEX "sftp_application_brand_brand_id_idx" ON "sftp_application_brand"("brand_id");

-- Preserve the legacy column for readers that still expect a single brand.
INSERT INTO "sftp_application_brand" ("sftp_application_id", "brand_id")
SELECT "id", "brand_id" FROM "sftp_application" WHERE "brand_id" IS NOT NULL;

COMMIT;
