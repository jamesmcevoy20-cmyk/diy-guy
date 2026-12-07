// Emails the customer when a booking is made, confirmed or done (only if they gave an email address).
// Needs SMTP_HOST, SMTP_USER and SMTP_PASS (and optionally SMTP_PORT, MAIL_FROM). Without them it does nothing.
const cfg = require("./config");
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const hourLabel = (h) => (h === 12 ? "12pm" : h > 12 ? (h - 12) + "pm" : h + "am");

function longDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
}

let transport = null;
function getTransport() {
  if (transport) return transport;
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) return null;
  const port = Number(process.env.SMTP_PORT) || 587;
  transport = require("nodemailer").createTransport({
    host: process.env.SMTP_HOST, port, secure: port === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000
  });
  return transport;
}

// kind: "booked" | "confirmed" | "done"
function build(b, kind) {
  const time = b.win_label || `${hourLabel(b.start)} to ${hourLabel(b.start + b.hours)}`;
  const when = `${longDate(b.date)}, ${time}`;
  const details = [`Reference: ${b.ref}`, `Job: ${b.service_name}`, `When: ${when}`, `Where: ${b.address}, ${b.postcode}`];
  const contact = `To change or cancel, reply to this email.`;
  let lines, subject;
  if (kind === "done") {
    lines = [`Thank you for choosing ${cfg.name}. Your job (${b.service_name}, ${b.ref}) is now complete.`,
      "If you have any questions about the work, just reply to this email.",
      "If you were happy with the service, a short Google review would mean a great deal to a small local business."];
    subject = `Job complete ${b.ref} - thank you`;
  } else if (kind === "confirmed") {
    lines = ["Your booking is confirmed.", ...details, contact];
    subject = `Booking confirmed ${b.ref} - ${when}`;
  } else {
    lines = [`Thanks for booking with ${cfg.name}. Here are your details:`, ...details,
      "We will confirm your booking shortly. " + contact];
    subject = `Booking received ${b.ref} - ${when}`;
  }
  const text = [`Hi ${b.name},`, "", ...lines, "", cfg.name].join("\n");
  const html = `<div style="font-family:Arial,sans-serif;color:#222;max-width:520px"><p>Hi ${esc(b.name)},</p>` +
    lines.map((l) => `<p style="margin:6px 0">${esc(l)}</p>`).join("") + `<p>${esc(cfg.name)}</p></div>`;
  return { subject, text, html };
}

async function send(b, kind) {
  if (!b.email) return false;
  const t = getTransport();
  if (!t) { console.log(`[email not set up] would send ${kind} email to ` + b.email); return false; }
  try {
    await t.sendMail({ from: process.env.MAIL_FROM || `"${cfg.name}" <${process.env.SMTP_USER}>`, to: b.email, replyTo: cfg.email, ...build(b, kind) });
    return true;
  } catch (e) { console.error(`${kind} email failed:`, e.message); return false; }
}

module.exports = { send, build };
