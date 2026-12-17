# Cierre automático por CR de tienda

En **Integraciones → Alertas de CR**, selecciona una marca y abre **Configuración**. Las alertas de marca y los cierres de tienda se activan de forma independiente.

## Reglas de cierre

| Campo de la marca | Valor inicial | Función |
| --- | --- | --- |
| `crAutoClosureEnabled` | Desactivado | Habilita el cierre automático de tiendas. |
| `crAutoClosureMinOrders` | 3 | Mínimo de órdenes computables para la regla de CR bajo. |
| `crAutoClosureThreshold` | 50% | Se solicita el cierre cuando el CR es estrictamente inferior al umbral. |
| `crAutoClosureConsecutiveCancellations` | 0 | Con un entero positivo X, se solicita el cierre si las últimas X órdenes terminadas son cancelaciones computables. El valor 0 desactiva esta regla. |

La racha de cancelaciones puede cerrar la tienda aunque tenga menos órdenes que el mínimo para CR. Con mínimo 5 y racha 3, tres cancelaciones consecutivas bastan. El CR se obtiene dividiendo las completadas entre la suma de completadas y cancelaciones computables. Cuentan las cancelaciones 902, 921, 922, 923, 961, 971 y 981. Una completada o una cancelación excluida (901) interrumpe la racha. Las órdenes en curso quedan fuera. Se ordena por hora de terminación, con desempate por hora de creación y después por el ID de la orden, de mayor a menor.

Por ejemplo, una tienda con 11 órdenes completadas seguidas de 4 cancelaciones computables tiene un CR de 73.33%. Con mínimo 3, umbral 60% y 3 consecutivas, se solicita el cierre por las cancelaciones finales.

Las evaluaciones terminan cada cuarto de hora, de 06:00 a 03:00 del día siguiente, en hora de Ciudad de México. El acumulado comienza a las 04:00 del día operativo de cada marca: Ciudad de México para MX, Bogotá para CO y Costa Rica para CR. Antes de las 04:00, el día operativo comenzó el día anterior. Los intervalos incluyen el inicio y excluyen el final.

Se usan las órdenes persistidas por Order Webhooks y las tiendas de la marca, aislando por aplicación. Las cancelaciones genéricas (170) se consultan en el detalle de DiDi al recibir el webhook, incluso cuando solo están habilitados los cierres. La tarea periódica reintenta los casos que DiDi no clasificó. El historial los muestra como «En proceso de clasificación»; no entran en el CR. Si siguen pendientes para una tienda, se registra `incomplete` y no se cierra con un CR potencialmente incorrecto. El siguiente cuarto de hora vuelve a evaluar el acumulado. No se reconstruyen órdenes de antes del despliegue de la recepción de estados.

## Ejecución y protección de Auto Open

Cada evaluación queda registrada con métricas, reglas y IDs de las órdenes utilizadas. Una solicitud de cierre por tienda y día operativo se persiste antes de llamar a DiDi. El cierre utiliza `/v1/shop/shop/setStatus`, `biz_status: 2` y `auto_switch: 2`, como grocery_tools.

La solicitud se reclama mediante actualización condicional, con hasta tres intentos. Antes de enviar, se verifica de nuevo que la aplicación y su webhook estén activos, que la tienda siga asociada a la marca/aplicación, que la función siga activada y que aún se cumpla alguna de las dos reglas de cierre. Un cierre cancelado por revalidación puede volver a solicitarse en una evaluación posterior si vuelve a cumplir la regla. Un cierre confirmado nunca se repite durante ese día operativo. Una respuesta explícita de error se registra como `failed`; un timeout o un fallo de persistencia después del envío se registra como `unknown`, no como éxito.

Auto Open omite tiendas con solicitudes pendientes, en proceso, confirmadas o de resultado incierto hasta terminar su día operativo. Comprueba la protección al preparar cada lote, también en dry-run, y de nuevo inmediatamente antes de llamar a DiDi. El permiso final y la creación/ejecución del cierre comparten el bloqueo de marca de PostgreSQL, para evitar que una apertura simultánea deshaga un cierre. El resumen de Auto Open, las tarjetas de cada país y el desglose por marca muestran **Protegidas por CR hoy**. Estas tiendas se descuentan de las incluidas y se pueden filtrar en **Ver tiendas**. Las categorías son excluyentes. Si coinciden varias causas, primero se cuenta la falta de aplicación activa, luego la emergencia vigente y por último la protección de CR. La vista se actualiza cada minuto.

La protección termina a las siguientes 04:00 locales aunque la configuración se desactive después de un cierre. Esta integración no envía reaperturas: Auto Open podrá abrir la tienda en su próxima ejecución elegible, respetando las demás protecciones, como Store Emergencies. Las operaciones manuales de Forced Open conservan su comportamiento; la regla solicitada protege específicamente Auto Open. Una petición de cierre caducada no se ejecuta durante otro día operativo.

## Consulta de órdenes

En **Cierres** y **Evaluaciones** se puede buscar por nombre o ID de tienda y consultar páginas de 100 registros. **Ver IDs** permite copiar los `order_id` por categoría. La racha final es un subconjunto de las canceladas. En un cierre confirmado se guardan los datos de la revalidación anterior al envío, aunque difieran de la evaluación inicial. Los registros de cierre anteriores a la migración muestran **Sin IDs** porque solo las evaluaciones guardaban ese detalle.

## D-Chat y despliegue

Configurar `DCHAT_URL` y **`DCHAT_STORE_CLOSURE_GROUP_ID`** con el grupo específico de cierres de grocery_tools. No se usa `DCHAT_GROUP_ID` como alternativa. Docker Compose de producción pasa la nueva variable al backend.

El historial distingue estado del cierre y estado de su notificación. D-Chat recibe mensajes claramente distintos para cierre confirmado, fallido o incierto. Se reintenta la notificación hasta tres veces sin volver a cerrar la tienda. Como el contrato D-Chat no tiene clave de idempotencia, una caída tras aceptar el mensaje puede provocar una notificación duplicada.

Aplicar las migraciones, incluida `20261215010000_store_cr_consecutive_cancellations`, regenerar Prisma y desplegar backend y frontend. Las marcas existentes mantienen sus reglas hasta que se configure un número de cancelaciones consecutivas mayor que cero.

El coordinador despierta cada minuto para recuperar solicitudes/notificaciones pendientes; la restricción única de decisiones mantiene una sola evaluación por tienda y cuarto de hora. No se recuperan todas las ventanas históricas de una caída prolongada: la siguiente evaluación usa el acumulado vigente.

## Verificación

Las pruebas de `store-cr.test.ts` cubren reglas, día operativo, duplicados, aislamiento por tienda/aplicación, revalidación, respuestas de DiDi, fallos de confirmación, grupo específico, notificaciones y bloqueo/expiración de Auto Open. `auto-open-release.test.ts` prueba las omisiones por CR en dry-run y live, y el bloqueo que aparece entre la selección y la apertura. No realizan cierres ni envíos reales.
