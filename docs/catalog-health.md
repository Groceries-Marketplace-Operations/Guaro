# LiteLLM en Salud del catálogo

## Auditar desde el equipo conectado a la VPN

1. Conéctate a la VPN en Cisco Secure Client. Introduce tus credenciales de red solo en Cisco.
2. En Tequila abre **Catálogo → Salud del catálogo**. Selecciona un Excel o pulsa **Probar ejemplo**. El ejemplo contiene 1,000 productos ficticios y 50 combinaciones de categoría incorrectas.
3. Para revisar la clasificación con IA, abre **Auditar con IA**. Usa tu clave de API de LiteLLM y pulsa **Auditar desde el navegador**. El navegador consulta a Tequila las instrucciones para la lista de categorías. Envía los nombres y categorías de productos a LiteLLM con esa clave durante esta ejecución. No se envían los identificadores originales a LiteLLM.
4. Si no se conecta, verifica el acceso del equipo a la red interna y el permiso del navegador para la red local. LiteLLM debe admitir las solicitudes HTTPS desde el origen de Tequila, incluido el preflight de CORS para Authorization y Content-Type. La validación del Excel funciona sin VPN.

## Configurar la clave compartida para auditar desde el servidor

1. Inicia sesión en Tequila con el rol `super_admin`. Entra en **Ajustes → LiteLLM** (`/tequila/settings?tab=litellm`).
2. Pega la API key del proyecto, sin el prefijo `Bearer`, y elige **Guardar clave**. El ajuste es compartido por el ambiente y se aplica al siguiente lote sin reiniciar servicios.
3. Pulsa **Probar conexión**. El servidor consulta los modelos de LiteLLM y comprueba si aparece `gpt-5.4-mini`. La prueba no envía productos.
4. Para rotar la clave, escribe una nueva y usa **Reemplazar clave**. Para retirarla utiliza **Eliminar clave** y confirma. La validación de Excel funciona sin credencial.

La etiqueta **Clave configurada** indica que la clave se guardó. El acceso al modelo se comprueba aparte. Si falla la conexión, revisa que el servidor de Tequila pueda resolver y alcanzar `llm-proxy.intra.didiglobal.com` por HTTPS. Si el servicio rechaza la clave, revisa la credencial y los permisos del proyecto.

## Despliegue y acceso

- El despliegue del backend aplica la migración `20261215020000_catalog_health_credential`. La clave se almacena cifrada con AES-256-GCM en una tabla independiente de los catálogos públicos de ajustes. Se usa `CATALOG_HEALTH_ENCRYPTION_KEY` si está definida, o la clave de cifrado existente `APP_SECRET_ENCRYPTION_KEY`. Conserva la misma clave de cifrado de 32 bytes hexadecimales en todas las instancias del ambiente.
- El formulario de superadministración está disponible independientemente de la sección de auditoría. La sección está habilitada en el espejo local 5273. Para incluir la sección en otra instalación, compila el frontend con `VITE_ENABLE_CATALOG_HEALTH=true`. Este parámetro solo controla la sección. La API key se establece en Ajustes y nunca se incluye en el frontend.
- Las cuentas con `brands.view` pueden auditar mediante el servidor sin recibir la credencial. El servidor arma las solicitudes de clasificación y verificación con el modelo, las reglas y el destino definidos en el backend.
- La clave compartida requiere que el propio servidor pueda acceder a LiteLLM. La VPN del equipo solo permite el acceso desde el navegador en ese equipo. Los informes se guardan en ese navegador, separados por usuario, con un máximo de 15.
