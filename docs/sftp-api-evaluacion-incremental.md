# Evaluación de envíos incrementales de SFTP to API

Propuesta sin implementar. Conviene medir primero el efecto del filtro de tiendas de la marca. Las seis ejecuciones de la captura son Delta. La de las 14:00 duró 16 min 42 s y registró 106 archivos leídos, 116 envíos y 93 errores de archivo o tienda. El contador de envíos incluye fallos de autenticación. Estos datos no indican cuántos productos cambiaron ni cuánto tiempo se perdió por causa.

## Qué comparar

- **Delta** envía únicamente identificador y stock. Para detectar cambios basta con el último stock confirmado por aplicación, marca, tienda y producto. Una ausencia en un Delta no implica stock cero. Un cero explícito sí puede ser un cambio.
- **Full** construye categorías y reemplaza el menú completo con `merge_policy: 1`. Mandar solo diferencias por esta ruta podría eliminar productos. Evaluar primero omitir menús idénticos mediante una huella del menú normalizado, sin token, siempre que se conozca el estado publicado y se incluyan cambios de stock posteriores. Para cambios parciales de catálogo hace falta verificar una ruta que soporte altas, modificaciones y bajas.
- La tabla `BrandShopItem` contiene disponibilidad, pero carece del stock numérico y del precio. La auditoría de envíos tampoco certifica el estado remoto. Un Full aceptado puede seguir pendiente de publicación.

## Tamaño y tiempo estimados

Prueba local en memoria con 10,000 productos sintéticos, IDs de 13 dígitos, stock de 0 a 122, precios enteros, nombres de unas 30 letras y categorías generadas con `groceryPayload`. Una sola versión por tienda. MB y GB decimales.

| Datos | Una tienda | 100 tiendas | 1,000 tiendas |
|---|---:|---:|---:|
| Menú JSON | 1.50 MB | 150 MB | 1.50 GB |
| Menú JSON con gzip | 0.202 MB | 20.2 MB | 202 MB |
| Pares de ID y stock en JSON | 0.211 MB | 21.1 MB | 211 MB |
| Pares de ID y stock con gzip | 0.058 MB | 5.8 MB | 58 MB |

Multiplicar por el total real de productos dividido entre 10,000 para estimar el equivalente de tiendas de la muestra. Los datos reales comprimen de forma diferente. No se incluyen versiones, auditorías, índices, cifrado, respaldos ni archivos temporales. Una fila SQL por producto requeriría medir por separado el tamaño de tabla e índices.

Con 5% de productos modificados, la mediana de 31 repeticiones fue 9.2 ms para leer el JSON de pares ya en memoria, construir un mapa, comparar y serializar los cambios. Excluye SFTP, CSV, disco, persistencia, cifrado y red. La lectura del origen y el análisis del archivo compartido siguen siendo necesarios.

Delta procesa hasta 2,000 artículos por petición y espera 60 segundos entre peticiones de la misma aplicación y tienda. Con 10,000 artículos en un archivo para una tienda, pasar de 5 lotes a 1 de 500 evita cuatro esperas internas, unos 4 minutos si los cinco lotes se hubieran enviado correctamente. Con 1,500 artículos y 100 cambios sigue habiendo una petición. Si no hay cambios se puede evitar por completo. Una petición anterior puede imponer una espera inicial.

## Cómo decidir

1. Medir durante una semana los productos por tienda, lotes, esperas del limitador, tiempos de descarga, procesamiento y API, y errores por tipo tras aplicar el filtro.
2. Simular la comparación sin suprimir envíos. Medir cuántos lotes se evitarían en cada tienda y los percentiles 50 y 95 de duración y almacenamiento.
3. Si el ahorro lo justifica, probar Delta en una marca. Actualizar el estado solo tras éxito de cada lote, serializar escrituras por tienda, invalidar tras respuestas inciertas o cambios externos y conciliar periódicamente con el estado remoto. Si falta una referencia fiable, enviar el lote completo. Conservar un mecanismo para forzar resincronización.
