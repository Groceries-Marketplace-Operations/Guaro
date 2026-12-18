ALTER TABLE "auto_open_execution" ADD COLUMN "shops_unverified" INTEGER;
ALTER TABLE "auto_open_brand_execution" ADD COLUMN "shops_unverified" INTEGER;

CREATE TABLE "auto_open_shop_result" (
    "brand_run_id" UUID NOT NULL REFERENCES "auto_open_brand_execution"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "shop_id" TEXT NOT NULL,
    "app_shop_id" TEXT NOT NULL,
    "shop_name" TEXT,
    "outcome" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "code" TEXT,
    "recorded_at" TIMESTAMPTZ NOT NULL,
    PRIMARY KEY ("brand_run_id", "shop_id")
);
CREATE INDEX "auto_open_shop_result_brand_run_id_outcome_idx" ON "auto_open_shop_result"("brand_run_id", "outcome");
