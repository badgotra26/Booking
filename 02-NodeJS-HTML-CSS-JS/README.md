# Node.js + HTML/CSS/JavaScript Booking Demo

## Requirements
- Windows 10/11
- Node.js 20 or newer (includes npm)

## Run
1. Open this folder in VS Code.
2. Double-click `run.bat`, or open the VS Code terminal here and run:

```bash
npm install
npm start
```

3. Open http://127.0.0.1:3000
4. Register a test passenger, log in, create a booking and view/cancel it.

## API endpoints
- `GET /api/session` — session and CSRF token
- `POST /api/register` — validate and register passenger
- `POST /api/login` — authenticate passenger
- `POST /api/logout` — end session
- `GET /api/bookings` — retrieve logged-in user's bookings
- `POST /api/bookings` — validate and save a booking
- `POST /api/bookings/:ref/cancel` — cancel own booking
- `GET /api/health` — server/database health check

## Database
SQLite file is created automatically at `database/yatra.db`. The app creates `users` and `bookings` tables and enforces unique mobile numbers and booking references. Passwords are bcrypt-hashed. Booking requests use an idempotency key to prevent accidental duplicate submissions.

## Practical explanation
HTML form -> browser JavaScript fetch() -> Express API -> server-side validation and session authentication -> SQLite prepared statement -> response JSON -> confirmation displayed only after database insertion succeeds.

## Note
This is an educational local demonstration only. It is not connected to Shri Mata Vaishno Devi Shrine Board and does not issue real Yatra permits. The default session secret and in-memory session store are for local practical use, not production deployment.
