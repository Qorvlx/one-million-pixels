const COOKIE = "__Host-omp_session";
const SESSION_SECONDS = 60 * 60 * 24 * 7;
// Cloudflare Workers production currently rejects PBKDF2 iteration counts above 100,000.
const PASSWORD_ITERATIONS = 100000;
const OFFERS = [{amount:5,pixels:1000,erasers:10},{amount:10,pixels:3000,erasers:30},{amount:20,pixels:20000,erasers:200},{amount:25,pixels:25000,erasers:250},{amount:50,pixels:58000,erasers:580},{amount:100,pixels:125000,erasers:1250},{amount:250,pixels:350000,erasers:3500}];

function json(data,status=200,headers={}) { return new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store",...headers}}); }
function cookieValue(request){
  const header=request.headers.get("Cookie")||"";
  for(const part of header.split(";")){
    const separator=part.indexOf("=");
    if(separator<0)continue;
    if(part.slice(0,separator).trim()===COOKIE)return part.slice(separator+1).trim()||null;
  }
  return null;
}
function cookieHeader(value,maxAge=SESSION_SECONDS){return `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`}
function randomToken(){const b=new Uint8Array(32);crypto.getRandomValues(b);return [...b].map(x=>x.toString(16).padStart(2,"0")).join("")}
async function digest(value){const b=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("")}
async function passwordHash(password,salt){const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(password),"PBKDF2",false,["deriveBits"]);const bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt:new TextEncoder().encode(salt),iterations:PASSWORD_ITERATIONS,hash:"SHA-256"},key,256);return [...new Uint8Array(bits)].map(x=>x.toString(16).padStart(2,"0")).join("")}
// Compatibility for accounts created with the earlier optional pepper-based format.
async function legacyPasswordHash(password,salt,pepper){const hmacKey=await crypto.subtle.importKey("raw",new TextEncoder().encode(pepper),{name:"HMAC",hash:"SHA-256"},false,["sign"]);const prehash=await crypto.subtle.sign("HMAC",hmacKey,new TextEncoder().encode(password));const key=await crypto.subtle.importKey("raw",prehash,"PBKDF2",false,["deriveBits"]);const bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt:new TextEncoder().encode(salt),iterations:PASSWORD_ITERATIONS,hash:"SHA-256"},key,256);return [...new Uint8Array(bits)].map(x=>x.toString(16).padStart(2,"0")).join("")}
async function body(request){try{return await request.json()}catch{return null}}
async function sessionUser(request,env){const token=cookieValue(request);if(!token)return null;const hash=await digest(token);const db=typeof env.DB.withSession==="function"?env.DB.withSession("first-primary"):env.DB;const row=await db.prepare("SELECT u.id,u.email,u.pixels_balance,u.erasers_balance FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?").bind(hash,Date.now()).first();if(!row)console.warn("Session cookie received, but no matching active session row was found in D1.");return row||null}
async function newSession(userId,env){
  const token=randomToken(),hash=await digest(token),expires=Date.now()+SESSION_SECONDS*1000;
  const db=typeof env.DB.withSession==="function"?env.DB.withSession("first-primary"):env.DB;
  const inserted=await db.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)").bind(hash,userId,expires).run();
  if(!inserted.success||!inserted.meta?.changes)throw new Error("D1 did not confirm the session insert.");
  const check=await db.prepare("SELECT user_id FROM sessions WHERE token_hash=? AND expires_at>?").bind(hash,Date.now()).first();
  if(!check)throw new Error("New session was not visible on the D1 primary.");
  return token;
}
async function sessionUser(request,env){
  const token=cookieValue(request);
  if(!token){console.warn("[auth] No session cookie received by /api/me.");return null}
  const hash=await digest(token);
  const db=typeof env.DB.withSession==="function"?env.DB.withSession("first-primary"):env.DB;
  const session=await db.prepare("SELECT user_id,expires_at FROM sessions WHERE token_hash=?").bind(hash).first();
  if(!session){console.warn("[auth] Cookie received, but its session hash was not found in D1.");return null}
  if(Number(session.expires_at)<=Date.now()){console.warn("[auth] Matching D1 session exists but has expired.");return null}
  const user=await db.prepare("SELECT id,email,pixels_balance,erasers_balance FROM users WHERE id=?").bind(session.user_id).first();
  if(!user)console.warn("[auth] Session exists but its user row is missing.");
  return user||null;
}
async function api(request,env){
 const url=new URL(request.url),path=url.pathname,method=request.method;
 if(!env.DB)return json({error:"Database D1 is not bound to this Worker."},503);
 if(path==="/api/status"&&method==="GET")return json({canvas:{width:1000000,height:1000000},paymentsConfigured:false,platform:"cloudflare-workers-d1"});
 if(path==="/api/offers"&&method==="GET")return json({offers:OFFERS});
 if(path==="/api/register"&&method==="POST"){
  const data=await body(request);if(!data)return json({error:"Invalid request."},400);
  const email=String(data.email||"").trim().toLowerCase(),password=String(data.password||"");
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return json({error:"Invalid email address."},400);
  if(password.length<10||password.length>200||!/[A-Z]/.test(password)||!/[a-z]/.test(password)||!/[0-9]/.test(password)||!/[^A-Za-z0-9]/.test(password))return json({error:"Password must be at least 10 characters and include an uppercase letter, a lowercase letter, a number and a special character."},400);
  const salt=randomToken();let hash;try{hash=await passwordHash(password,salt)}catch(e){console.error("Password hashing failed during registration:",e);return json({error:"The password security service is temporarily unavailable."},503)}
  try{const result=await env.DB.prepare("INSERT INTO users(email,password_hash,password_salt) VALUES(?,?,?)").bind(email,hash,salt).run();const id=result.meta.last_row_id;const token=await newSession(id,env);const user=await env.DB.prepare("SELECT id,email,pixels_balance,erasers_balance FROM users WHERE id=?").bind(id).first();return json({user},201,{"Set-Cookie":cookieHeader(token)})}catch(e){if(String(e).includes("UNIQUE"))return json({error:"This email address is already in use."},409);console.error(e);return json({error:"Could not create the account. Please check the D1 database setup."},500)}
 }
 if(path==="/api/login"&&method==="POST"){
  const data=await body(request);if(!data)return json({error:"Invalid request."},400);const email=String(data.email||"").trim().toLowerCase(),password=String(data.password||"");
  const row=await env.DB.prepare("SELECT id,email,password_hash,password_salt,pixels_balance,erasers_balance FROM users WHERE email=?").bind(email).first();if(!row)return json({error:"Incorrect email or password."},401);
  let candidate;try{candidate=await passwordHash(password,row.password_salt);if(candidate!==row.password_hash&&typeof env.PASSWORD_PEPPER==="string"&&env.PASSWORD_PEPPER.length>=32)candidate=await legacyPasswordHash(password,row.password_salt,env.PASSWORD_PEPPER)}catch(e){console.error("Password hashing failed during login:",e);return json({error:"The password security service is temporarily unavailable."},503)}if(candidate!==row.password_hash)return json({error:"Incorrect email or password."},401);
  const token=await newSession(row.id,env);return json({user:{id:row.id,email:row.email,pixels_balance:row.pixels_balance,erasers_balance:row.erasers_balance}},200,{"Set-Cookie":cookieHeader(token)});
 }
 if(path==="/api/logout"&&method==="POST"){const token=cookieValue(request);if(token)await env.DB.prepare("DELETE FROM sessions WHERE token_hash=?").bind(await digest(token)).run();return json({ok:true},200,{"Set-Cookie":cookieHeader("",0)})}
 const user=await sessionUser(request,env);
 if(path==="/api/me"&&method==="GET")return user?json({user}):json({error:"Your session could not be verified. Please sign in again."},401,{"Set-Cookie":cookieHeader("",0)});
 if(path==="/api/checkout"&&method==="POST")return user?json({error:"Stripe payments are not configured yet."},503):json({error:"Please sign in to continue."},401);
 if(path==="/api/pixels"&&method==="GET"){const x=Math.max(0,Math.min(999999,Number(url.searchParams.get("x"))||0)),y=Math.max(0,Math.min(999999,Number(url.searchParams.get("y"))||0)),size=Math.max(1,Math.min(100,Number(url.searchParams.get("size"))||50));const result=await env.DB.prepare("SELECT x,y,color FROM pixels WHERE x>=? AND x<? AND y>=? AND y<? ORDER BY y,x").bind(x,x+size,y,y+size).all();return json({pixels:result.results})}
 if(path==="/api/pixels"&&method==="POST"){
  if(!user)return json({error:"Please sign in to continue."},401);const d=await body(request);const x=d?.x,y=d?.y,color=d?.color;if(!Number.isSafeInteger(x)||!Number.isSafeInteger(y)||x<0||y<0||x>=1000000||y>=1000000||!/^#[0-9a-fA-F]{6}$/.test(color||""))return json({error:"Invalid pixel data."},400);
  const check=await env.DB.prepare("SELECT pixels_balance FROM users WHERE id=?").bind(user.id).first();if(!check||check.pixels_balance<1)return json({error:"You're out of pixels. Add credits to continue."},402);
  try{const ins=await env.DB.prepare("INSERT INTO pixels(x,y,color,user_id) VALUES(?,?,?,?)").bind(x,y,color,user.id).run();if(!ins.success)return json({error:"This position is already occupied."},409);const debit=await env.DB.prepare("UPDATE users SET pixels_balance=pixels_balance-1 WHERE id=? AND pixels_balance>0").bind(user.id).run();if(!debit.meta.changes){await env.DB.prepare("DELETE FROM pixels WHERE x=? AND y=? AND user_id=?").bind(x,y,user.id).run();return json({error:"You're out of pixels."},402)}return json({ok:true})}catch(e){if(String(e).includes("UNIQUE"))return json({error:"This position is already occupied."},409);console.error(e);return json({error:"Could not place this pixel."},500)}
 }
 const erase=path.match(/^\/api\/pixels\/(\d+)\/(\d+)$/);if(erase&&method==="DELETE"){if(!user)return json({error:"Please sign in to continue."},401);const x=Number(erase[1]),y=Number(erase[2]);if(x>=1e6||y>=1e6)return json({error:"Invalid coordinates."},400);const owned=await env.DB.prepare("SELECT 1 AS ok FROM pixels WHERE x=? AND y=? AND user_id=?").bind(x,y,user.id).first();if(!owned)return json({error:"You can only erase pixels that you placed."},404);const balance=await env.DB.prepare("UPDATE users SET erasers_balance=erasers_balance-1 WHERE id=? AND erasers_balance>0").bind(user.id).run();if(!balance.meta.changes)return json({error:"You're out of erasers."},402);await env.DB.prepare("DELETE FROM pixels WHERE x=? AND y=? AND user_id=?").bind(x,y,user.id).run();return json({ok:true})}
 return json({error:"API route not found."},404);
}
export default {async fetch(request,env){const url=new URL(request.url);if(url.pathname.startsWith("/api/")){try{return await api(request,env)}catch(e){console.error(e);return json({error:"A temporary server error occurred."},500)}}return env.ASSETS.fetch(request)}};
