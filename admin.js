
const money=n=>new Intl.NumberFormat("es-AR",{style:"currency",currency:"ARS",maximumFractionDigits:0}).format(n);
const fmt=n=>String(n).padStart(3,"0");let adminData=null;let key=sessionStorage.getItem("gallinasAdminKey")||"";
async function loadDashboard(){const msg=document.querySelector("#loginMessage");try{const r=await fetch(`/api/admin?key=${encodeURIComponent(key)}`);const data=await r.json();if(!r.ok)throw new Error(data.error||"No se pudo ingresar.");adminData=data;sessionStorage.setItem("gallinasAdminKey",key);document.querySelector("#login").hidden=true;document.querySelector("#dashboard").hidden=false;render()}catch(e){msg.textContent=e.message;msg.style.color="#a40018"}}
function render(){document.querySelector("#revenue").textContent=money(adminData.stats.revenue);document.querySelector("#sold").textContent=adminData.stats.sold;document.querySelector("#reserved").textContent=adminData.stats.reserved;document.querySelector("#available").textContent=adminData.stats.available;document.querySelector("#exportCsv").href=`/api/admin/export.csv?key=${encodeURIComponent(key)}`;
const q=document.querySelector("#search").value.trim().toLowerCase();const orders=adminData.orders.filter(o=>{const nums=JSON.parse(o.numbers_json).map(fmt).join(" ");return !q||`${o.buyer_name} ${o.buyer_phone} ${o.buyer_email||""} ${nums}`.toLowerCase().includes(q)});
document.querySelector("#orders").innerHTML=orders.length?orders.map(o=>{const nums=JSON.parse(o.numbers_json).map(fmt).join(", ");return `<article class="order"><div><strong>${o.buyer_name}</strong><p>WhatsApp: ${o.buyer_phone||"-"}</p><p>Email: ${o.buyer_email||"-"}</p></div><div><b>Número(s): ${nums}</b><p>${money(o.total)} · ${new Date(o.created_at).toLocaleString("es-AR")}</p></div><span class="status ${o.status}">${o.status}</span></article>`}).join(""):"<p>No se encontraron compras.</p>";
document.querySelector("#numbers").innerHTML=adminData.numbers.map(n=>`<div class="number ${n.status}" title="${n.buyer_name||""}">${fmt(n.number)}</div>`).join("")}
document.querySelector("#enter").onclick=()=>{key=document.querySelector("#adminKey").value.trim();loadDashboard()};document.querySelector("#refresh").onclick=loadDashboard;document.querySelector("#search").oninput=()=>adminData&&render();if(key){document.querySelector("#adminKey").value=key;loadDashboard()}

const recoverButton=document.querySelector("#recoverMp");
if(recoverButton) recoverButton.onclick=async()=>{
  if(!confirm("Esto buscará pagos aprobados en Mercado Pago y reconstruirá los números vendidos. ¿Continuar?"))return;
  const m=document.querySelector("#recoverMessage"); recoverButton.disabled=true; m.textContent="Buscando ventas en Mercado Pago...";
  try{const r=await fetch(`/api/admin/recover-mercadopago?key=${encodeURIComponent(key)}`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({key})});const d=await r.json();if(!r.ok)throw new Error(d.error);m.textContent=`Listo: ${d.recovered} pagos recuperados. ${d.skipped} omitidos.`;await loadDashboard()}catch(e){m.textContent=e.message;m.style.color="#a40018"}finally{recoverButton.disabled=false}
};


const assignForm=document.querySelector("#assignPaidForm");
if(assignForm) assignForm.addEventListener("submit",async e=>{
  e.preventDefault();
  const message=document.querySelector("#assignPaidMessage");
  const numbers=document.querySelector("#paidNumbers").value
    .split(",").map(v=>Number(v.trim())).filter(Number.isInteger);
  message.textContent="Guardando...";
  try{
    const r=await fetch(`/api/admin/assign-already-paid?key=${encodeURIComponent(key)}`,{
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({
        key,
        name:document.querySelector("#paidName").value.trim(),
        phone:document.querySelector("#paidPhone").value.trim(),
        email:document.querySelector("#paidEmail").value.trim(),
        paymentId:document.querySelector("#paidPaymentId").value.trim(),
        total:Number(document.querySelector("#paidTotal").value),
        numbers
      })
    });
    const d=await r.json();
    if(!r.ok) throw new Error(d.error||"No se pudo guardar.");
    message.style.color="#14753b";
    message.textContent=`Listo. Números vendidos: ${d.numbers.join(", ")}`;
    assignForm.reset();
    document.querySelector("#paidTotal").value="10000";
    await loadDashboard();
  }catch(err){
    message.style.color="#a40018";
    message.textContent=err.message;
  }
});
