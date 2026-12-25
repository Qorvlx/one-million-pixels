const canvas=document.querySelector("#canvasView"),ctx=canvas.getContext("2d"),msg=document.querySelector("#canvasMessage");
let origin={x:499900,y:499900},scale=1,drag=null,mode="paint",user=null;
const tile=20;
function world(px,py){return{x:origin.x+(px-canvas.width/2)/scale,y:origin.y+(py-canvas.height/2)/scale}}
function drawGrid(){ctx.fillStyle="#090b12";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.strokeStyle="#202438";ctx.lineWidth=1;const step=Math.max(8,Math.min(40,20*scale));for(let x=(canvas.width/2-origin.x*scale%step+step)%step;x<canvas.width;x+=step){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,canvas.height);ctx.stroke()}for(let y=(canvas.height/2-origin.y*scale%step+step)%step;y<canvas.height;y+=step){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(canvas.width,y);ctx.stroke()}}
async function loadPixels(){
  drawGrid();
  const a=world(0,0),b=world(canvas.width,canvas.height);
  const minX=Math.max(0,Math.floor(a.x)),minY=Math.max(0,Math.floor(a.y));
  const maxX=Math.min(999999,Math.ceil(b.x)),maxY=Math.min(999999,Math.ceil(b.y));
  if((maxX-minX)*(maxY-minY)>20000){msg.textContent="Zoome davantage pour charger les pixels de cette zone.";return}
  const jobs=[];
  for(let ty=Math.floor(minY/100)*100;ty<=maxY;ty+=100){
    for(let tx=Math.floor(minX/100)*100;tx<=maxX;tx+=100){
      jobs.push(fetch(`/api/pixels?x=${tx}&y=${ty}&size=100`).then(r=>r.json()));
    }
  }
  try{
    const chunks=await Promise.all(jobs);
    for(const chunk of chunks)for(const p of chunk.pixels||[]){
      const sx=(p.x-origin.x)*scale+canvas.width/2,sy=(p.y-origin.y)*scale+canvas.height/2;
      ctx.fillStyle=p.color;ctx.fillRect(sx,sy,Math.max(1,scale),Math.max(1,scale));
    }
  }catch(e){msg.textContent="Impossible de charger la toile."}
}
function pointer(e){const r=canvas.getBoundingClientRect();return{x:(e.clientX-r.left)*canvas.width/r.width,y:(e.clientY-r.top)*canvas.height/r.height}}
canvas.addEventListener("pointerdown",e=>{canvas.setPointerCapture(e.pointerId);drag={...pointer(e),origin:{...origin},moved:false}});
canvas.addEventListener("pointermove",e=>{if(!drag)return;const p=pointer(e),dx=p.x-drag.x,dy=p.y-drag.y;if(Math.abs(dx)+Math.abs(dy)>3)drag.moved=true;if(drag.moved){origin.x=drag.origin.x-dx/scale;origin.y=drag.origin.y-dy/scale;loadPixels()}});
canvas.addEventListener("pointerup",async e=>{if(!drag)return;const p=pointer(e),moved=drag.moved;drag=null;if(moved)return;const q=world(p.x,p.y),x=Math.floor(q.x),y=Math.floor(q.y);if(x<0||y<0||x>=1e6||y>=1e6)return;if(!user){openAuth();return}const url=mode==="erase"?`/api/pixels/${x}/${y}`:"/api/pixels";const options=mode==="erase"?{method:"DELETE"}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({x,y,color:document.querySelector("#color").value})};const r=await fetch(url,options),d=await r.json().catch(()=>({}));msg.textContent=d.error|| (r.ok?"Pixel mis à jour !":"Une erreur est survenue.");if(r.ok){await refreshMe();loadPixels()}});
canvas.addEventListener("wheel",e=>{e.preventDefault();const p=pointer(e),before=world(p.x,p.y);scale=Math.max(.25,Math.min(24,scale*(e.deltaY<0?1.2:.83)));origin.x=before.x-(p.x-canvas.width/2)/scale;origin.y=before.y-(p.y-canvas.height/2)/scale;loadPixels()},{passive:false});
document.querySelector("#paintMode").onclick=()=>{mode="paint";document.querySelector("#paintMode").classList.add("active");document.querySelector("#eraseMode").classList.remove("active")};
document.querySelector("#eraseMode").onclick=()=>{mode="erase";document.querySelector("#eraseMode").classList.add("active");document.querySelector("#paintMode").classList.remove("active")};
document.querySelector("#centerBtn").onclick=()=>{origin={x:500000,y:500000};scale=1;loadPixels()};
const dialog=document.querySelector("#authDialog");function openAuth(){dialog.showModal()}document.querySelector("#accountBtn").onclick=openAuth;document.querySelector("#loginInline").onclick=openAuth;document.querySelector("#closeDialog").onclick=()=>dialog.close();
let register=false;document.querySelector("#switchAuth").onclick=()=>{register=!register;document.querySelector("#authTitle").textContent=register?"Créer un compte":"Connexion";document.querySelector("#switchAuth").textContent=register?"J'ai déjà un compte":"Créer un compte";document.querySelector("#authForm button[type=submit]").textContent=register?"Créer mon compte":"Se connecter"};
document.querySelector("#authForm").onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);const r=await fetch(register?"/api/register":"/api/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:f.get("email"),password:f.get("password")})});const d=await r.json();if(!r.ok){document.querySelector("#authError").textContent=d.error||"Erreur";return}user=d.user;dialog.close();await refreshMe()};
async function refreshMe(){const r=await fetch("/api/me");if(!r.ok){user=null;document.querySelector("#balance").textContent="Connecte-toi pour voir tes crédits.";document.querySelector("#accountBtn").textContent="Connexion";return}const d=await r.json();user=d.user;document.querySelector("#balance").textContent=`${Number(user.pixels_balance).toLocaleString("fr-FR")} pixels · ${Number(user.erasers_balance).toLocaleString("fr-FR")} gommes`;document.querySelector("#accountBtn").textContent="Déconnexion";document.querySelector("#accountBtn").onclick=async()=>{await fetch("/api/logout",{method:"POST"});user=null;refreshMe()}}
document.querySelectorAll("[data-amount]").forEach(b=>b.onclick=async()=>{if(!user){openAuth();return}const r=await fetch("/api/checkout",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({amount:Number(b.dataset.amount)})});const d=await r.json();if(r.ok&&d.url)location.href=d.url;else msg.textContent=d.error||"Paiements indisponibles."});
const params=new URLSearchParams(location.search);if(params.get("payment")==="success")msg.textContent="Paiement en cours de confirmation. Tes crédits arrivent après validation Stripe.";if(params.get("payment")==="cancelled")msg.textContent="Paiement annulé.";
refreshMe();loadPixels();