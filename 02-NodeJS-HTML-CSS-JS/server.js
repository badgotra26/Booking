const express = require("express");
const session = require("express-session");
const bcrypt = require("bcryptjs");
const Database = require("better-sqlite3");
const crypto = require("crypto");
const path = require("path");

const app = express();
const PORT = 3000;
const db = new Database(path.join(__dirname, "database", "yatra.db"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    mobile TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS bookings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    booking_ref TEXT NOT NULL UNIQUE,
    user_id INTEGER NOT NULL REFERENCES users(id),
    request_key TEXT NOT NULL UNIQUE,
    yatra_date TEXT NOT NULL,
    passengers INTEGER NOT NULL CHECK(passengers BETWEEN 1 AND 6),
    status TEXT NOT NULL DEFAULT 'CONFIRMED',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`);

app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(session({
  secret: process.env.SESSION_SECRET || "change-this-demo-secret-before-deployment",
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: false, maxAge: 2 * 60 * 60 * 1000 }
}));
app.use(express.static(path.join(__dirname, "public")));

function sendError(res, status, message) {
  return res.status(status).json({ success: false, message });
}
function loggedIn(req, res, next) {
  if (!req.session.userId) return sendError(res, 401, "Please log in first.");
  next();
}
function csrf(req, res, next) {
  const sent = req.get("x-csrf-token");
  if (!req.session.csrfToken || sent !== req.session.csrfToken) {
    return sendError(res, 403, "Request verification failed. Refresh and try again.");
  }
  next();
}

app.get("/api/session", (req, res) => {
  if (!req.session.csrfToken) req.session.csrfToken = crypto.randomBytes(24).toString("hex");
  res.json({
    success: true,
    csrfToken: req.session.csrfToken,
    user: req.session.userId ? { id: req.session.userId, name: req.session.userName } : null
  });
});

app.post("/api/register", csrf, (req, res) => {
  const name = String(req.body.name || "").trim();
  const mobile = String(req.body.mobile || "").trim();
  const password = String(req.body.password || "");
  if (name.length < 2 || name.length > 80) return sendError(res, 400, "Name must contain 2 to 80 characters.");
  if (!/^[6-9][0-9]{9}$/.test(mobile)) return sendError(res, 400, "Enter a valid 10-digit Indian mobile number.");
  if (password.length < 8) return sendError(res, 400, "Password must be at least 8 characters.");

  try {
    const passwordHash = bcrypt.hashSync(password, 10);
    db.prepare("INSERT INTO users(name, mobile, password_hash) VALUES (?, ?, ?)")
      .run(name, mobile, passwordHash);
    return res.status(201).json({ success: true, message: "Registration successful. Please log in." });
  } catch (error) {
    if (error.code === "SQLITE_CONSTRAINT_UNIQUE") return sendError(res, 409, "This mobile number is already registered.");
    console.error(error);
    return sendError(res, 500, "Database error. Registration was not completed.");
  }
});

app.post("/api/login", csrf, (req, res) => {
  const mobile = String(req.body.mobile || "").trim();
  const password = String(req.body.password || "");
  const user = db.prepare("SELECT * FROM users WHERE mobile = ?").get(mobile);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return sendError(res, 401, "Invalid mobile number or password.");
  }
  req.session.regenerate((error) => {
    if (error) return sendError(res, 500, "Could not start login session.");
    req.session.userId = user.id;
    req.session.userName = user.name;
    req.session.csrfToken = crypto.randomBytes(24).toString("hex");
    req.session.save((saveError) => {
      if (saveError) return sendError(res, 500, "Could not save login session.");
      return res.json({
        success: true,
        message: "Login successful.",
        csrfToken: req.session.csrfToken,
        user: { id: user.id, name: user.name }
      });
    });
  });
});

app.post("/api/logout", csrf, loggedIn, (req, res) => {
  req.session.destroy((error) => {
    if (error) return sendError(res, 500, "Could not log out.");
    res.clearCookie("connect.sid");
    return res.json({ success: true, message: "Logged out." });
  });
});

app.get("/api/bookings", loggedIn, (req, res) => {
  const rows = db.prepare(
    "SELECT booking_ref, yatra_date, passengers, status, created_at FROM bookings WHERE user_id = ? ORDER BY id DESC"
  ).all(req.session.userId);
  res.json({ success: true, bookings: rows });
});

app.post("/api/bookings", csrf, loggedIn, (req, res) => {
  const yatraDate = String(req.body.yatraDate || "");
  const passengers = Number(req.body.passengers);
  const requestKey = String(req.get("idempotency-key") || "");

  if (!/^\d{4}-\d{2}-\d{2}$/.test(yatraDate) || Number.isNaN(Date.parse(yatraDate))) {
    return sendError(res, 400, "Please select a valid yatra date.");
  }
  const today = new Date();
  const todayString = new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  if (yatraDate < todayString) return sendError(res, 400, "Yatra date cannot be in the past.");
  if (!Number.isInteger(passengers) || passengers < 1 || passengers > 6) {
    return sendError(res, 400, "Passenger count must be between 1 and 6.");
  }
  if (!/^[a-f0-9-]{20,80}$/i.test(requestKey)) return sendError(res, 400, "Missing or invalid request key. Please submit again.");

  try {
    const existing = db.prepare("SELECT booking_ref, yatra_date, passengers, status FROM bookings WHERE request_key = ? AND user_id = ?")
      .get(requestKey, req.session.userId);
    if (existing) return res.status(200).json({ success: true, message: "Booking already recorded.", booking: existing });

    const bookingRef = "YAT" + crypto.randomBytes(4).toString("hex").toUpperCase();
    const insert = db.prepare(
      "INSERT INTO bookings(booking_ref, user_id, request_key, yatra_date, passengers) VALUES (?, ?, ?, ?, ?)"
    );
    const result = insert.run(bookingRef, req.session.userId, requestKey, yatraDate, passengers);
    if (result.changes !== 1) return sendError(res, 500, "Booking was not saved. No confirmation was generated.");
    const booking = db.prepare(
      "SELECT booking_ref, yatra_date, passengers, status FROM bookings WHERE booking_ref = ?"
    ).get(bookingRef);
    return res.status(201).json({ success: true, message: "Booking confirmed.", booking });
  } catch (error) {
    if (error.code === "SQLITE_CONSTRAINT_UNIQUE") {
      const existing = db.prepare("SELECT booking_ref, yatra_date, passengers, status FROM bookings WHERE request_key = ? AND user_id = ?")
        .get(requestKey, req.session.userId);
      if (existing) return res.json({ success: true, message: "Booking already recorded.", booking: existing });
    }
    console.error(error);
    return sendError(res, 500, "Database error. Booking was not confirmed.");
  }
});

app.post("/api/bookings/:ref/cancel", csrf, loggedIn, (req, res) => {
  const result = db.prepare(
    "UPDATE bookings SET status = 'CANCELLED' WHERE booking_ref = ? AND user_id = ? AND status = 'CONFIRMED'"
  ).run(req.params.ref, req.session.userId);
  if (result.changes !== 1) return sendError(res, 404, "Booking not found or already cancelled.");
  res.json({ success: true, message: "Booking cancelled successfully." });
});

app.get("/api/health", (_req, res) => res.json({ success: true, server: "running", database: "connected" }));

app.listen(PORT, "127.0.0.1", () => {
  console.log("Vaishno Devi booking demo running at http://127.0.0.1:" + PORT);
  console.log("SQLite database: " + path.join(__dirname, "database", "yatra.db"));
});
