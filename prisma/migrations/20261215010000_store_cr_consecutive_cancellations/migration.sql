ALTER TABLE "brand"
  ADD COLUMN "cr_auto_closure_consecutive_cancellations" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "store_cr_decision"
  ADD COLUMN "consecutive_limit" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "consecutive_count" INTEGER;

ALTER TABLE "store_cr_closure"
  ADD COLUMN "consecutive_limit" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "consecutive_count" INTEGER,
  ADD COLUMN "order_ids" JSONB;
