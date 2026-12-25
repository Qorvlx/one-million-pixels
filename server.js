require("dotenv").config();
const express = require("express");
const session = require("express-session");
const PgSession = require("connect-pg-simple")(session);
const { Pool } = require("pg");
const bcrypt = require("bcryptjs");
const Stripe = require("stripe");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const path = require("path");

const app = express();
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.NODE_ENV === "production" ? { rejectUnauthorized: false } : undefined });
const stripe = process.env.STRIPE_SECRET_KEY ? new Stripe(process.env.STRIPE_SECRET_KEY) : null;
const PORT = Number(process.env.PORT || 3000);
const BASE_URL = process.env.BASE_URL || "http://localhost:" + PORT;

app.set("trust proxy", 1);
app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], scriptSrc: ["'self'"], imgSrc: ["'self'", "data:"], connectSrc: ["'self'"], frameAncestors: ["'none'"] } } }));
app.post("/api/stripe/webhook", express.raw({ type: "application/json" }), async (req, res) => {
  if (!stripe || !process.env.STRIPE_WEBHOOK_SECRET) return res.sendStatus(503);
  let event;
  try { event = stripe.webhooks.constructEvent(req.body, req.headers["stripe-signature"], process.env.STRIPE_WEBHOOK_SECRET); }
  catch (e) { return res.status(400).send("Invalid webhook signature"); }
  if (event.type === "checkout.session.completed") {
    const s = event.data.object;
    if (s.payment_status === "paid") {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const p = await client.query("SELECT * FROM payments WHERE stripe_session_id=$1 FOR UPDATE", [s.id]);
        if (p.rowCount && p.rows[0].status !== "paid") {
          const row = p.rows[0];
          await client.query("UPDATE users SET pixels_balance=pixels_balance+$1, erasers_balance=erasers_balance+$2 WHERE id=$3", [row.pixels_granted, row.erasers_granted, row.user_id]);
          await client.query("UPDATE payments SET status='paid' WHERE id=$1", [row.id]);
        }
        await client.query("COMMIT");
      } catch (e) { await client.query("ROLLBACK"); console.error(e); return res.sendStatus(500); }
      finally { client.release(); }
    }
  }
  res.json({ received: true });
});
app.use(express.json({ limit: "32kb" }));
app.use(session({
  store: new PgSession({ pool, tableName: "sessions", createTableIfMissing: false }),
  secret: process.env.SESSION_SECRET || "development-only-change-me",
  resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 7 * 24 * 60 * 60 * 1000 }
}));
app.use("/api", rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: true, legacyHeaders: false }));
const auth = (req,res,next) => req.session.userId ? next() : res.status(401).json({error:"Please sign in to continue."});
app.post("/api/register", rateLimit({windowMs:3600000,limit:8}), async (req,res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) return res.status(400).json({error:"Invalid email address."});
  if (password.length < 10 || password.length > 200 || !/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password)) return res.status(400).json({error:"Password must be at least 10 characters and include an uppercase letter, a lowercase letter, a number and a special character."});
  try {
    const hash = await bcrypt.hash(password, 12);
    const r = await pool.query("INSERT INTO users(email,password_hash) VALUES($1,$2) RETURNING id,email,pixels_balance,erasers_balance", [email,hash]);
    req.session.userId = r.rows[0].id; res.status(201).json({user:r.rows[0]});
  } catch(e) { if(e.code==="23505") return res.status(409).json({error:"This email address is already in use."}); console.error(e); res.sendStatus(500); }
});
app.post("/api/login", async (req,res) => {
  const email=String(req.body.email||"").trim().toLowerCase(), password=String(req.body.password||"");
  const r=await pool.query("SELECT * FROM users WHERE email=$1",[email]);
  if(!r.rowCount || !(await bcrypt.compare(password,r.rows[0].password_hash))) return res.status(401).json({error:"Incorrect email or password."});
  req.session.regenerate(err=>{ if(err)return res.sendStatus(500); req.session.userId=r.rows[0].id; res.json({user:{id:r.rows[0].id,email:r.rows[0].email,pixels_balance:r.rows[0].pixels_balance,erasers_balance:r.rows[0].erasers_balance}}); });
});
app.post("/api/logout", (req,res)=>req.session.destroy(()=>res.json({ok:true})));
app.get("/api/me", auth, async(req,res)=>{const r=await pool.query("SELECT id,email,pixels_balance,erasers_balance FROM users WHERE id=$1",[req.session.userId]); if(!r.rowCount)return res.sendStatus(401);res.json({user:r.rows[0]});});
const offers = [{amount:5,pixels:1000,erasers:10},{amount:10,pixels:3000,erasers:30},{amount:20,pixels:20000,erasers:200},{amount:25,pixels:25000,erasers:250},{amount:50,pixels:58000,erasers:580},{amount:100,pixels:125000,erasers:1250},{amount:250,pixels:350000,erasers:3500}];
app.get("/api/offers",(req,res)=>res.json({offers}));
app.post("/api/checkout",auth,async(req,res)=>{
  if(!stripe)return res.status(503).json({error:"Payments are not configured yet."});
  const amount=Number(req.body.amount), offer=offers.find(o=>o.amount===amount);
  if(!offer)return res.status(400).json({error:"This pack is unavailable."});
  try{
    const s=await stripe.checkout.sessions.create({mode:"payment",payment_method_types:["card"],line_items:[{price_data:{currency:"eur",unit_amount:amount*100,product_data:{name:amount===20?"Creator Pack — 20,000 pixels + 200 erasers":offer.pixels.toLocaleString("en-US")+" pixels + "+offer.erasers+" erasers",description:"ONE MILLION PIXELS credits"}},quantity:1}],success_url:BASE_URL+"/?payment=success",cancel_url:BASE_URL+"/?payment=cancelled",metadata:{userId:String(req.session.userId),pixels:String(offer.pixels),erasers:String(offer.erasers)}});
    await pool.query("INSERT INTO payments(user_id,stripe_session_id,amount_cents,pixels_granted,erasers_granted) VALUES($1,$2,$3,$4,$5)",[req.session.userId,s.id,amount*100,offer.pixels,offer.erasers]);
    res.json({url:s.url});
  }catch(e){console.error(e);res.status(500).json({error:"Could not create the checkout session."});}
});
app.get("/api/pixels",async(req,res)=>{
  const x=Math.max(0,Math.min(999999,Number(req.query.x)||0)),y=Math.max(0,Math.min(999999,Number(req.query.y)||0));
  const size=Math.max(1,Math.min(100,Number(req.query.size)||50));
  const r=await pool.query("SELECT x,y,color FROM pixels WHERE x >= $1 AND x < $2 AND y >= $3 AND y < $4 ORDER BY y,x",[x,x+size,y,y+size]);
  res.json({pixels:r.rows});
});
app.post("/api/pixels",auth,async(req,res)=>{
  const {x,y,color}=req.body;
  if(!Number.isSafeInteger(x)||!Number.isSafeInteger(y)||x<0||y<0||x>=1000000||y>=1000000||!/^#[0-9a-fA-F]{6}$/.test(color||""))return res.status(400).json({error:"Invalid pixel data."});
  const c=await pool.connect();
  try{
    await c.query("BEGIN");
    const debit=await c.query("UPDATE users SET pixels_balance=pixels_balance-1 WHERE id=$1 AND pixels_balance>0 RETURNING id",[req.session.userId]);
    if(!debit.rowCount){await c.query("ROLLBACK");return res.status(402).json({error:"You're out of pixels. Add credits to continue."});}
    const inserted=await c.query("INSERT INTO pixels(x,y,color,user_id) VALUES($1,$2,$3,$4) ON CONFLICT(x,y) DO NOTHING RETURNING x",[x,y,color,req.session.userId]);
    if(!inserted.rowCount){await c.query("UPDATE users SET pixels_balance=pixels_balance+1 WHERE id=$1",[req.session.userId]);await c.query("COMMIT");return res.status(409).json({error:"This position is already occupied."});}
    await c.query("COMMIT");res.json({ok:true});
  }catch(e){await c.query("ROLLBACK");console.error(e);res.sendStatus(500);}finally{c.release();}
});
app.delete("/api/pixels/:x/:y",auth,async(req,res)=>{
  const x=Number(req.params.x),y=Number(req.params.y);if(!Number.isSafeInteger(x)||!Number.isSafeInteger(y)||x<0||y<0||x>=1e6||y>=1e6)return res.sendStatus(400);
  const c=await pool.connect();try{await c.query("BEGIN");const d=await c.query("UPDATE users SET erasers_balance=erasers_balance-1 WHERE id=$1 AND erasers_balance>0 RETURNING id",[req.session.userId]);if(!d.rowCount){await c.query("ROLLBACK");return res.status(402).json({error:"You're out of erasers."});}const r=await c.query("DELETE FROM pixels WHERE x=$1 AND y=$2 AND user_id=$3 RETURNING x",[x,y,req.session.userId]);if(!r.rowCount){await c.query("UPDATE users SET erasers_balance=erasers_balance+1 WHERE id=$1",[req.session.userId]);await c.query("COMMIT");return res.status(404).json({error:"You can only erase pixels that you placed."});}await c.query("COMMIT");res.json({ok:true});}catch(e){await c.query("ROLLBACK");res.sendStatus(500);}finally{c.release();}
});
app.get("/api/status",(req,res)=>res.json({canvas:{width:1000000,height:1000000},paymentsConfigured:Boolean(stripe)}));
app.use(express.static(path.join(__dirname,"public")));
app.get("*",(req,res)=>res.sendFile(path.join(__dirname,"public","index.html")));
pool.query("SELECT 1").then(()=>app.listen(PORT,()=>console.log("ONE MILLION PIXELS listening on "+PORT))).catch(e=>{console.error("Database connection failed:",e.message);process.exit(1);});