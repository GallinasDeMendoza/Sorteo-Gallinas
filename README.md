# Sorteo Gallinas de Mendoza — 200 números

## Configuración
1. Instalá Node.js 20 o superior.
2. Copiá `.env.example` como `.env`.
3. Colocá tu Access Token de producción de Mercado Pago.
4. Definí `BASE_URL` con la URL pública HTTPS.
5. Ejecutá:
   npm install
   npm start

## Funcionamiento
- Números 000 a 199.
- 1 número: $4.000.
- 2 números: $6.000.
- 4 números: $10.000.
- Más cantidades: cada par suma $6.000 y un número suelto suma $4.000.
- Reserva por 5 minutos.
- Mercado Pago confirma el pago por Webhook.
- Solo entonces los números quedan vendidos.

## Panel privado
Abrí:
`https://TU-DOMINIO.com/api/admin?key=TU_ADMIN_KEY`

## Antes de cobrar
- Probá la integración.
- Configurá Webhooks de pagos en Mercado Pago.
- Usá una URL pública HTTPS.
- Cambiá `ADMIN_KEY`.
- Consultá los requisitos legales aplicables al sorteo.

## Mejoras incluidas
- Contador en vivo de disponibles, vendidos y porcentaje completado.
- Sección de últimas compras confirmadas.
- Mensaje claro al volver de Mercado Pago.
- Botón de WhatsApp con mensaje preparado para enviar el comprobante.
- El envío automático de WhatsApp requiere contratar/configurar WhatsApp Business API.

## Bases visibles del sorteo
- Fecha: lunes 10 de agosto de 2026.
- Referencia: extracto oficial de la Quiniela Nocturna de Mendoza.
- 1.er premio: Viaje al Monumental para River vs Argentinos (domingo 16/08/2026), definido por el primer puesto.
- 2.º premio: segundo puesto.
- 3.er premio: tercer puesto.
- Conversión para 200 números: se toman las últimas tres cifras y se calcula el resto al dividir por 200.
  - Ejemplo: 847 % 200 = 47, por lo tanto gana el 047.
- Si se repite un ganador, se continúa con el puesto siguiente del extracto.
- Prevalece siempre el extracto oficial del Instituto Provincial de Juegos y Casinos de Mendoza.

## Premio principal
- Traslado ida y vuelta desde Mendoza al Monumental para River vs Argentinos Juniors, domingo 16/08/2026.
- No incluye entrada al partido.

## Panel de administrador visual
Abrí `https://TU-DOMINIO.onrender.com/admin` e ingresá con `ADMIN_KEY`.
Incluye recaudación, números vendidos/reservados/disponibles, compradores, buscador y exportación CSV.

## Comprobante por WhatsApp
Al volver de Mercado Pago, el comprador ve sus números, el importe y la fecha del sorteo, con un botón que abre WhatsApp con el mensaje preparado.

## Verificación de persistencia
Esta versión no usa SQLite ni `sorteo.db`. Todas las ventas, reservas y números viven en Supabase.
Para comprobarlo antes de reabrir ventas:
1. Realizar una compra de prueba con otra cuenta.
2. Confirmar que el número quede vendido.
3. Hacer un redeploy manual en Render.
4. Confirmar que el número siga vendido y la compra continúe en `/admin`.

## Asignación excepcional de pago ya realizado
El panel `/admin` incluye “Asignar números ya pagados”, pensado únicamente para reasignar números de una operación de Mercado Pago ya cobrada.
