require("dotenv").config();
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const Database = require("better-sqlite3");
const crypto = require("crypto");

const app = express();
app.use(helmet());
app.use(express.json({ limit: "20kb" }));
app.use(cors({ origin: process.env.ALLOWED_ORIGIN || true }));

// Server-side catalog: the source of truth for prices
const PRICES = {
  "glazed-3": { name: "Glazed Donuts - Box of 6", price: 30000 },
};

const db = new Database("orders.db");
db.exec(`
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  address TEXT NOT NULL,
  items TEXT NOT NULL,
  total INTEGER NOT NULL,
  transaction_id TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending_verification'
);`);

const STATUSES = ["pending_verification", "paid", "rejected", "delivered", "cancelled"];

const orderLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20 });

app.post("/api/orders", orderLimiter, (req, res) => {
  const { items, fullName, email, phone, address, transactionId } = req.body || {};

  const str = (v, max) => typeof v === "string" && v.trim() && v.length <= max;
  if (!str(fullName, 100) || !str(email, 150) || !str(phone, 20) || !str(address, 300))
    return res.status(400).json({ error: "Missing or invalid customer details." });
  if (!/^\S+@\S+\.\S+$/.test(email))
    return res.status(400).json({ error: "Invalid email." });
  if (phone.replace(/\D/g, "").length < 10)
    return res.status(400).json({ error: "Phone must have at least 10 digits." });
  if (!/^\d{12,}$/.test(String(transactionId || "").trim()))
    return res.status(400).json({ error: "Invalid transaction ID." });
  if (!Array.isArray(items) || items.length === 0)
    return res.status(400).json({ error: "No items in order." });

  let total = 0;
  const lines = [];
  for (const it of items) {
    const p = PRICES[it.id];
    const qty = Number(it.qty);
    if (!p || !Number.isInteger(qty) || qty < 1 || qty > 100)
      return res.status(400).json({ error: "Invalid item or quantity." });
    const line = p.price * qty;
    total += line;
    lines.push({ id: it.id, name: p.name, qty, price: p.price, line });
  }

  const id = "CR" + crypto.randomBytes(4).toString("hex").toUpperCase();
  try {
    db.prepare(`INSERT INTO orders
      (id, created_at, full_name, email, phone, address, items, total, transaction_id)
      VALUES (?,?,?,?,?,?,?,?,?)`).run(
      id, new Date().toISOString(), fullName.trim(), email.trim(),
      phone.trim(), address.trim(), JSON.stringify(lines), total,
      String(transactionId).trim()
    );
  } catch (e) {
    if (String(e.message).includes("UNIQUE"))
      return res.status(409).json({ error: "This transaction ID was already used." });
    console.error(e);
    return res.status(500).json({ error: "Could not save order." });
  }
  res.status(201).json({ id, total, items: lines, status: "pending_verification" });
});

// Admin routes
function admin(req, res, next) {
  const token = req.get("x-admin-token") || "";
  const a = Buffer.from(token), b = Buffer.from(process.env.ADMIN_TOKEN || "");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b))
    return res.status(401).json({ error: "Unauthorized" });
  next();
}

app.get("/api/orders", admin, (req, res) => {
  const { status } = req.query;
  const rows = status
    ? db.prepare("SELECT * FROM orders WHERE status=? ORDER BY created_at DESC").all(status)
    : db.prepare("SELECT * FROM orders ORDER BY created_at DESC").all();
  res.json(rows.map((r) => ({ ...r, items: JSON.parse(r.items) })));
});

app.patch("/api/orders/:id/status", admin, (req, res) => {
  const { status } = req.body || {};
  if (!STATUSES.includes(status)) return res.status(400).json({ error: "Bad status." });
  const r = db.prepare("UPDATE orders SET status=? WHERE id=?").run(status, req.params.id);
  if (!r.changes) return res.status(404).json({ error: "Order not found." });
  res.json({ id: req.params.id, status });
});
app.use("/admin", express.static("public"));
app.listen(process.env.PORT || 3000, () => console.log("API running"));