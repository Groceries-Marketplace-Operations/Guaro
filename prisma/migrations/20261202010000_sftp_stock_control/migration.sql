BEGIN;
SET LOCAL lock_timeout = '3s';

ALTER TYPE "FileIntegrationKind" ADD VALUE 'stock_transform';

ALTER TABLE "file_integration_rule"
  ADD COLUMN "stock_column" INTEGER,
  ADD COLUMN "stock_rules" JSONB,
  ADD COLUMN "stock_targets" JSONB;

ALTER TABLE "file_integration_file_state"
  ADD COLUMN "stock_fingerprint" TEXT;

COMMIT;
