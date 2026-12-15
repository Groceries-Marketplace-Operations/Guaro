# Reenvío de eventos y confirmación de pedidos

En **Aplicaciones → Webhook de órdenes**, cada aplicación tiene dos ajustes independientes. Las marcas que comparten una aplicación usan la misma configuración.

## Reenviar una copia

Activa el reenvío y guarda la URL de destino para recibir los eventos de esa aplicación. Tequila pone en cola una copia del cuerpo JSON original por cada solicitud autenticada. Incluye `orderNew`, `deliveryStatus`, `orderCancel` y eventos que Tequila desconoce, por ejemplo `orderReady`. El cuerpo conserva los espacios, el orden de las claves y los identificadores de 64 bits. Las cabeceras HTTP son las de Tequila.

- Dos recepciones idénticas generan dos entregas con diferentes valores en `X-Guaro-Delivery-Id`. Los reintentos de una misma entrega conservan su ID.
- `X-Guaro-Event` identifica el tipo del evento. Si falta el tipo o no se puede incluir en la cabecera, Tequila usa `unknown` y conserva el cuerpo original.
- El envío es asíncrono. El destino puede recibir los eventos en otro orden. El acuse de recibo de Tequila no garantiza que el destino ya haya respondido.
- Cuando el tipo es desconocido, Tequila devuelve 200 después de guardar la copia para envío. Sin un destino habilitado mantiene el rechazo 400. Estos eventos no cuentan como pedidos ni alteran el indicador de finalización.
- Tequila exige un token válido y un objeto JSON de hasta 1 MiB. Rechaza un `app_id` explícito que no corresponde a la aplicación. La validación local de los campos de cada pedido es independiente del reenvío.
- Si el destino no responde, se respeta la preferencia de reintento de la aplicación. Los errores HTTP 408, 429 y 5xx pueden generar reintentos.

## Aceptación automática

Cuando está activa, Tequila intenta confirmar el pedido con DiDi al recibir `orderNew`. Si se habilita la segunda confirmación, tras la primera exitosa espera el intervalo configurado. El valor inicial es 10 segundos. Se permiten de 1 a 120 segundos enteros. El segundo envío depende del tiempo restante de la solicitud y de que otra recepción no haya ocupado ya esa segunda confirmación.

Al apagar la segunda confirmación, una nueva recepción de un pedido ya aceptado no vuelve a confirmarlo. La recuperación de fallos sin confirmación exitosa conserva sus protecciones. Una solicitud en curso mantiene los valores que leyó al iniciar.

Con la aceptación automática apagada, Tequila conserva los ajustes para cuando se reactive y no confirma pedidos. El reenvío sigue su propia configuración.
