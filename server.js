
require("dotenv").config();
const express = require("express");
const Database = require("better-sqlite3");
const crypto = require("crypto");
const path = require("path");

const app = express();
const DB_PATH = process.env.DB_PATH || "sorteo.db";
const db = new Database(DB_PATH);
const PORT = Number(process.env.PORT || 3000);
const BASE_URL = process.env.BASE_URL || `http://localhost:${PORT}`;
const MP_ACCESS_TOKEN = process.env.MP_ACCESS_TOKEN || "";
const ADMIN_KEY = process.env.ADMIN_KEY || "cambiar";

app.use(express.json());
app.use(express.static(__dirname));

db.exec(`
CREATE TABLE IF NOT EXISTS numbers (
  number INTEGER PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'available',
  reservation_id TEXT,
  buyer_name TEXT,
  buyer_phone TEXT,
  expires_at INTEGER,
  payment_id TEXT,
  sold_at INTEGER
);
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  buyer_name TEXT NOT NULL,
  buyer_phone TEXT NOT NULL,
  numbers_json TEXT NOT NULL,
  total INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  preference_id TEXT,
  payment_id TEXT,
  created_at INTEGER NOT NULL
);
`);
const insertNumber = db.prepare("INSERT OR IGNORE INTO numbers(number) VALUES (?)");
const seed = db.transaction(() => {
  for (let i = 0; i < 200; i++) insertNumber.run(i);
});
seed();

function cleanupExpired() {
  const now = Date.now();
  db.prepare(`
    UPDATE numbers SET status='available', reservation_id=NULL, buyer_name=NULL,
    buyer_phone=NULL, expires_at=NULL
    WHERE status='reserved' AND expires_at < ?
  `).run(now);
}
function priceFor(qty) {
  const groupsOfFour = Math.floor(qty / 4);
  const remainder = qty % 4;
  let total = groupsOfFour * 10000;
  if (remainder === 1) total += 4000;
  if (remainder === 2) total += 6000;
  if (remainder === 3) total += 10000;
  return total;
}
function pad(n) { return String(n).padStart(3, "0"); }

app.get("/api/numbers", (req, res) => {
  cleanupExpired();
  const rows = db.prepare("SELECT number,status,expires_at FROM numbers ORDER BY number").all();
  res.json(rows.map(r => ({...r, label: pad(r.number)})));
});


app.get("/api/recent-sales", (req, res) => {
  const rows = db.prepare(`
    SELECT number, buyer_name, sold_at
    FROM numbers
    WHERE status='sold'
    ORDER BY sold_at DESC
    LIMIT 8
  `).all();
  res.json(rows.map(r => ({
    number: pad(r.number),
    buyer: r.buyer_name ? r.buyer_name.split(" ")[0] : "Comprador",
    soldAt: r.sold_at
  })));
});

