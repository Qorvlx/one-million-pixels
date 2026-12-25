const canvas=document.querySelector("#canvasView"),ctx=canvas.getContext("2d"),msg=document.querySelector("#canvasMessage");
let origin={x:499900,y:499900},scale=1,drag=null,mode="paint",user=null;
let loadedPixels=[],loadSequence=0,renderTimer=null;
function world(px,py){return{x:origin.x+(px-canvas.width/2)/scale,y:origin.y+(py-canvas.height/2)/scale}}
function updateCanvasReadout(){
  const center=world(canvas.width/2,canvas.height/2);
  const coords=document.querySelector(".canvas-coordinate b");
  const zoom=document.querySelector(".canvas-scale");
  if(coords)coords.textContent=Math.round(center.x).toLocaleString("fr-FR")+" / "+Math.round(center.y).toLocaleString("fr-FR");
  if(zoom)zoom.textContent="ZOOM "+Math.round(scale*100)+" %";
}
function drawGrid(){
  ctx.fillStyle="#090b12";ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.strokeStyle="#202438";ctx.lineWidth=1;
  const step=Math.max(8,Math.min(40,20*scale));
  const offsetX=((canvas.width/2-origin.x*scale)%step+step)%step;
  const offsetY=((canvas.height/2-origin.y*scale)%step+step)%step;
  for(let x=offsetX;x<canvas.width;x+=step){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,canvas.height);ctx.stroke()}
  for(let y=offsetY;y<canvas.height;y+=step){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(canvas.width,y);ctx.stroke()}
  for(const p of loadedPixels){
    const sx=(p.x-origin.x)*scale+canvas.width/2,sy=(p.y-origin.y)*scale+canvas.height/2;
    if(sx>=-scale&&sy>=-scale&&sx<=canvas.width&&sy<=canvas.height){ctx.fillStyle=p.color;ctx.fillRect(sx,sy,Math.max(1,scale),Math.max(1,scale))}
  }
}
function scheduleLoadPixels(){loadSequence++;clearTimeout(renderTimer);renderTimer=setTimeout(loadPixels,110)}
async function loadPixels(){
  const sequence=++loadSequence;
  const a=world(0,0),b=world(canvas.width,canvas.height);
  const minX=Math.max(0,Math.floor(a.x)),minY=Math.max(0,Math.floor(a.y));
  const maxX=Math.min(999999,Math.ceil(b.x)),maxY=Math.min(999999,Math.ceil(b.y));
  if(maxX<minX||maxY<minY){loadedPixels=[];drawGrid();updateCanvasReadout();return}
  if((maxX-minX)*(maxY-minY)>20000){loadedPixels=[];drawGrid();msg.textContent="Zoome davantage pour charger les pixels de cette zone.";updateCanvasReadout();return}
  const jobs=[];
  for(let ty=Math.floor(minY/100)*100;ty<=maxY;ty+=100){
    for(let tx=Math.floor(minX/100)*100;tx<=maxX;tx+=100){
      jobs.push(fetch("/api/pixels?x="+tx+"&y="+ty+"&size=100").then(r=>r.json()));
    }
  }
  try{
    const chunks=await Promise.all(jobs);
    if(sequence!==loadSequence)return;
    loadedPixels=chunks.flatMap(chunk=>chunk.pixels||[]);
    drawGrid();updateCanvasReadout();
    if(msg.textContent==="Zoome davantage pour charger les pixels de cette zone.")msg.textContent="";
  }catch(e){if(sequence===loadSequence)msg.textContent="Impossible de charger la toile."}
}
function pointer(e){const r=canvas.getBoundingClientRect();return{x:(e.clientX-r.left)*canvas.width/r.width,y:(e.clientY-r.top)*canvas.height/r.height}}
canvas.addEventListener("contextmenu",e=>e.preventDefault());
canvas.addEventListener("pointerdown",e=>{
  const panGesture=e.button===2||e.button===1||e.pointerType==="touch";
  if(!panGesture)return;
  e.preventDefault();
  drag={...pointer(e),origin:{...origin},moved:false,pointerId:e.pointerId,pointerType:e.pointerType};
  canvas.classList.add("is-panning");
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener("pointermove",e=>{
  if(!drag||drag.pointerId!==e.pointerId)return;
  const p=pointer(e),dx=p.x-drag.x,dy=p.y-drag.y;
  if(Math.abs(dx)+Math.abs(dy)>3)drag.moved=true;
  if(drag.moved){
    origin.x=drag.origin.x-dx/scale;origin.y=drag.origin.y-dy/scale;
    drawGrid();updateCanvasReadout();scheduleLoadPixels();
  }
});
canvas.addEventListener("pointerup",async e=>{
  const activeDrag=drag;
  if(activeDrag&&activeDrag.pointerId===e.pointerId){
    drag=null;canvas.classList.remove("is-panning");
    if(activeDrag.moved){scheduleLoadPixels();return}
    if(activeDrag.pointerType!=="touch")return;
  }
  if(e.button!==0)return;
  const p=pointer(e),q=world(p.x,p.y),x=Math.floor(q.x),y=Math.floor(q.y);
  if(x<0||y<0||x>=1e6||y>=1e6)return;
  if(!user){openAuth();return}
  const url=mode==="erase"?"/api/pixels/"+x+"/"+y:"/api/pixels";
  const options=mode==="erase"?{method:"DELETE"}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({x,y,color:document.querySelector("#color").value})};
  const r=await fetch(url,options),d=await r.json().catch(()=>({}));
  msg.textContent=d.error||(r.ok?"Pixel mis à jour !":"Une erreur est survenue.");
  if(r.ok){await refreshMe();loadPixels()}
});
canvas.addEventListener("pointercancel",()=>{drag=null;canvas.classList.remove("is-panning");scheduleLoadPixels()});
canvas.addEventListener("wheel",e=>{
  e.preventDefault();
  const p=pointer(e),before=world(p.x,p.y);
  scale=Math.max(.25,Math.min(24,scale*(e.deltaY<0?1.15:1/1.15)));
  origin.x=before.x-(p.x-canvas.width/2)/scale;
  origin.y=before.y-(p.y-canvas.height/2)/scale;
  drawGrid();updateCanvasReadout();loadPixels();
},{passive:false});
document.querySelector("#paintMode").onclick=()=>{mode="paint";document.querySelector("#paintMode").classList.add("active");document.querySelector("#eraseMode").classList.remove("active")};
document.querySelector("#eraseMode").onclick=()=>{mode="erase";document.querySelector("#eraseMode").classList.add("active");document.querySelector("#paintMode").classList.remove("active")};
document.querySelector("#centerBtn").onclick=()=>{origin={x:500000,y:500000};scale=1;loadPixels()};
const dialog=document.querySelector("#authDialog");function openAuth(){dialog.showModal()}document.querySelector("#accountBtn").onclick=openAuth;document.querySelector("#loginInline").onclick=openAuth;document.querySelector("#closeDialog").onclick=()=>dialog.close();
let register=false;
const authForm=document.querySelector("#authForm"),passwordInput=document.querySelector("#authPassword"),rules=document.querySelector("#passwordRules"),authError=document.querySelector("#authError"),submitAuth=authForm.querySelector('button[type="submit"]'),switchAuth=document.querySelector("#switchAuth");
const passwordChecks={length:v=>v.length>=10,upper:v=>/[A-Z]/.test(v),lower:v=>/[a-z]/.test(v),number:v=>/[0-9]/.test(v),special:v=>/[^A-Za-z0-9]/.test(v)};
function validPassword(v){return Object.values(passwordChecks).every(check=>check(v))}
function renderPasswordRules(){for(const [key,check] of Object.entries(passwordChecks)){const item=rules.querySelector('[data-rule="'+key+'"]'),ok=check(passwordInput.value);item.classList.toggle("passed",ok);item.textContent=(ok?"✓ ":"○ ")+({length:"Au moins 10 caractères",upper:"Une lettre majuscule",lower:"Une lettre minuscule",number:"Un chiffre",special:"Un caractère spécial"}[key])}}
function toggleVisibility(input,button){const show=input.type==="password";input.type=show?"text":"password";button.textContent=show?"Masquer":"Afficher";button.setAttribute("aria-label",show?"Masquer le mot de passe":"Afficher le mot de passe")}
function setRegister(value){register=value;document.querySelector("#authTitle").textContent=register?"Créer un compte":"Connexion";switchAuth.textContent=register?"J'ai déjà un compte":"Créer un compte";submitAuth.textContent=register?"Créer mon compte":"Se connecter";rules.hidden=!register;let confirm=document.querySelector("#confirmPasswordWrap");if(register&&!confirm){confirm=document.createElement("label");confirm.id="confirmPasswordWrap";confirm.innerHTML='Confirme ton mot de passe<div class="password-field"><input id="confirmPassword" type="password" autocomplete="new-password" placeholder="Répète ton mot de passe"><button type="button" class="password-toggle" id="toggleConfirm">Afficher</button></div>';authForm.insertBefore(confirm,submitAuth);document.querySelector("#toggleConfirm").onclick=()=>toggleVisibility(document.querySelector("#confirmPassword"),document.querySelector("#toggleConfirm"))}else if(!register&&confirm)confirm.remove();passwordInput.autocomplete=register?"new-password":"current-password";authError.textContent="";renderPasswordRules()}
document.querySelector("#togglePassword").onclick=()=>toggleVisibility(passwordInput,document.querySelector("#togglePassword"));
passwordInput.addEventListener("input",renderPasswordRules);switchAuth.onclick=()=>setRegister(!register);
authForm.onsubmit=async e=>{e.preventDefault();authError.textContent="";const f=new FormData(authForm),email=String(f.get("email")||"").trim(),password=passwordInput.value;if(!email||!/^\S+@\S+\.\S+$/.test(email)){authError.textContent="Entre une adresse e-mail valide.";return}if(register&&!validPassword(password)){authError.textContent="Ton mot de passe ne respecte pas encore toutes les règles.";rules.hidden=false;return}const confirm=document.querySelector("#confirmPassword");if(register&&confirm.value!==password){authError.textContent="Les deux mots de passe ne correspondent pas.";return}submitAuth.disabled=true;try{const r=await fetch(register?"/api/register":"/api/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,password})}),d=await r.json();if(!r.ok){authError.textContent=d.error||"Une erreur est survenue.";return}user=d.user;dialog.close();authForm.reset();setRegister(false);await refreshMe()}catch(error){authError.textContent="Connexion impossible. Réessaie."}finally{submitAuth.disabled=false;submitAuth.textContent=register?"Créer mon compte":"Se connecter"}};
async function refreshMe(){const r=await fetch("/api/me");if(!r.ok){user=null;document.querySelector("#balance").textContent="Connecte-toi pour voir tes crédits.";document.querySelector("#accountBtn").textContent="Connexion";return}const d=await r.json();user=d.user;document.querySelector("#balance").textContent=`${Number(user.pixels_balance).toLocaleString("fr-FR")} pixels · ${Number(user.erasers_balance).toLocaleString("fr-FR")} gommes`;document.querySelector("#accountBtn").textContent="Déconnexion";document.querySelector("#accountBtn").onclick=async()=>{await fetch("/api/logout",{method:"POST"});user=null;refreshMe()}}
document.querySelectorAll("[data-amount]").forEach(b=>b.onclick=async()=>{if(!user){openAuth();return}const r=await fetch("/api/checkout",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({amount:Number(b.dataset.amount)})});const d=await r.json();if(r.ok&&d.url)location.href=d.url;else msg.textContent=d.error||"Paiements indisponibles."});
const params=new URLSearchParams(location.search);if(params.get("payment")==="success")msg.textContent="Paiement en cours de confirmation. Tes crédits arrivent après validation Stripe.";if(params.get("payment")==="cancelled")msg.textContent="Paiement annulé.";
refreshMe();loadPixels();