import os
import re
import secrets
import sqlite3
from datetime import date
from functools import wraps
from pathlib import Path

from flask import Flask, flash, g, redirect, render_template, request, session, url_for
from werkzeug.security import check_password_hash, generate_password_hash

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / "yatra.db"
app = Flask(__name__)
app.secret_key = os.environ.get("SECRET_KEY", "change-this-demo-secret-before-deployment")
app.config.update(SESSION_COOKIE_HTTPONLY=True, SESSION_COOKIE_SAMESITE="Lax")

def db():
    if "db" not in g:
        g.db = sqlite3.connect(DB_PATH)
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys = ON")
    return g.db

@app.teardown_appcontext
def close_db(_error=None):
    conn = g.pop("db", None)
    if conn is not None:
        conn.close()

def init_db():
    with sqlite3.connect(DB_PATH) as conn:
        conn.execute("""CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            mobile TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )""")
        conn.execute("""CREATE TABLE IF NOT EXISTS bookings (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            booking_ref TEXT NOT NULL UNIQUE,
            user_id INTEGER NOT NULL REFERENCES users(id),
            yatra_date TEXT NOT NULL,
            passengers INTEGER NOT NULL CHECK(passengers BETWEEN 1 AND 6),
            status TEXT NOT NULL DEFAULT 'CONFIRMED',
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )""")

def csrf_token():
    if "_csrf" not in session:
        session["_csrf"] = secrets.token_urlsafe(24)
    return session["_csrf"]

@app.context_processor
def inject_globals():
    return {"csrf_token": csrf_token, "today": date.today().isoformat()}

@app.before_request
def protect_post():
    if request.method == "POST":
        sent = request.form.get("_csrf", "")
        expected = session.get("_csrf", "")
        if not expected or not secrets.compare_digest(sent, expected):
            flash("Request verification failed. Please try again.", "error")
            return redirect(url_for("index"))

def login_required(fn):
    @wraps(fn)
    def wrapped(*args, **kwargs):
        if not session.get("user_id"):
            flash("Please log in first.", "error")
            return redirect(url_for("index"))
        return fn(*args, **kwargs)
    return wrapped

@app.get("/")
def index():
    bookings = []
    if session.get("user_id"):
        bookings = db().execute(
            "SELECT * FROM bookings WHERE user_id=? ORDER BY id DESC",
            (session["user_id"],)
        ).fetchall()
    return render_template("index.html", bookings=bookings, user=session.get("user_name"))

@app.post("/register")
def register():
    name = request.form.get("name", "").strip()
    mobile = request.form.get("mobile", "").strip()
    password = request.form.get("password", "")
    if len(name) < 2 or len(name) > 80:
        flash("Name must contain 2 to 80 characters.", "error")
    elif not re.fullmatch(r"[6-9][0-9]{9}", mobile):
        flash("Enter a valid 10-digit Indian mobile number.", "error")
    elif len(password) < 8:
        flash("Password must be at least 8 characters.", "error")
    else:
        try:
            db().execute(
                "INSERT INTO users(name,mobile,password_hash) VALUES(?,?,?)",
                (name, mobile, generate_password_hash(password))
            )
            db().commit()
            flash("Registration successful. Please log in.", "success")
        except sqlite3.IntegrityError:
            flash("This mobile number is already registered.", "error")
    return redirect(url_for("index"))

@app.post("/login")
def login():
    mobile = request.form.get("mobile", "").strip()
    password = request.form.get("password", "")
    user = db().execute("SELECT * FROM users WHERE mobile=?", (mobile,)).fetchone()
    if user and check_password_hash(user["password_hash"], password):
        session.clear()
        session["user_id"] = user["id"]
        session["user_name"] = user["name"]
        flash("Logged in successfully.", "success")
    else:
        flash("Invalid mobile number or password.", "error")
    return redirect(url_for("index"))

@app.post("/logout")
@login_required
def logout():
    session.clear()
    flash("You have logged out.", "success")
    return redirect(url_for("index"))

@app.post("/book")
@login_required
def book():
    yatra_date = request.form.get("yatra_date", "")
    try:
        chosen_date = date.fromisoformat(yatra_date)
    except ValueError:
        chosen_date = None
    try:
        passengers = int(request.form.get("passengers", "0"))
    except ValueError:
        passengers = 0

    if not chosen_date or chosen_date < date.today():
        flash("Choose a valid yatra date (today or a future date).", "error")
    elif not 1 <= passengers <= 6:
        flash("Passenger count must be between 1 and 6.", "error")
    else:
        booking_ref = "YAT" + secrets.token_hex(4).upper()
        try:
            cursor = db().execute(
                "INSERT INTO bookings(booking_ref,user_id,yatra_date,passengers) VALUES(?,?,?,?)",
                (booking_ref, session["user_id"], yatra_date, passengers)
            )
            db().commit()
            if cursor.rowcount == 1:
                flash(f"Booking confirmed! Reference: {booking_ref}", "success")
            else:
                flash("Booking could not be confirmed. Please retry.", "error")
        except sqlite3.Error:
            db().rollback()
            flash("Database error: booking was not confirmed.", "error")
    return redirect(url_for("index"))

@app.post("/cancel/<booking_ref>")
@login_required
def cancel(booking_ref):
    cursor = db().execute(
        "UPDATE bookings SET status='CANCELLED' WHERE booking_ref=? AND user_id=? AND status='CONFIRMED'",
        (booking_ref, session["user_id"])
    )
    db().commit()
    flash("Booking cancelled." if cursor.rowcount else "Booking not found or already cancelled.",
          "success" if cursor.rowcount else "error")
    return redirect(url_for("index"))

if __name__ == "__main__":
    init_db()
    print("Demo server: http://127.0.0.1:5000")
    app.run(host="127.0.0.1", port=5000, debug=False)
