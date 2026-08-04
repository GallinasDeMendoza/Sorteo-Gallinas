
const grid = document.querySelector("#grid");
const selected = new Set();
const fmt = n => String(n).padStart(3,"0");
const money = n => new Intl.NumberFormat("es-AR",{style:"currency",currency:"ARS",maximumFractionDigits:0}).format(n);
const price = q => {
  const groupsOfFour = Math.floor(q / 4);
  const remainder = q % 4;
  let total = groupsOfFour * 10000;
  if (remainder === 1) total += 4000;
  if (remainder === 2) total += 6000;
  if (remainder === 3) total += 10000; // conviene mostrar que 4 cuestan lo mismo
  return total;
};

async function showPaymentBanner() {
  const params = new URLSearchParams(location.search);
  const state = params.get("payment");
  const orderId = params.get("order");
  if (!state) return;

  const banner = document.querySelector("#paymentBanner");
  const messages = {
    success: "✅ ¡Pago recibido! Mercado Pago está confirmando la operación.",
    pending: "⏳ Tu pago quedó pendiente. Los números se confirmarán cuando Mercado Pago apruebe la operación.",
    failure: "❌ El pago no pudo completarse. Los números volverán a quedar disponibles cuando venza la reserva."
  };
  banner.hidden = false;
  banner.className = `payment-banner ${state}`;
  banner.innerHTML = `<div>${messages[state] || "Estado de pago actualizado."}</div>`;

  if (!orderId || (state !== "success" && state !== "pending")) return;
  try {
    const response = await fetch(`/api/order/${encodeURIComponent(orderId)}`);
    if (!response.ok) throw new Error("No se pudo cargar el comprobante.");
    const order = await response.json();
    const nums = order.numbers.map(fmt).join(", ");

    document.querySelector("#receiptDetails").innerHTML =
      `<b>Número(s):</b> ${nums}<br>` +
      `<b>Importe:</b> ${money(order.total)}<br>` +
      `<b>Sorteo:</b> 10/08/2026 · Quiniela Nocturna de Mendoza`;

    const message = encodeURIComponent(
      `COMPROBANTE - SORTEO GALLINAS DE MENDOZA\n\n` +
      `Número(s): ${nums}\n` +
      `Importe abonado: ${money(order.total)}\n` +
      `Fecha del sorteo: 10/08/2026\n` +
      `Modalidad: Quiniela Nocturna de Mendoza\n\n` +
      `Conservá este mensaje como comprobante de participación.`
    );
    document.querySelector("#receiptWhatsapp").href = `https://wa.me/?text=${message}`;
    document.querySelector("#receiptCard").hidden = false;
  } catch (error) {
    console.error(error);
  }
}

async function load() {
  const rows = await fetch("/api/numbers").then(r=>r.json());
  grid.innerHTML="";
  rows.forEach(row=>{
    const b=document.createElement("button");
    b.className=`num ${row.status}`;
    b.textContent=row.label;
    b.disabled=row.status!=="available";
    if(selected.has(row.number)) b.classList.add("selected");
    b.onclick=()=>{
      selected.has(row.number)?selected.delete(row.number):selected.add(row.number);
      update();
      load();
    };
    grid.appendChild(b);
  });

  const sold=rows.filter(x=>x.status==="sold").length;
  const reserved=rows.filter(x=>x.status==="reserved").length;
  const available=rows.filter(x=>x.status==="available").length;
  document.querySelector("#progress").textContent=`${sold} de 200 vendidos`;
  document.querySelector("#availableCount").textContent=available;
  document.querySelector("#soldCount").textContent=sold;
  document.querySelector("#soldPercent").textContent=`${Math.round((sold/200)*100)}%`;

  // Remove any locally selected number that is no longer available
  [...selected].forEach(n=>{
    const row=rows.find(x=>x.number===n);
    if(!row || row.status!=="available") selected.delete(n);
  });
  update();
}

async function loadRecentSales() {
  const box = document.querySelector("#recentSales");
  try {
    const rows = await fetch("/api/recent-sales").then(r=>r.json());
    if (!rows.length) {
      box.innerHTML = "<span>Todavía no hay ventas confirmadas.</span>";
      return;
    }
    box.innerHTML = rows.map(r => `<div class="recent-item">🎉 <b>${r.buyer}</b> compró el Nº <b>${r.number}</b></div>`).join("");
  } catch {
    box.innerHTML = "<span>No se pudieron cargar las últimas ventas.</span>";
  }
}

function update(){
  const nums=[...selected].sort((a,b)=>a-b);
  document.querySelector("#selection").textContent=nums.length?`${nums.length} número(s): ${nums.map(fmt).join(", ")}`:"Ningún número elegido";
  document.querySelector("#total").textContent=`Total: ${money(price(nums.length))}`;
  document.querySelector("#openForm").disabled=!nums.length;
}
document.querySelector("#openForm").onclick=()=>{
  const nums=[...selected].sort((a,b)=>a-b);
  document.querySelector("#summary").textContent=`Números ${nums.map(fmt).join(", ")} — ${money(price(nums.length))}`;
  document.querySelector("#modal").showModal();
};
document.querySelector("#close").onclick=()=>document.querySelector("#modal").close();

document.querySelector("#buyForm").onsubmit=async e=>{
  e.preventDefault();
  const pay=document.querySelector("#pay"), msg=document.querySelector("#message");
  pay.disabled=true; msg.textContent="Reservando tus números por 5 minutos...";
  try{
    const r=await fetch("/api/reserve",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({
      name:document.querySelector("#name").value.trim(),
      phone:document.querySelector("#phone").value.trim(),
      email:document.querySelector("#email").value.trim(),
      numbers:[...selected]
    })});
    const data=await r.json();
    if(!r.ok) throw new Error(data.error);
    if(data.checkoutUrl) location.href=data.checkoutUrl;
    else {
      msg.textContent=data.message+" Modo demostración activo.";
      msg.className="";
      selected.clear(); update(); load();
    }
  }catch(err){msg.textContent=err.message;msg.className="error";pay.disabled=false;load();}
};

showPaymentBanner();
update();
load();
loadRecentSales();
setInterval(()=>{load();loadRecentSales();},15000);

const promoMessages = [
  "🔥 ¡Solo 200 números!",
  "🎟️ 1 por $4.000 · 2 por $6.000 · 4 por $10.000",
  "🏟️ Ganate el traslado al Monumental",
  "🧥 También sorteamos dos buzos oficiales",
  "⏳ Tu selección queda reservada por 5 minutos",
  "💳 Pagá de forma segura con Mercado Pago"
];
let promoIndex = 0;
setInterval(() => {
  const ticker = document.querySelector("#promoTicker span");
  if (!ticker) return;
  promoIndex = (promoIndex + 1) % promoMessages.length;
  ticker.textContent = promoMessages[promoIndex];
}, 3200);
