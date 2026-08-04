require("dotenv").config();
const express = require("express");
const crypto = require("crypto");
const path = require("path");
const { createClient } = require("@supabase/supabase-js");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const BASE_URL = process.env.BASE_URL || `http://localhost:${PORT}`;
const MP_ACCESS_TOKEN = process.env.MP_ACCESS_TOKEN || "";
const ADMIN_KEY = process.env.ADMIN_KEY || "cambiar";
const SUPABASE_URL = process.env.SUPABASE_URL || "";
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const RAFFLE_START_DATE = process.env.RAFFLE_START_DATE || "2026-08-03T00:00:00-03:00";

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error("Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY.");
}
const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }
});

app.use(express.json());
app.use(express.static(__dirname));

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
function requireAdmin(req, res) {
  if (req.query.key !== ADMIN_KEY && req.body?.key !== ADMIN_KEY) {
    res.status(401).json({ error: "Clave incorrecta" });
    return false;
  }
  return true;
}
async function cleanupExpired() {
  const { error } = await db.rpc("cleanup_expired_reservations");
  if (error) throw error;
}

app.get("/api/health", async (_req, res) => {
  const { count, error } = await db.from("numbers").select("*", { count: "exact", head: true });
  res.status(error ? 500 : 200).json({ ok: !error, database: error ? error.message : `${count} números` });
});

