let csrfToken = "";
let currentUser = null;
const $ = (id) => document.getElementById(id);

function showMessage(message, type = "success") {
  const box = $("message");
  box.textContent = message;
  box.className = "message " + type;
}
function clearMessage() {
  $("message").className = "message hidden";
  $("message").textContent = "";
}
async function api(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.method && options.method !== "GET") headers["X-CSRF-Token"] = csrfToken;
  if (options.body && typeof options.body !== "string") {
    headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(options.body);
  }
  const response = await fetch(url, { ...options, headers, credentials: "same-origin" });
  const data = await response.json();
  if (!response.ok || !data.success) throw new Error(data.message || "Server request failed.");
  if (data.csrfToken) csrfToken = data.csrfToken;
  return data;
}
function formObject(form) {
  return Object.fromEntries(new FormData(form).entries());
}
function showDashboard(user) {
  currentUser = user;
  $("auth").classList.add("hidden");
  $("dashboard").classList.remove("hidden");
  $("passengerName").textContent = user.name;
  $("yatraDate").min = new Date().toISOString().slice(0, 10);
  loadBookings();
}
function showAuth() {
  currentUser = null;
  $("dashboard").classList.add("hidden");
  $("auth").classList.remove("hidden");
}
async function loadBookings() {
  const data = await api("/api/bookings");
  if (!data.bookings.length) {
    $("bookings").innerHTML = "<p>No bookings yet.</p>";
    return;
  }
  const table = document.createElement("table");
  table.innerHTML = "<thead><tr><th>Reference</th><th>Date</th><th>Passengers</th><th>Status</th><th>Action</th></tr></thead>";
  const body = document.createElement("tbody");
  data.bookings.forEach((booking) => {
    const row = document.createElement("tr");
    [booking.booking_ref, booking.yatra_date, booking.passengers, booking.status].forEach((value) => {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.appendChild(cell);
    });
    const actionCell = document.createElement("td");
    if (booking.status === "CONFIRMED") {
      const cancel = document.createElement("button");
      cancel.className = "danger";
      cancel.textContent = "Cancel";
      cancel.addEventListener("click", () => cancelBooking(booking.booking_ref));
      actionCell.appendChild(cancel);
    } else {
      actionCell.textContent = "—";
    }
    row.appendChild(actionCell);
    body.appendChild(row);
  });
  table.appendChild(body);
  $("bookings").replaceChildren(table);
}
async function cancelBooking(reference) {
  try {
    const result = await api("/api/bookings/" + encodeURIComponent(reference) + "/cancel", { method: "POST" });
    showMessage(result.message);
    await loadBookings();
  } catch (error) { showMessage(error.message, "error"); }
}

$("registerForm").addEventListener("submit", async (event) => {
  event.preventDefault(); clearMessage();
  try {
    const result = await api("/api/register", { method: "POST", body: formObject(event.currentTarget) });
    showMessage(result.message);
    event.currentTarget.reset();
  } catch (error) { showMessage(error.message, "error"); }
});
$("loginForm").addEventListener("submit", async (event) => {
  event.preventDefault(); clearMessage();
  try {
    const result = await api("/api/login", { method: "POST", body: formObject(event.currentTarget) });
    showMessage(result.message);
    showDashboard(result.user);
  } catch (error) { showMessage(error.message, "error"); }
});
$("logoutButton").addEventListener("click", async () => {
  try {
    const result = await api("/api/logout", { method: "POST" });
    showAuth(); showMessage(result.message);
    const session = await api("/api/session");
    csrfToken = session.csrfToken;
  } catch (error) { showMessage(error.message, "error"); }
});
$("bookingForm").addEventListener("submit", async (event) => {
  event.preventDefault(); clearMessage();
  const button = $("bookButton");
  button.disabled = true;
  const requestKey = crypto.randomUUID();
  try {
    const result = await api("/api/bookings", {
      method: "POST",
      headers: { "Idempotency-Key": requestKey },
      body: { yatraDate: $("yatraDate").value, passengers: Number($("passengers").value) }
    });
    const booking = result.booking;
    showMessage("Booking saved successfully. Reference: " + booking.booking_ref);
    event.currentTarget.reset();
    $("yatraDate").min = new Date().toISOString().slice(0, 10);
    await loadBookings();
  } catch (error) {
    showMessage(error.message, "error");
  } finally {
    button.disabled = false;
  }
});

(async function init() {
  try {
    const sessionData = await api("/api/session");
    csrfToken = sessionData.csrfToken;
    if (sessionData.user) showDashboard(sessionData.user);
  } catch (error) {
    showMessage("Cannot connect to the local server. Please run node server.js.", "error");
  }
})();
