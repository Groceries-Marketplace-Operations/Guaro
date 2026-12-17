ALTER TABLE "sftp_api_rule" ADD COLUMN "time_zone" TEXT NOT NULL DEFAULT 'America/Mexico_City'
  CHECK ("time_zone" IN ('America/Mexico_City', 'America/Bogota', 'America/Costa_Rica'));

CREATE TABLE "brand_config_change" (
  "id" UUID PRIMARY KEY,
  "brand_id" UUID NOT NULL,
  "section" TEXT NOT NULL,
  "actor_id" UUID NOT NULL,
  "actor_email" TEXT NOT NULL,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "changes" JSONB NOT NULL
);
CREATE INDEX "brand_config_change_brand_id_section_created_at_id_idx"
  ON "brand_config_change" ("brand_id", "section", "created_at", "id");
