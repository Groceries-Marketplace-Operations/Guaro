ALTER TABLE "auto_open_execution"
    ADD COLUMN "verification_started_at" TIMESTAMPTZ,
    ADD COLUMN "shops_pending_verification" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "auto_open_brand_execution"
    ADD COLUMN "shops_pending_verification" INTEGER NOT NULL DEFAULT 0;
