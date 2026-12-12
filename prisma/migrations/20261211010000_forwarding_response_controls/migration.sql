BEGIN;
SET LOCAL lock_timeout = '3s';
ALTER TABLE "didi_order_webhook_forward_target"
  ADD COLUMN "timeout_seconds" INTEGER NOT NULL DEFAULT 5,
  ADD COLUMN "retry_on_no_response" BOOLEAN NOT NULL DEFAULT true,
  ADD CONSTRAINT "forwarding_timeout_seconds_range" CHECK ("timeout_seconds" BETWEEN 1 AND 300);
ALTER TYPE "DidiOrderWebhookForwardDeliveryStatus" ADD VALUE 'unconfirmed';
COMMIT;
