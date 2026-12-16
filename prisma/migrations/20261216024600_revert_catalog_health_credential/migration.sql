-- Roll back only the empty table introduced by the catalog health pilot.
BEGIN;
SET LOCAL lock_timeout = '4s';
SET LOCAL statement_timeout = '12s';
LOCK TABLE "catalog_health_credential" IN ACCESS EXCLUSIVE MODE;
DO $check$
BEGIN
  IF EXISTS (SELECT 1 FROM "catalog_health_credential") THEN
    RAISE EXCEPTION 'Catalog health has a saved credential. Aborting rollback.';
  END IF;
END
$check$;
DROP TABLE "catalog_health_credential" RESTRICT;
COMMIT;
