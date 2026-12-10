BEGIN;
SET LOCAL lock_timeout = '3s';

ALTER TABLE "file_integration_rule"
  ADD COLUMN "responsible_id" UUID,
  ADD COLUMN "last_config_changed_by" UUID,
  ADD COLUMN "last_config_changed_at" TIMESTAMPTZ;

ALTER TABLE "file_integration_rule"
  ADD CONSTRAINT "file_integration_rule_responsible_id_fkey"
    FOREIGN KEY ("responsible_id") REFERENCES "account"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "file_integration_rule_last_config_changed_by_fkey"
    FOREIGN KEY ("last_config_changed_by") REFERENCES "account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

UPDATE "file_integration_rule"
SET "responsible_id" = "created_by"
WHERE "kind" = 'stock_transform' AND "created_by" IS NOT NULL;

CREATE INDEX "file_integration_rule_stock_catalog_idx"
  ON "file_integration_rule" ("kind", "created_at" DESC)
  WHERE "deleted_at" IS NULL;

COMMIT;
