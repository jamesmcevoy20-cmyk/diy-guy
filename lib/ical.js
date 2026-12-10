// Builds an iCalendar (.ics) feed of DIY Guy bookings for Google Calendar to subscribe to.
const tzFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });

// London wall-clock date (YYYY-MM-DD) and hour -> UTC Date, handling GMT/BST.
function londonToUtc(isoDate, hour) {
  const [y, m, d] = isoDate.split("-").map(Number);
  const want = Date.UTC(y, m - 1, d, hour, 0, 0);
  let t = want;
  for (let i = 0; i < 2; i++) {
    const p = {};
    for (const part of tzFmt.formatToParts(new Date(t))) p[part.type] = part.value;
    const shown = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
    t += want - shown;
  }
  return new Date(t);
}

const stamp = (dt) => dt.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const esc = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
function fold(line) {
  const out = []; let rest = line;
  while (Buffer.byteLength(rest) > 73) {
    let n = 73; while (Buffer.byteLength(rest.slice(0, n)) > 73) n--;
    out.push(rest.slice(0, n)); rest = " " + rest.slice(n);
  }
  out.push(rest);
  return out.join("\r\n");
}

function buildCalendar(bookings, now = new Date()) {
  const L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//DIY Guy//Bookings//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "X-WR-CALNAME:DIY Guy bookings", "X-WR-TIMEZONE:Europe/London", "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H"];
  for (const b of bookings) {
    if (b.status === "cancelled") continue;
    const start = londonToUtc(b.date, b.start), end = londonToUtc(b.date, b.start + b.hours);
    const desc = [b.name, b.phone, b.email, b.address + ", " + b.postcode, b.notes ? "Notes: " + b.notes : "", b.price ? "Price: £" + b.price : "", "Ref: " + b.ref].filter(Boolean).join("\n");
    L.push("BEGIN:VEVENT", "UID:" + b.ref + "@diy-guy.co.uk", "DTSTAMP:" + stamp(now), "DTSTART:" + stamp(start), "DTEND:" + stamp(end),
      "SUMMARY:" + esc((b.service_name || "Booking") + " - " + b.name), "LOCATION:" + esc(b.address + ", " + b.postcode), "DESCRIPTION:" + esc(desc), "STATUS:CONFIRMED", "END:VEVENT");
  }
  L.push("END:VCALENDAR");
  return L.map(fold).join("\r\n") + "\r\n";
}

module.exports = { buildCalendar, londonToUtc };
