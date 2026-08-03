# Publicación en Render

Para ventas reales no uses el plan Free: su disco es temporal y puede borrar la base de datos.
Usá Starter con un Persistent Disk de 1 GB montado en `/var/data`.

Configuración:
- Build Command: `npm install`
- Start Command: `node server.js`
- DB_PATH: `/var/data/sorteo.db`
- BASE_URL: la URL HTTPS que te asigne Render
- MP_ACCESS_TOKEN: cargar en secreto desde Mercado Pago
- ADMIN_KEY: una clave privada larga

No publiques el Access Token ni la clave de administrador en GitHub.