app.get("/api/numbers", async (_req, res) => {
  try {
    await cleanupExpired();
    const { data, error } = await db.from("numbers").select("number,status,expires_at").order("number");
    if (error) throw error;
    res.json(data.map(r => ({ ...r, label: pad(r.number) })));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get("/api/recent-sales", async (_req, res) => {
  try {
    const { data, error } = await db.from("numbers")
      .select("number,buyer_name,sold_at").eq("status", "sold")
      .order("sold_at", { ascending: false }).limit(8);
    if (error) throw error;
    res.json(data.map(r => ({
      number: pad(r.number),
      buyer: r.buyer_name ? r.buyer_name.split(" ")[0] : "Comprador",
      soldAt: r.sold_at
    })));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post("/api/reserve", async (req, res) => {
  try {
    await cleanupExpired();
    const { name, phone, email, numbers } = req.body || {};
    const selected = [...new Set((numbers || []).map(Number))].sort((a,b)=>a-b);
    if (!name || !phone || !email || selected.length < 1) return res.status(400).json({ error: "Completá nombre, teléfono, email y elegí números." });
    if (selected.some(n => !Number.isInteger(n) || n < 0 || n > 199)) return res.status(400).json({ error: "Hay un número inválido." });

    const orderId = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    const total = priceFor(selected.length);
    const { error: reserveError } = await db.rpc("reserve_numbers", {
      p_order_id: orderId, p_name: name.trim(), p_phone: phone.trim(),
      p_email: email.trim().toLowerCase(), p_numbers: selected, p_total: total, p_expires_at: expiresAt
    });
    if (reserveError) return res.status(409).json({ error: reserveError.message });

    if (!MP_ACCESS_TOKEN) return res.json({ orderId, total, expiresAt, demo: true, message: "Reserva creada. Falta configurar MP_ACCESS_TOKEN para cobrar." });

    try {
      const prefResponse = await fetch("https://api.mercadopago.com/checkout/preferences", {
        method: "POST",
        headers: { "Authorization": `Bearer ${MP_ACCESS_TOKEN}`, "Content-Type": "application/json", "X-Idempotency-Key": orderId },
        body: JSON.stringify({
          items: [{ id: orderId, title: `Sorteo Gallinas de Mendoza – ${selected.map(pad).join(", ")}`, quantity: 1, currency_id: "ARS", unit_price: total }],
          payer: { name: name.trim(), email: email.trim().toLowerCase() }, external_reference: orderId,
          notification_url: `${BASE_URL}/api/webhook`,
          back_urls: { success: `${BASE_URL}/?payment=success&order=${orderId}`, pending: `${BASE_URL}/?payment=pending&order=${orderId}`, failure: `${BASE_URL}/?payment=failure&order=${orderId}` },
          auto_return: "approved", expires: true,
          expiration_date_from: new Date().toISOString(), expiration_date_to: expiresAt,
          metadata: { raffle_numbers: selected, buyer_phone: phone.trim(), buyer_email: email.trim().toLowerCase() }
        })
      });
      const pref = await prefResponse.json();
      if (!prefResponse.ok) throw new Error(pref.message || "No se pudo crear el pago.");
      const { error } = await db.from("orders").update({ preference_id: pref.id }).eq("id", orderId);
      if (error) throw error;
      res.json({ orderId, total, expiresAt, checkoutUrl: pref.init_point });
    } catch (e) {
      await db.rpc("release_order", { p_order_id: orderId, p_status: "error" });
      res.status(500).json({ error: e.message });
    }
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post("/api/webhook", async (req, res) => {
  res.sendStatus(200);
  try {
    const paymentId = req.query["data.id"] || req.body?.data?.id;
    if (!paymentId || !MP_ACCESS_TOKEN) return;
    const r = await fetch(`https://api.mercadopago.com/v1/payments/${paymentId}`, { headers: { "Authorization": `Bearer ${MP_ACCESS_TOKEN}` } });
    const payment = await r.json();
    if (!r.ok) return;
    const orderId = payment.external_reference;
    if (!orderId) return;
    if (payment.status === "approved") {
      const { error } = await db.rpc("approve_order", { p_order_id: orderId, p_payment_id: String(payment.id) });
      if (error) console.error("Approve error:", error.message);
    } else if (["rejected","cancelled","refunded","charged_back"].includes(payment.status)) {
      await db.rpc("release_order", { p_order_id: orderId, p_status: payment.status });
    }
  } catch (e) { console.error("Webhook error:", e.message); }
});

app.get("/api/order/:id", async (req, res) => {
  const { data, error } = await db.from("orders").select("id,buyer_name,buyer_phone,buyer_email,numbers,total,status,payment_id,created_at").eq("id", req.params.id).maybeSingle();
  if (error) return res.status(500).json({ error: error.message });
  if (!data) return res.status(404).json({ error: "Compra no encontrada." });
  res.json({ id:data.id, buyerName:data.buyer_name, buyerPhone:data.buyer_phone, buyerEmail:data.buyer_email, numbers:data.numbers, total:data.total, status:data.status, paymentId:data.payment_id, createdAt:data.created_at });
});

app.get("/admin", (_req, res) => res.sendFile(path.join(__dirname, "admin.html")));

app.get("/api/admin", async (req, res) => {
  if (!requireAdmin(req, res)) return;
  try {
    await cleanupExpired();
    const [{ data: numbers, error: ne }, { data: orders, error: oe }] = await Promise.all([
      db.from("numbers").select("*").order("number"),
      db.from("orders").select("*").order("created_at", { ascending:false })
    ]);
    if (ne) throw ne; if (oe) throw oe;
    const stats = {
      sold: numbers.filter(n=>n.status==="sold").length,
      reserved: numbers.filter(n=>n.status==="reserved").length,
      available: numbers.filter(n=>n.status==="available").length,
      revenue: orders.filter(o=>o.status==="approved").reduce((s,o)=>s+Number(o.total),0)
    };
    res.json({ stats, numbers, orders: orders.map(o=>({ ...o, numbers_json: JSON.stringify(o.numbers) })) });
  } catch(e) { res.status(500).json({ error:e.message }); }
});

app.get("/api/admin/export.csv", async (req, res) => {
  if (!requireAdmin(req, res)) return;
  const { data: rows, error } = await db.from("orders").select("*").order("created_at", { ascending:false });
  if (error) return res.status(500).send(error.message);
  const esc = v => `"${String(v ?? "").replace(/"/g,'""')}"`;
  const csv = [
    ["Nombre","WhatsApp","Email","Números","Importe","Estado","Pago ID","Fecha"].map(esc).join(","),
    ...rows.map(r=>[r.buyer_name,r.buyer_phone,r.buyer_email||"",(r.numbers||[]).map(pad).join(" "),r.total,r.status,r.payment_id||"",new Date(r.created_at).toISOString()].map(esc).join(","))
  ].join("\n");
  res.setHeader("Content-Type","text/csv; charset=utf-8");
  res.setHeader("Content-Disposition","attachment; filename=ventas-sorteo-gallinas.csv");
  res.send("\uFEFF"+csv);
});

function extractNumbers(payment) {
  const metadataNums = payment.metadata?.raffle_numbers;
  if (Array.isArray(metadataNums) && metadataNums.length) return metadataNums.map(Number);
  const texts = [payment.description, ...(payment.additional_info?.items || []).map(i=>i.title)].filter(Boolean).join(" ");
  const afterDash = texts.split(/[–—-]/).slice(1).join(" ") || texts;
  return [...new Set((afterDash.match(/\b\d{3}\b/g)||[]).map(Number).filter(n=>n>=0&&n<=199))];
}


app.post("/api/admin/assign-already-paid", async (req, res) => {
  if (!requireAdmin(req, res)) return;
  try {
    const { name, phone, email, numbers, total, paymentId, paidAt } = req.body || {};
    const selected = [...new Set((numbers || []).map(Number))].sort((a,b)=>a-b);
    if (!name || !email || !paymentId || !selected.length) {
      return res.status(400).json({ error: "Completá nombre, email, ID de pago y números." });
    }
    if (selected.some(n => !Number.isInteger(n) || n < 0 || n > 199)) {
      return res.status(400).json({ error: "Hay un número inválido." });
    }
    const orderId = `manual-mp-${String(paymentId).trim()}-${crypto.randomUUID().slice(0,8)}`;
    const { error } = await db.rpc("assign_already_paid_numbers", {
      p_order_id: orderId,
      p_name: name.trim(),
      p_phone: (phone || "").trim(),
      p_email: email.trim().toLowerCase(),
      p_numbers: selected,
      p_total: Number(total || priceFor(selected.length)),
      p_payment_id: String(paymentId).trim(),
      p_created_at: paidAt ? new Date(paidAt).toISOString() : new Date().toISOString()
    });
    if (error) throw error;
    res.json({ ok: true, orderId, numbers: selected.map(pad) });
  } catch (e) {
    res.status(409).json({ error: e.message });
  }
});

app.post("/api/admin/recover-mercadopago", async (req, res) => {
  if (!requireAdmin(req, res)) return;
  if (!MP_ACCESS_TOKEN) return res.status(400).json({ error:"Falta MP_ACCESS_TOKEN" });
  try {
    const begin = new Date(RAFFLE_START_DATE).toISOString();
    const end = new Date().toISOString();
    const url = new URL("https://api.mercadopago.com/v1/payments/search");
    url.searchParams.set("sort","date_created"); url.searchParams.set("criteria","desc");
    url.searchParams.set("range","date_created"); url.searchParams.set("begin_date",begin); url.searchParams.set("end_date",end); url.searchParams.set("limit","100");
    const r = await fetch(url, { headers:{ Authorization:`Bearer ${MP_ACCESS_TOKEN}` } });
    const body = await r.json();
    if (!r.ok) throw new Error(body.message || "No se pudo consultar Mercado Pago");
    let recovered=0, skipped=0; const details=[];
    for (const p of body.results || []) {
      if (p.status !== "approved") continue;
      const numbers = extractNumbers(p);
      if (!numbers.length) { skipped++; continue; }
      const buyer = [p.payer?.first_name, p.payer?.last_name].filter(Boolean).join(" ")
        || p.payer?.email || "Venta Mercado Pago";
      const phone = p.payer?.phone?.number || p.metadata?.buyer_phone || "Sin teléfono";
      const email = p.payer?.email || p.metadata?.buyer_email || "";
      const { error } = await db.rpc("import_approved_payment", {
        p_order_id: p.external_reference || `mp-${p.id}`,
        p_name: buyer, p_phone: phone, p_email: email, p_numbers: numbers,
        p_total: Math.round(Number(p.transaction_amount)), p_payment_id: String(p.id),
        p_created_at: p.date_approved || p.date_created
      });
      if (error) details.push({ payment:p.id, error:error.message }); else recovered++;
    }
    res.json({ recovered, skipped, details });
  } catch(e) { res.status(500).json({ error:e.message }); }
});

app.listen(PORT, () => console.log(`Sorteo listo en ${BASE_URL} usando Supabase permanente`));
