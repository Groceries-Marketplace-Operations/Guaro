BEGIN;
SET LOCAL lock_timeout = '3s';

CREATE TABLE "stock_control_item_rule" (
  "id" UUID NOT NULL,
  "app_shop_id" TEXT NOT NULL,
  "upc" TEXT NOT NULL,
  "conditions" JSONB NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "responsible_id" UUID,
  "created_by" UUID,
  "updated_by" UUID,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL,
  "deleted_at" TIMESTAMPTZ,
  CONSTRAINT "stock_control_item_rule_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "stock_control_item_rule_app_shop_id_upc_key" ON "stock_control_item_rule"("app_shop_id", "upc");
CREATE INDEX "stock_control_item_rule_active_deleted_at_idx" ON "stock_control_item_rule"("active", "deleted_at");
CREATE INDEX "stock_control_item_rule_updated_at_idx" ON "stock_control_item_rule"("updated_at");

ALTER TABLE "stock_control_item_rule"
  ADD CONSTRAINT "stock_control_item_rule_responsible_id_fkey" FOREIGN KEY ("responsible_id") REFERENCES "account"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "stock_control_item_rule_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "account"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "stock_control_item_rule_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

INSERT INTO "stock_control_item_rule" (
  "id", "app_shop_id", "upc", "conditions", "active", "responsible_id",
  "created_by", "updated_by", "created_at", "updated_at"
)
SELECT gen_random_uuid(), target.item->>'appShopId', target.item->>'upc',
  COALESCE(target.item->'overrides', '[]'::jsonb) || COALESCE(legacy.conditions, '[]'::jsonb),
  true, COALESCE(rule.responsible_id, rule.created_by), rule.created_by,
  COALESCE(rule.last_config_changed_by, rule.created_by), rule.created_at,
  COALESCE(rule.last_config_changed_at, rule.created_at)
FROM "file_integration_rule" AS rule
CROSS JOIN LATERAL jsonb_array_elements(COALESCE(rule.stock_targets, '[]'::jsonb)) AS target(item)
LEFT JOIN LATERAL (
  SELECT jsonb_agg(jsonb_build_object(
    'operator', 'gt', 'value', (entry.item->>'above')::integer,
    'setTo', (entry.item->>'setTo')::integer
  ) ORDER BY (entry.item->>'above')::integer DESC) AS conditions
  FROM jsonb_array_elements(COALESCE(rule.stock_rules, '[]'::jsonb)) AS entry(item)
  WHERE NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(COALESCE(target.item->'overrides', '[]'::jsonb)) AS custom(item)
    WHERE custom.item->>'operator' = 'gt'
      AND custom.item->>'value' = entry.item->>'above'
  )
) AS legacy ON true
WHERE rule.kind = 'stock_transform' AND rule.deleted_at IS NULL
ON CONFLICT ("app_shop_id", "upc") DO NOTHING;

COMMIT;
