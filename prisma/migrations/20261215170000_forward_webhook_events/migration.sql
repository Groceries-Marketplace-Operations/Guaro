BEGIN;
SET LOCAL lock_timeout = '3s';
-- Preserve all historical rows. Each HTTP reception now has its own delivery ID.
CREATE INDEX "didi_forward_delivery_order_idx"
  ON "didi_order_webhook_forward_delivery" ("target_id", "order_id", "event_type");
-- PostgreSQL truncates the original index name to 63 bytes.
DROP INDEX "didi_order_webhook_forward_delivery_target_id_order_id_event_ty";

ALTER TABLE "application"
  ADD COLUMN "order_webhook_second_confirmation" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "order_webhook_second_delay_seconds" INTEGER NOT NULL DEFAULT 10,
  ADD CONSTRAINT "order_webhook_second_delay_range"
    CHECK ("order_webhook_second_delay_seconds" BETWEEN 1 AND 120);
COMMIT;
