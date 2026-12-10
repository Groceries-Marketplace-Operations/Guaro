BEGIN;
SET LOCAL lock_timeout = '3s';

ALTER TABLE "file_integration_file_state"
  ADD COLUMN "stock_output_values" JSONB;

COMMIT;
