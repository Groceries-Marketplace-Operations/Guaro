BEGIN;
SET LOCAL lock_timeout = '3s';

ALTER TABLE "file_integration_rule"
  ADD COLUMN "stock_run_times" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

COMMIT;
