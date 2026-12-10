BEGIN;
SET LOCAL lock_timeout = '3s';

CREATE TABLE "menu_reupload_batch" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "mode" TEXT NOT NULL,
    "status" "AutoOpenEstado" NOT NULL DEFAULT 'pending',
    "phase" TEXT NOT NULL DEFAULT 'queued',
    "total_shops" INTEGER NOT NULL,
    "submitted_shops" INTEGER NOT NULL DEFAULT 0,
    "checked_shops" INTEGER NOT NULL DEFAULT 0,
    "done_shops" INTEGER NOT NULL DEFAULT 0,
    "partial_shops" INTEGER NOT NULL DEFAULT 0,
    "failed_shops" INTEGER NOT NULL DEFAULT 0,
    "cancel_requested" BOOLEAN NOT NULL DEFAULT false,
    "error_message" TEXT,
    "created_by_id" UUID,
    "started_at" TIMESTAMPTZ,
    "finished_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "menu_reupload_batch_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "menu_reupload_batch_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brand"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "menu_reupload_batch_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "application"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "menu_reupload_batch_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "account"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE "menu_reupload_shop" (
    "id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "shop_id" TEXT NOT NULL,
    "app_shop_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "export_task_id" TEXT,
    "upload_task_id" TEXT,
    "item_count" INTEGER NOT NULL DEFAULT 0,
    "category_count" INTEGER NOT NULL DEFAULT 0,
    "accepted_count" INTEGER NOT NULL DEFAULT 0,
    "issue_count" INTEGER NOT NULL DEFAULT 0,
    "issue_samples" JSONB,
    "original_path" TEXT,
    "error_message" TEXT,
    "started_at" TIMESTAMPTZ,
    "finished_at" TIMESTAMPTZ,
    CONSTRAINT "menu_reupload_shop_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "menu_reupload_shop_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "menu_reupload_batch"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "menu_reupload_batch_application_id_status_idx" ON "menu_reupload_batch"("application_id", "status");
CREATE INDEX "menu_reupload_batch_created_at_idx" ON "menu_reupload_batch"("created_at");
CREATE UNIQUE INDEX "menu_reupload_shop_batch_id_shop_id_key" ON "menu_reupload_shop"("batch_id", "shop_id");
CREATE INDEX "menu_reupload_shop_batch_id_status_idx" ON "menu_reupload_shop"("batch_id", "status");

COMMIT;
