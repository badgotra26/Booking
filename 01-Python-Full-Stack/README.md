# Python Full-Stack Yatra Booking Demo

## Requirements
- Windows 10/11
- Python 3.10 or newer

## Run
1. Open this folder in VS Code.
2. Double-click `run.bat`, or run:

```bat
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
python app.py
```

3. Open http://127.0.0.1:5000
4. Register with a test mobile number, log in, and create a booking.

## Database
SQLite creates `yatra.db` automatically in this folder. Tables: `users` and `bookings`. Passwords are stored as hashes, not plain text.

## Practical explanation
Browser form -> Flask route -> server-side validation -> SQLite INSERT -> commit -> booking reference returned in confirmation. If the database insert fails, no confirmation is shown.

Educational demonstration only; not affiliated with or connected to Shri Mata Vaishno Devi Shrine Board. No real permits are issued.
