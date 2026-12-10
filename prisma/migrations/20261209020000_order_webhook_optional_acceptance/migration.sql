-- Existing applications keep automatic acceptance; only an explicit administrator edit disables it.
BEGIN;
SET LOCAL lock_timeout = '3s';
ALTER TABLE "application" ADD COLUMN "order_webhook_auto_accept" BOOLEAN NOT NULL DEFAULT true;
ALTER TYPE "DidiOrderWebhookStatus" ADD VALUE 'acceptance_skipped';
ALTER TYPE "DidiOrderWebhookRequestOutcome" ADD VALUE 'acceptance_skipped';
COMMIT;
