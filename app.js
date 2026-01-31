let data=null;
let cart={}; // elementId -> qty
const fmt=(n)=> new Intl.NumberFormat(undefined,{style:"currency",currency:"CAD"}).format(n);
const getQty=(id)=>cart[id]||0;
const setQty=(id,qty)=>{ if(qty<=0) delete cart[id]; else cart[id]=qty; };

function limitCad(){
  return data.meta.spendLimitEur * data.meta.exchangeRateEurToCad * (1+data.meta.shippingRate);
}

function totals(){
  let subtotal=0;
  for(const it of data.items){
    subtotal += getQty(it.elementId) * it.priceCadBase;
  }
  const ship=subtotal*data.meta.shippingRate;
  return {subtotal, ship, total: subtotal+ship};
}

function recalc(){
  const {subtotal, ship, total}=totals();
  const lim=limitCad();
  const remaining=lim-total;

  document.getElementById("subtotal").textContent=fmt(subtotal);
  document.getElementById("shipping").textContent=fmt(ship);
  document.getElementById("total").textContent=fmt(total);
  document.getElementById("remaining").textContent=fmt(Math.max(0,remaining));

  document.getElementById("limitWarning").classList.toggle("hidden", remaining>=0.00001);

  for(const it of data.items){
    const qEl=document.getElementById(`q_${it.elementId}`);
    if(qEl) qEl.textContent=String(getQty(it.elementId));

    const projected = total + it.qtyStep*it.priceCadBase*(1+data.meta.shippingRate);
    const disableAdd = projected > lim + 1e-9;
    document.querySelectorAll(`[data-add='${it.elementId}']`).forEach(b=>b.disabled=disableAdd);
  }
}

function itemMatches(it, q){
  if(!q) return true;
  q=q.toLowerCase();
  return (
    String(it.elementId).includes(q) ||
    (it.name||"").toLowerCase().includes(q) ||
    (it.legoColor||"").toLowerCase().includes(q) ||
    (it.group||"").toLowerCase().includes(q) ||
    (it.subGroup||"").toLowerCase().includes(q) ||
    (it.system||"").toLowerCase().includes(q)
  );
}

function renderList(){
  const host=document.getElementById("items");
  const q=document.getElementById("search").value.trim();
  host.innerHTML="";
  for(const it of data.items){
    if(!itemMatches(it,q)) continue;
    const card=document.createElement("div");
    card.className="item";
    card.innerHTML=`
      <div class="thumb">
        <img src="${it.imageUrl}" alt="" onerror="this.remove(); this.parentElement.textContent='Image pending';"/>
      </div>
      <div class="meta">
        <h3>${it.name}</h3>
        <div class="kv">
          <span class="tag">Element ${it.elementId}</span>
          <span class="tag">${it.legoColor}</span>
          <span class="tag">${it.subGroup}</span>
        </div>
        <div class="kv">
          <span class="tag">€${Number(it.priceEur).toFixed(2)} each</span>
          <span class="tag">${fmt(it.priceCadBase)} base</span>
          <span class="tag">${fmt(it.priceCadWithShipping)} w/ shipping</span>
          <span class="tag">Step ${it.qtyStep}</span>
        </div>
        <div class="controls">
          <button data-add="${it.elementId}">+${it.qtyStep}</button>
          <button data-sub="${it.elementId}" class="ghost">-${it.qtyStep}</button>
          <span class="tag">Qty: <span class="qty" id="q_${it.elementId}">0</span></span>
          <a class="bl" href="${it.bricklinkLookupUrl}" target="_blank" rel="noopener">
            <button class="link" type="button">BrickLink</button>
          </a>
        </div>
      </div>
    `;
    host.appendChild(card);
  }
}

function wire(){
  const host=document.getElementById("items");
  host.addEventListener("click",(e)=>{
    const add=e.target.getAttribute("data-add");
    const sub=e.target.getAttribute("data-sub");
    if(!add && !sub) return;
    const id=add||sub;
    const it=data.items.find(x=>x.elementId===id);
    const step=it.qtyStep;
    const cur=getQty(id);
    setQty(id, add ? cur+step : Math.max(0,cur-step));
    recalc();
  });

  document.getElementById("search").addEventListener("input", ()=>{ renderList(); recalc(); });

  document.getElementById("exportCsv").onclick=()=>{
    const name=document.getElementById("name").value.trim();
    const email=document.getElementById("email").value.trim().toLowerCase();
    const ts=new Date().toISOString();
    const rows=[["timestamp","name","email","elementId","legoColor","qty","priceEur","fxRate","priceCadBase","lineSubtotalCad"]];
    for(const it of data.items){
      const q=getQty(it.elementId);
      if(!q) continue;
      rows.push([ts,name,email,it.elementId,it.legoColor,q,it.priceEur,data.meta.exchangeRateEurToCad,it.priceCadBase,q*it.priceCadBase]);
    }
    const csv=rows.map(r=>r.map(v=>`"${String(v).replaceAll('"','""')}"`).join(",")).join("\n");
    const blob=new Blob([csv],{type:"text/csv"});
    const a=document.createElement("a");
    a.href=URL.createObjectURL(blob);
    a.download="newfoundlug_bulk_order.csv";
    a.click();
  };

  document.getElementById("clearCart").onclick=()=>{ cart={}; recalc(); };

  document.getElementById("submitOrder").onclick=async ()=>{
    const msg=document.getElementById("submitMsg");
    msg.textContent="";

    const name=document.getElementById("name").value.trim();
    const email=document.getElementById("email").value.trim().toLowerCase();
    if(!name){ msg.textContent="Please enter your name."; return; }
    if(!email){ msg.textContent="Please enter your email."; return; }
    if(email !== String(data.meta.testAllowedEmail||"").toLowerCase()){
      msg.textContent=`TEST MODE: Only ${data.meta.testAllowedEmail} can submit right now.`;
      return;
    }
    if(!data.meta.submitEndpoint){
      msg.textContent="Missing submitEndpoint in catalog.json";
      return;
    }

    const items=[];
    for(const it of data.items){
      const q=getQty(it.elementId);
      if(!q) continue;
      items.push({
        elementId: it.elementId,
        color: it.legoColor,
        qty: q,
        priceEur: it.priceEur,
        priceCadBase: it.priceCadBase
      });
    }
    if(!items.length){ msg.textContent="Cart is empty."; return; }

    const {subtotal, ship, total}=totals();
    const payload={
      name, email,
      exchangeRateEurToCad: data.meta.exchangeRateEurToCad,
      shippingRate: data.meta.shippingRate,
      spendLimitEur: data.meta.spendLimitEur,
      paymentEmails: data.meta.paymentEmails,
      subtotalCadBase: subtotal,
      shippingCad: ship,
      totalCad: total,
      items
    };

    msg.textContent="Submitting...";
    try{
      const resp=await fetch(data.meta.submitEndpoint,{
        method:"POST",
        headers:{ "Content-Type":"application/json" },
        body: JSON.stringify(payload)
      });
      const out=await resp.json();
      msg.textContent = out.ok ? `Submitted! Rows added: ${out.rowsAdded}` : `Error: ${out.error}`;
    }catch(err){
      msg.textContent="Submit failed — check Apps Script deployment access is set to Anyone.";
    }
  };
}

(async function init(){
  const res=await fetch("catalog.json",{cache:"no-store"});
  data=await res.json();
  renderList();
  wire();
  recalc();
})();
