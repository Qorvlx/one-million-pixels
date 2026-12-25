const canvas=document.querySelector("#canvasView"),ctx=canvas.getContext("2d"),msg=document.querySelector("#canvasMessage");
let origin={x:499900,y:499900},scale=1,drag=null,mode="paint",user=null,loadedPixels=[],loadSequence=0,renderTimer=null;
function world(px,py){return{x:origin.x+(px-canvas.width/2)/scale,y:origin.y+(py-canvas.height/2)/scale}}
function updateCanvasReadout(){const c=world(canvas.width/2,canvas.height/2),xy=document.querySelector(".canvas-coordinate strong"),z=document.querySelector(".canvas-scale");if(xy)xy.textContent=Math.round(c.x).toLocaleString("en-US")+" / "+Math.round(c.y).toLocaleString("en-US");if(z)z.textContent="ZOOM "+Math.round(scale*100)+"%"}
function drawGrid(){ctx.fillStyle="#101713";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.strokeStyle="#26342b";ctx.lineWidth=1;const step=Math.max(8,Math.min(40,20*scale)),ox=((canvas.width/2-origin.x*scale)%step+step)%step,oy=((canvas.height/2-origin.y*scale)%step+step)%step;for(let x=ox;x<canvas.width;x+=step){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,canvas.height);ctx.stroke()}for(let y=oy;y<canvas.height;y+=step){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(canvas.width,y);ctx.stroke()}for(const p of loadedPixels){const sx=(p.x-origin.x)*scale+canvas.width/2,sy=(p.y-origin.y)*scale+canvas.height/2;if(sx>=-scale&&sy>=-scale&&sx<=canvas.width&&sy<=canvas.height){ctx.fillStyle=p.color;ctx.fillRect(sx,sy,Math.max(1,scale),Math.max(1,scale))}}}
function scheduleLoadPixels(){loadSequence++;clearTimeout(renderTimer);renderTimer=setTimeout(loadPixels,110)}
async function loadPixels(){const sequence=++loadSequence,a=world(0,0),b=world(canvas.width,canvas.height),minX=Math.max(0,Math.floor(a.x)),minY=Math.max(0,Math.floor(a.y)),maxX=Math.min(999999,Math.ceil(b.x)),maxY=Math.min(999999,Math.ceil(b.y));if(maxX<minX||maxY<minY){loadedPixels=[];drawGrid();updateCanvasReadout();return}if((maxX-minX)*(maxY-minY)>20000){loadedPixels=[];drawGrid();msg.textContent="Zoom in further to load pixels in this area.";updateCanvasReadout();return}const jobs=[];for(let y=Math.floor(minY/100)*100;y<=maxY;y+=100)for(let x=Math.floor(minX/100)*100;x<=maxX;x+=100)jobs.push(fetch("/api/pixels?x="+x+"&y="+y+"&size=100").then(r=>{if(!r.ok)throw Error("Pixel load failed");return r.json()}));try{const data=await Promise.all(jobs);if(sequence!==loadSequence)return;loadedPixels=data.flatMap(v=>v.pixels||[]);drawGrid();updateCanvasReadout();if(msg.textContent==="Zoom in further to load pixels in this area.")msg.textContent=""}catch(e){if(sequence===loadSequence)msg.textContent="Could not load this part of the canvas."}}
function pointer(e){const r=canvas.getBoundingClientRect();return{x:(e.clientX-r.left)*canvas.width/r.width,y:(e.clientY-r.top)*canvas.height/r.height}}
canvas.addEventListener("contextmenu",e=>e.preventDefault());
canvas.addEventListener("pointerdown",e=>{if(!(e.button===2||e.button===1||e.pointerType==="touch"))return;e.preventDefault();drag={...pointer(e),origin:{...origin},moved:false,pointerId:e.pointerId,pointerType:e.pointerType};canvas.classList.add("is-panning");canvas.setPointerCapture(e.pointerId)});
canvas.addEventListener("pointermove",e=>{if(!drag||drag.pointerId!==e.pointerId)return;const p=pointer(e),dx=p.x-drag.x,dy=p.y-drag.y;if(Math.abs(dx)+Math.abs(dy)>3)drag.moved=true;if(drag.moved){origin.x=drag.origin.x-dx/scale;origin.y=drag.origin.y-dy/scale;drawGrid();updateCanvasReadout();scheduleLoadPixels()}});
canvas.addEventListener("pointerup",async e=>{const active=drag;if(active&&active.pointerId===e.pointerId){drag=null;canvas.classList.remove("is-panning");if(active.moved){scheduleLoadPixels();return}if(active.pointerType!=="touch")return}if(e.button!==0)return;const p=pointer(e),q=world(p.x,p.y),x=Math.floor(q.x),y=Math.floor(q.y);if(x<0||y<0||x>=1e6||y>=1e6)return;if(!user){openAuth();return}const url=mode==="erase"?"/api/pixels/"+x+"/"+y:"/api/pixels",opts=mode==="erase"?{method:"DELETE"}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({x,y,color:document.querySelector("#color").value})};try{const r=await fetch(url,opts),d=await r.json().catch(()=>({}));msg.textContent=d.error||(r.ok?"Your pixel has been placed.":"Something went wrong.");if(r.ok){await refreshMe();loadPixels()}}catch(err){msg.textContent="Connection problem. Please try again."}});
canvas.addEventListener("pointercancel",()=>{drag=null;canvas.classList.remove("is-panning");scheduleLoadPixels()});
canvas.addEventListener("wheel",e=>{e.preventDefault();const p=pointer(e),before=world(p.x,p.y);scale=Math.max(.25,Math.min(24,scale*(e.deltaY<0?1.15:1/1.15)));origin.x=before.x-(p.x-canvas.width/2)/scale;origin.y=before.y-(p.y-canvas.height/2)/scale;drawGrid();updateCanvasReadout();loadPixels()},{passive:false});
function setMode(m){mode=m;document.querySelector("#paintMode").classList.toggle("active",m==="paint");document.querySelector("#eraseMode").classList.toggle("active",m==="erase")}
document.querySelector("#paintMode").onclick=()=>setMode("paint");document.querySelector("#eraseMode").onclick=()=>setMode("erase");document.querySelector("#centerBtn").onclick=()=>{origin={x:500000,y:500000};scale=1;drawGrid();updateCanvasReadout();loadPixels()};
const dialog=document.querySelector("#authDialog"),authForm=document.querySelector("#authForm"),passwordInput=document.querySelector("#authPassword"),rules=document.querySelector("#passwordRules"),authError=document.querySelector("#authError"),submitAuth=authForm.querySelector('button[type="submit"]'),switchAuth=document.querySelector("#switchAuth");let register=false;
function openAuth(){if(!dialog.open)dialog.showModal()}
document.querySelector("#accountBtn").onclick=()=>user?logout():openAuth();document.querySelector("#loginInline").onclick=()=>user?logout():openAuth();document.querySelector("#closeDialog").onclick=()=>dialog.close();
const checks={length:v=>v.length>=10,upper:v=>/[A-Z]/.test(v),lower:v=>/[a-z]/.test(v),number:v=>/[0-9]/.test(v),special:v=>/[^A-Za-z0-9]/.test(v)};
function renderRules(){const labels={length:"At least 10 characters",upper:"One uppercase letter",lower:"One lowercase letter",number:"One number",special:"One special character"};for(const [k,test] of Object.entries(checks)){const node=rules.querySelector('[data-rule="'+k+'"]'),ok=test(passwordInput.value);node.classList.toggle("passed",ok);node.textContent=(ok?"✓ ":"○ ")+labels[k]}}
function toggleVisibility(input,button){const show=input.type==="password";input.type=show?"text":"password";button.textContent=show?"Hide":"Show";button.setAttribute("aria-label",show?"Hide password":"Show password")}
function setRegister(value){register=value;document.querySelector("#authTitle").textContent=register?"Create your account.":"Welcome back.";switchAuth.textContent=register?"I already have an account":"Create an account";submitAuth.innerHTML=register?'Create account <b>↗</b>':'Sign in <b>↗</b>';rules.hidden=!register;let confirm=document.querySelector("#confirmPasswordWrap");if(register&&!confirm){confirm=document.createElement("label");confirm.className="form-label";confirm.id="confirmPasswordWrap";confirm.innerHTML='Confirm password<span class="password-field"><input id="confirmPassword" type="password" autocomplete="new-password" placeholder="Enter your password again"><button type="button" class="password-toggle" id="toggleConfirm">Show</button></span>';authForm.insertBefore(confirm,submitAuth);document.querySelector("#toggleConfirm").onclick=()=>toggleVisibility(document.querySelector("#confirmPassword"),document.querySelector("#toggleConfirm"))}else if(!register&&confirm)confirm.remove();passwordInput.autocomplete=register?"new-password":"current-password";authError.textContent="";renderRules()}
document.querySelector("#togglePassword").onclick=()=>toggleVisibility(passwordInput,document.querySelector("#togglePassword"));passwordInput.addEventListener("input",renderRules);switchAuth.onclick=()=>setRegister(!register);
authForm.onsubmit=async e=>{e.preventDefault();authError.textContent="";const form=new FormData(authForm),email=String(form.get("email")||"").trim(),password=passwordInput.value;if(!email||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){authError.textContent="Enter a valid email address.";return}if(register&&!Object.values(checks).every(test=>test(password))){authError.textContent="Your password does not meet all the requirements.";rules.hidden=false;return}const confirm=document.querySelector("#confirmPassword");if(register&&confirm&&confirm.value!==password){authError.textContent="Your passwords do not match.";return}submitAuth.disabled=true;try{const r=await fetch(register?"/api/register":"/api/login",{method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",body:JSON.stringify({email,password})}),data=await r.json().catch(()=>({}));if(!r.ok){authError.textContent=data.error||"Something went wrong. Please try again.";return}user=data.user;dialog.close();authForm.reset();setRegister(false);const verified=await refreshMe();if(!verified)msg.textContent="Login succeeded, but the server could not verify the new session. Please retry after the latest deployment."}catch(err){authError.textContent="Could not connect. Please try again."}finally{submitAuth.disabled=false;submitAuth.innerHTML=register?'Create account <b>↗</b>':'Sign in <b>↗</b>'}};
function updateAccountState(state,email=""){
  const status=document.querySelector("#accountStatus");
  const statusLabel=document.querySelector("#accountStatusLabel");
  const statusEmail=document.querySelector("#accountStatusEmail");
  const creator=document.querySelector("#creatorSession");
  const creatorLabel=document.querySelector("#creatorSessionLabel");
  const accountButton=document.querySelector("#accountBtn");
  const inlineButton=document.querySelector("#loginInline");
  const labels={checking:"Checking session","signed-in":"Signed in","signed-out":"Signed out",unavailable:"Status unavailable"};
  if(status){status.dataset.state=state;statusLabel.textContent=labels[state]||"Status unknown";statusEmail.textContent=email;statusEmail.hidden=!email;statusEmail.title=email}
  if(creator){creator.dataset.state=state;creatorLabel.textContent=state==="signed-in"?"Account active":state==="signed-out"?"Guest mode":labels[state]||"Status unknown"}
  if(state==="signed-in"){
    accountButton.innerHTML='Sign out <span>↗</span>';
    inlineButton.innerHTML='Sign out <b>↗</b>';
  }else{
    accountButton.innerHTML='Sign in <span>↗</span>';
    inlineButton.innerHTML='Sign in to your account <b>↗</b>';
  }
}
async function refreshMe(){
  updateAccountState("checking");
  try{
    const r=await fetch("/api/me",{credentials:"same-origin",cache:"no-store"});
    if(!r.ok){
      user=null;
      document.querySelector("#balance").textContent="Sign in to see your available credits.";
      updateAccountState("signed-out");
      return false;
    }
    const d=await r.json();user=d.user;
    document.querySelector("#balance").textContent=Number(user.pixels_balance).toLocaleString("en-US")+" pixels · "+Number(user.erasers_balance).toLocaleString("en-US")+" erasers";
    updateAccountState("signed-in",user.email||"");
    return true;
  }catch(e){
    user=null;document.querySelector("#balance").textContent="Account status is temporarily unavailable.";
    updateAccountState("unavailable");
    return false;
  }
}
async function logout(){try{await fetch("/api/logout",{method:"POST",credentials:"same-origin"});user=null;await refreshMe();msg.textContent="You have been signed out."}catch(e){msg.textContent="Could not sign out. Please try again."}}
document.querySelectorAll("[data-amount]").forEach(button=>button.onclick=async()=>{if(!user){openAuth();return}try{const r=await fetch("/api/checkout",{method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",body:JSON.stringify({amount:Number(button.dataset.amount)})}),d=await r.json().catch(()=>({}));if(r.ok&&d.url)location.href=d.url;else msg.textContent=d.error||"Checkout is not available yet."}catch(e){msg.textContent="Could not start checkout. Please try again."}});
const params=new URLSearchParams(location.search);if(params.get("payment")==="success")msg.textContent="Payment confirmation is pending. Credits are added only after verified payment.";if(params.get("payment")==="cancelled")msg.textContent="Payment was cancelled.";
refreshMe();drawGrid();updateCanvasReadout();loadPixels();