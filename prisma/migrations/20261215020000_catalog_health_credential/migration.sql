CREATE TABLE "catalog_health_credential" (
  "id" INTEGER PRIMARY KEY DEFAULT 1 CHECK ("id" = 1),
  "encrypted_key" TEXT NOT NULL,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_by_id" UUID REFERENCES "account"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
