// Sends a new booking to your Telegram chat.
// Needs TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID. Without them it only logs to the console.
const esc = (s) => String(s == null ? "" : s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));

const hourLabel = (h) => (h === 12 ? "12pm" : h > 12 ? (h - 12) + "pm" : h + "am");

function longDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", {
    weekday: "long", day: "numeric", month: "long", timeZone: "UTC"
  });
}

function bookingText(b) {
  const lines = [
    `<b>DIY Guy booking ${esc(b.ref)}</b>`,
    `${esc(b.service_name)}${b.service === "install" ? ", full day" : `, ${b.hours} hour${b.hours > 1 ? "s" : ""}`}${b.price ? ` (£${b.price})` : ""}`,
    `${esc(longDate(b.date))}, ${b.win_label || hourLabel(b.start) + " to " + hourLabel(b.start + b.hours)}`,
    "",
    esc(b.name),
    esc(b.phone),
    b.email ? esc(b.email) : null,
    `${esc(b.address)}, ${esc(b.postcode)}`,
    b.notes ? `\nNotes: ${esc(b.notes)}` : null,
    b.photo_count ? `\nPhotos: ${b.photo_count} attached` : null
  ];
  return lines.filter((l) => l !== null).join("\n");
}

async function notify(booking, photos) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_CHAT_ID;
  const text = bookingText(booking);
  if (!token || !chat) {
    console.log("[telegram not set up] would send:\n" + text);
    return false;
  }
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chat, text, parse_mode: "HTML", disable_web_page_preview: true }),
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) {
      console.error("Telegram error", res.status, (await res.text()).slice(0, 200));
      return false;
    }
    if (photos && photos.length) await sendPhotos(token, chat, booking.ref, photos);
    return true;
  } catch (e) {
    console.error("Telegram failed:", e.message);
    return false;
  }
}

// Sends the customer's photos as a second message (one photo, or an album of up to 4).
async function sendPhotos(token, chat, ref, photos) {
  try {
    const form = new FormData();
    form.append("chat_id", String(chat));
    let method = "sendPhoto";
    if (photos.length === 1) {
      form.append("photo", new Blob([photos[0]], { type: "image/jpeg" }), ref + ".jpg");
      form.append("caption", ref);
    } else {
      method = "sendMediaGroup";
      form.append("media", JSON.stringify(photos.map((_, i) => ({ type: "photo", media: "attach://p" + i, caption: i === 0 ? ref : undefined }))));
      photos.forEach((p, i) => form.append("p" + i, new Blob([p], { type: "image/jpeg" }), ref + "-" + (i + 1) + ".jpg"));
    }
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: "POST", body: form, signal: AbortSignal.timeout(20000) });
    if (!res.ok) console.error("Telegram photo error", res.status, (await res.text()).slice(0, 200));
  } catch (e) { console.error("Telegram photos failed:", e.message); }
}

module.exports = { notify, bookingText, hourLabel };
