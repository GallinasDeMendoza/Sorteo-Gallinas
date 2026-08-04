# INSTALACIÓN URGENTE — BASE PERMANENTE

NO publiques ni vendas hasta completar estos pasos.

1. Crear un proyecto gratuito en Supabase.
2. Abrir SQL Editor, pegar todo el contenido de `SUPABASE-INSTALACION.sql` y tocar Run.
3. En Supabase > Project Settings > API copiar:
   - Project URL
   - service_role key (secreta; nunca compartirla públicamente)
4. En Render > Sorteo-Gallinas > Environment agregar:
   - SUPABASE_URL = Project URL
   - SUPABASE_SERVICE_ROLE_KEY = service_role key
   Mantener BASE_URL, MP_ACCESS_TOKEN, ADMIN_KEY y NODE_VERSION.
5. Subir todos los archivos de esta carpeta a GitHub y esperar Deploy live.
6. Abrir `/api/health`; debe responder `ok: true` y `database: 200 números`.
7. Entrar a `/admin`, iniciar con ADMIN_KEY y tocar “Recuperar ventas de Mercado Pago”.
8. Comparar números e importes con Mercado Pago antes de volver a vender.

IMPORTANTE: DB_PATH ya no se usa. Los datos quedan en Supabase aunque Render se reinicie o se actualice el diseño.
