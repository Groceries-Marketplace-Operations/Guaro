-- Run after deploying support for schedule_update_business_hours.
-- Only create the pilot. Never edit, deactivate or replace existing tasks.
BEGIN;
SET LOCAL lock_timeout='4s';
SET LOCAL statement_timeout='12s';
SELECT pg_advisory_xact_lock(732943004);
DO $hours$
DECLARE
  target uuid := 'edddf3c8-a1d3-406a-bc2c-5105c507d75b';
  section_key uuid;
  pilot_name text := '🧪 Business Hours Update';
BEGIN
  SELECT t.section_id INTO STRICT section_key
    FROM task_type t JOIN step_definition s ON s.task_type_id=t.id JOIN handler h ON h.id=s.handler_id
    WHERE t.activo AND t.deleted_at IS NULL AND h.nombre IN ('schedule_update_dates','schedule_update_permanent')
    GROUP BY t.section_id HAVING COUNT(DISTINCT h.nombre)=2;
  IF EXISTS (SELECT 1 FROM task_type WHERE id=target OR nombre=pilot_name) THEN
    IF (SELECT count(*) FROM task_type t JOIN step_definition d ON d.task_type_id=t.id JOIN handler h ON h.id=d.handler_id
        WHERE t.id=target AND t.nombre=pilot_name AND t.activo AND t.deleted_at IS NULL AND t.section_id=section_key
          AND h.nombre='schedule_update_business_hours' AND d.tipo_ejecucion='automatic') <> 1 OR
        (SELECT count(*) FROM form_field WHERE task_type_id=target AND id IN ('3e943bc2-421d-4ded-b542-12a9afa9578c','f4a2af0e-8b0f-4292-a19d-1c52c190b1eb')) <> 2 THEN
      RAISE EXCEPTION 'Conflicting business hours pilot. Inspect the existing configuration.';
    END IF;
    RETURN;
  END IF;
  INSERT INTO handler(id,nombre,created_at,updated_at)
    VALUES ('bd97a65c-8db9-4b5f-b782-4a9ceca3e62f','schedule_update_business_hours',now(),now()) ON CONFLICT(nombre) DO NOTHING;
  INSERT INTO task_type(id,section_id,nombre,descripcion,programable,activo,orden,created_at,updated_at)
    VALUES (target,section_key,pilot_name,'Pilot · Review and update weekly hours and special dates for multiple brands using one Excel file.',false,true,4,now(),now());
  INSERT INTO step_definition(id,task_type_id,nombre,orden,tipo_ejecucion,estrategia_asignacion,handler_id,created_at,updated_at)
    SELECT '2f0fb65e-2962-42c3-9b3d-519f4bfce9bb',target,'Update business hours',1,'automatic','round_robin',id,now(),now()
    FROM handler WHERE nombre='schedule_update_business_hours';
  INSERT INTO form_field(id,task_type_id,etiqueta,tipo,requerido,multiple,orden,created_at,updated_at)
    VALUES ('3e943bc2-421d-4ded-b542-12a9afa9578c',target,'Brand','select_brand',true,false,1,now(),now()),
           ('f4a2af0e-8b0f-4292-a19d-1c52c190b1eb',target,'Excel File','file',true,false,2,now(),now());
END
$hours$;
COMMIT;
