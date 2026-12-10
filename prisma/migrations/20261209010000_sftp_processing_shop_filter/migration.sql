BEGIN;
SET LOCAL lock_timeout = '3s';

ALTER TABLE "file_integration_rule"
ADD COLUMN "included_shop_ids" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "included_app_shop_ids" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

COMMIT;
