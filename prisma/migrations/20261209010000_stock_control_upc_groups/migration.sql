BEGIN;
SET LOCAL lock_timeout = '3s';

ALTER TABLE "stock_control_item_rule" ADD COLUMN "group_id" UUID;

-- Existing one-product rules remain independent groups.
UPDATE "stock_control_item_rule" SET "group_id" = "id";

ALTER TABLE "stock_control_item_rule"
  ALTER COLUMN "group_id" SET DEFAULT gen_random_uuid(),
  ALTER COLUMN "group_id" SET NOT NULL;

CREATE INDEX "stock_control_item_rule_group_id_deleted_at_idx"
  ON "stock_control_item_rule"("group_id", "deleted_at");

COMMIT;