app.post("/api/reserve", async (req, res) => {
  cleanupExpired();
  const { name, phone, numbers } = req.body || {};
  const selected = [...new Set((numbers || []).map(Number))].sort((a,b)=>a-b);
  if (!name || !phone || selected.length < 1) {
    return res.status(400).json({ error: "Completá nombre, teléfono y elegí números." });
  }
  if (selected.some(n => !Number.isInteger(n) || n < 0 || n > 199)) {
    return res.status(400).json({ error: "Hay un número inválido." });
  }

  const orderId = crypto.randomUUID();
  const expiresAt = Date.now() + 5 * 60 * 1000;
  const total = priceFor(selected.length);

  const reserveTx = db.transaction(() => {
    for (const n of selected) {
      const current = db.prepare("SELECT status FROM numbers WHERE number=?").get(n);
      if (!current || current.status !== "available") throw new Error(`El número ${pad(n)} ya no está disponible.`);
    }
    for (const n of selected) {
      db.prepare(`
        UPDATE numbers SET status='reserved',reservation_id=?,buyer_name=?,buyer_phone=?,expires_at=?
        WHERE number=?
      `).run(orderId, name.trim(), phone.trim(), expiresAt, n);
    }
    db.prepare(`
      INSERT INTO orders(id,buyer_name,buyer_phone,numbers_json,total,status,created_at)
      VALUES(?,?,?,?,?,'pending',?)
    `).run(orderId, name.trim(), phone.trim(), JSON.stringify(selected), total, Date.now());
  });

  try { reserveTx(); }
  catch (e) { return res.status(409).json({ error: e.message }); }

  if (!MP_ACCESS_TOKEN) {
    return res.json({
      orderId, total, expiresAt,
      demo: true,
      message: "Reserva creada. Falta configurar MP_ACCESS_TOKEN para cobrar."
    });
  }

  try {
    const prefResponse = await fetch("https://api.mercadopago.com/checkout/preferences", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${MP_ACCESS_TOKEN}`,
        "Content-Type": "application/json",
        "X-Idempotency-Key": orderId
      },
      body: JSON.stringify({
        items: [{
          id: orderId,
          title: `Sorteo Gallinas de Mendoza – ${selected.map(pad).join(", ")}`,
          quantity: 1,
          currency_id: "ARS",
          unit_price: total
        }],
        payer: { name: name.trim() },
        external_reference: orderId,
        notification_url: `${BASE_URL}/api/webhook`,
        back_urls: {
          success: `${BASE_URL}/?payment=success&order=${orderId}`,
          pending: `${BASE_URL}/?payment=pending&order=${orderId}`,
          failure: `${BASE_URL}/?payment=failure&order=${orderId}`
        },
        auto_return: "approved",
        expires: true,
        expiration_date_from: new Date().toISOString(),
        expiration_date_to: new Date(expiresAt).toISOString()
      })
    });
    const pref = await prefResponse.json();
    if (!prefResponse.ok) throw new Error(pref.message || "No se pudo crear el pago.");

    db.prepare("UPDATE orders SET preference_id=? WHERE id=?").run(pref.id, orderId);
    res.json({ orderId, total, expiresAt, checkoutUrl: pref.init_point });
  } catch (e) {
    db.prepare("UPDATE numbers SET status='available',reservation_id=NULL,buyer_name=NULL,buyer_phone=NULL,expires_at=NULL WHERE reservation_id=?").run(orderId);
    db.prepare("UPDATE orders SET status='error' WHERE id=?").run(orderId);
    res.status(500).json({ error: e.message });
  }
});

app.post("/api/webhook", async (req, res) => {
  res.sendStatus(200);
  try {
    const paymentId = req.query["data.id"] || req.body?.data?.id;
    if (!paymentId || !MP_ACCESS_TOKEN) return;

    const r = await fetch(`https://api.mercadopago.com/v1/payments/${paymentId}`, {
      headers: { "Authorization": `Bearer ${MP_ACCESS_TOKEN}` }
    });
    const payment = await r.json();
    if (!r.ok) return;

    const orderId = payment.external_reference;
    if (!orderId) return;

    if (payment.status === "approved") {
      const sellTx = db.transaction(() => {
        db.prepare("UPDATE orders SET status='approved',payment_id=? WHERE id=?").run(String(payment.id), orderId);
        db.prepare(`
          UPDATE numbers SET status='sold',payment_id=?,sold_at=?,expires_at=NULL
          WHERE reservation_id=?
        `).run(String(payment.id), Date.now(), orderId);
      });
      sellTx();
    } else if (["rejected","cancelled","refunded","charged_back"].includes(payment.status)) {
      db.prepare("UPDATE orders SET status=? WHERE id=?").run(payment.status, orderId);
      db.prepare(`
        UPDATE numbers SET status='available',reservation_id=NULL,buyer_name=NULL,buyer_phone=NULL,expires_at=NULL
        WHERE reservation_id=? AND status='reserved'
      `).run(orderId);
    }
  } catch (e) {
    console.error("Webhook error:", e.message);
  }
});


app.get("/api/order/:id", (req, res) => {
  const order = db.prepare(`
    SELECT id,buyer_name,buyer_phone,numbers_json,total,status,payment_id,created_at
    FROM orders WHERE id=?
  `).get(req.params.id);
  if (!order) return res.status(404).json({ error: "Compra no encontrada." });
  res.json({
    id: order.id,
    buyerName: order.buyer_name,
    buyerPhone: order.buyer_phone,
    numbers: JSON.parse(order.numbers_json),
    total: order.total,
    status: order.status,
    paymentId: order.payment_id,
    createdAt: order.created_at
  });
});

app.get("/admin", (req, res) => {
  res.sendFile(path.join(__dirname, "admin.html"));
});

app.get("/api/admin/export.csv", (req, res) => {
  if (req.query.key !== ADMIN_KEY) return res.status(401).send("Clave incorrecta");
  cleanupExpired();
  const rows = db.prepare(`
    SELECT buyer_name,buyer_phone,numbers_json,total,status,payment_id,created_at
    FROM orders ORDER BY created_at DESC
  `).all();
  const esc = value => `"${String(value ?? "").replace(/"/g, '""')}"`;
  const csv = [
    ["Nombre","WhatsApp","Números","Importe","Estado","Pago ID","Fecha"].map(esc).join(","),
    ...rows.map(r => [
      r.buyer_name,
      r.buyer_phone,
      JSON.parse(r.numbers_json).map(pad).join(" "),
      r.total,
      r.status,
      r.payment_id || "",
      new Date(r.created_at).toISOString()
    ].map(esc).join(","))
  ].join("\n");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", "attachment; filename=ventas-sorteo-gallinas.csv");
  res.send("\uFEFF" + csv);
});

app.get("/api/admin", (req, res) => {
  if (req.query.key !== ADMIN_KEY) return res.status(401).json({ error: "Clave incorrecta" });
  cleanupExpired();
  const numbers = db.prepare("SELECT * FROM numbers ORDER BY number").all();
  const orders = db.prepare("SELECT * FROM orders ORDER BY created_at DESC").all();
  const stats = {
    sold: numbers.filter(n => n.status === "sold").length,
    reserved: numbers.filter(n => n.status === "reserved").length,
    available: numbers.filter(n => n.status === "available").length,
    revenue: orders.filter(o => o.status === "approved").reduce((s,o)=>s+o.total,0)
  };
  res.json({ stats, numbers, orders });
});

app.listen(PORT, () => console.log(`Sorteo listo en ${BASE_URL}`));
