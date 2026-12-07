// Storage for bookings. Uses Postgres when DATABASE_URL is set (on Render),
// otherwise keeps bookings in memory so the site can be tried on a laptop.
// Tables are prefixed diy_ so this can safely share a database with another site.
// A booking blocks the hours from start to start+hours. Bookings may not overlap.

const COLS = ["ref", "service", "service_name", "date", "start", "hours", "name", "phone", "email",
  "address", "postcode", "notes", "status", "price", "created"];

const MAX_PHOTOS = 4;
const overlaps = (a, b) => a.date === b.date && a.start < b.start + b.hours && b.start < a.start + a.hours;
const takenErr = () => { const e = new Error("taken"); e.code = "taken"; return e; };

function memoryStore() {
  const rows = [];
  const closed = new Set();
  const blocks = []; // { id, date, start, hours, note }
  let blockSeq = 1;
  const photos = []; // { id, ref, data }
  let photoSeq = 1;
  const live = (r) => r.status !== "cancelled";
  const clash = (b, exceptRef) => rows.some((r) => live(r) && r.ref !== exceptRef && overlaps(r, b));
  return {
    kind: "memory",
    async init() {},
    async taken(fromDate) {
      return rows.filter((r) => live(r) && r.date >= fromDate).concat(blocks.filter((b) => b.date >= fromDate)).map((r) => ({ date: r.date, start: r.start, hours: r.hours }));
    },
    async blocks() { return blocks.slice().sort((a, b) => (a.date + String(a.start).padStart(2, "0")).localeCompare(b.date + String(b.start).padStart(2, "0"))).map((b) => ({ ...b })); },
    async addBlock(b) { blocks.push({ id: blockSeq++, date: b.date, start: b.start, hours: b.hours, note: b.note || "" }); },
    async removeBlock(id) { const i = blocks.findIndex((b) => b.id === id); if (i >= 0) blocks.splice(i, 1); return i >= 0; },
    async create(b) {
      if (clash(b)) throw takenErr();
      rows.push({ ...b });
    },
    async list() {
      return rows.slice().sort((a, b) => (a.date + String(a.start).padStart(2, "0")).localeCompare(b.date + String(b.start).padStart(2, "0"))).map((r) => ({ ...r }));
    },
    async setStatus(ref, status) {
      const r = rows.find((x) => x.ref === ref);
      if (!r) return false;
      if (status !== "cancelled" && clash(r, ref)) throw takenErr();
      r.status = status;
      return true;
    },
    async update(ref, f) {
      const r = rows.find((x) => x.ref === ref);
      if (!r) return false;
      const next = { ...r, ...f };
      if (live(next) && clash(next, ref)) throw takenErr();
      Object.assign(r, f);
      return true;
    },
    async addPhotos(ref, bufs) { bufs.forEach((data) => photos.push({ id: photoSeq++, ref, data })); },
    async photoIds() {
      const m = {};
      photos.forEach((p) => { (m[p.ref] = m[p.ref] || []).push(p.id); });
      return m;
    },
    async getPhoto(id) { const p = photos.find((x) => x.id === id); return p ? p.data : null; },
    async otherJobs() { return []; },
    async remove(ref) { const i = rows.findIndex((r) => r.ref === ref); if (i < 0) return false; rows.splice(i, 1); for (let k = photos.length - 1; k >= 0; k--) if (photos[k].ref === ref) photos.splice(k, 1); return true; },
    async closedDates() { return [...closed].sort(); },
    async closeDate(d) { closed.add(d); },
    async openDate(d) { closed.delete(d); }
  };
}

// ---- Shared diary with The Plumbing and Water Company (same Postgres database) ----
// Read-only checks against that site's `bookings` and `closed_dates` tables. Nothing here changes or deletes
// its data, and if those tables do not exist everything below quietly does nothing.
// Its arrival windows are ids like "0911" = 9am to 11am.
const hasTable = async (q, name) => (await q.query("SELECT to_regclass($1) AS t", ["public." + name])).rows[0].t !== null;
const PWC_OVERLAP_SQL = "SELECT 1 FROM bookings WHERE status <> 'cancelled' AND date = $1 " +
  "AND CAST(substr(win,1,2) AS int) < $2 AND $3 < CAST(substr(win,3,2) AS int)";

function postgresStore(url) {
  const { Pool } = require("pg");
  const local = /localhost|127\.0\.0\.1/.test(url);
  const pool = new Pool({ connectionString: url, ssl: local ? false : { rejectUnauthorized: false }, max: 5 });
  const toRow = (r) => ({ ...r, created: r.created instanceof Date ? r.created.toISOString() : r.created });
  return {
    kind: "postgres",
    async init() {
      await pool.query("CREATE TABLE IF NOT EXISTS diy_closed_dates (date TEXT PRIMARY KEY)");
      await pool.query(`
        CREATE TABLE IF NOT EXISTS diy_blocked_times (
          id SERIAL PRIMARY KEY,
          date TEXT NOT NULL,
          start INTEGER NOT NULL,
          hours INTEGER NOT NULL,
          note TEXT NOT NULL DEFAULT ''
        )`);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS diy_bookings (
          ref TEXT PRIMARY KEY,
          service TEXT NOT NULL,
          service_name TEXT NOT NULL,
          date TEXT NOT NULL,
          start INTEGER NOT NULL,
          hours INTEGER NOT NULL,
          name TEXT NOT NULL,
          phone TEXT NOT NULL,
          email TEXT NOT NULL DEFAULT '',
          address TEXT NOT NULL,
          postcode TEXT NOT NULL,
          notes TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'new',
          price INTEGER NOT NULL,
          created TIMESTAMPTZ NOT NULL DEFAULT now()
        )`);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS diy_booking_photos (
          id SERIAL PRIMARY KEY,
          ref TEXT NOT NULL,
          data BYTEA NOT NULL,
          created TIMESTAMPTZ NOT NULL DEFAULT now()
        )`);
      await pool.query("CREATE INDEX IF NOT EXISTS diy_booking_photos_ref ON diy_booking_photos (ref)");
    },
    async addPhotos(ref, bufs) {
      for (const data of bufs) await pool.query("INSERT INTO diy_booking_photos (ref, data) VALUES ($1, $2)", [ref, data]);
    },
    async photoIds() {
      const { rows } = await pool.query("SELECT id, ref FROM diy_booking_photos ORDER BY id");
      const m = {};
      rows.forEach((r) => { (m[r.ref] = m[r.ref] || []).push(r.id); });
      return m;
    },
    async getPhoto(id) {
      const { rows } = await pool.query("SELECT data FROM diy_booking_photos WHERE id = $1", [id]);
      return rows[0] ? rows[0].data : null;
    },
    async taken(fromDate) {
      const { rows } = await pool.query(
        "SELECT date, start, hours FROM diy_bookings WHERE status <> 'cancelled' AND date >= $1 " +
        "UNION ALL SELECT date, start, hours FROM diy_blocked_times WHERE date >= $1", [fromDate]);
      try {
        if (await hasTable(pool, "bookings")) {
          const o = await pool.query(
            "SELECT date, CAST(substr(win,1,2) AS int) AS start, CAST(substr(win,3,2) AS int) - CAST(substr(win,1,2) AS int) AS hours " +
            "FROM bookings WHERE status <> 'cancelled' AND date >= $1", [fromDate]);
          return rows.concat(o.rows);
        }
      } catch (e) { console.error("shared diary (taken):", e.message); }
      return rows;
    },
    async blocks() {
      const { rows } = await pool.query("SELECT id, date, start, hours, note FROM diy_blocked_times ORDER BY date, start");
      return rows;
    },
    async addBlock(b) { await pool.query("INSERT INTO diy_blocked_times (date, start, hours, note) VALUES ($1, $2, $3, $4)", [b.date, b.start, b.hours, b.note || ""]); },
    async removeBlock(id) { const r = await pool.query("DELETE FROM diy_blocked_times WHERE id = $1", [id]); return r.rowCount > 0; },
    async create(b) {
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        await c.query("SELECT pg_advisory_xact_lock(918273)");
        const { rows } = await c.query(
          "SELECT 1 FROM diy_bookings WHERE status <> 'cancelled' AND date = $1 AND start < $2 AND $3 < start + hours",
          [b.date, b.start + b.hours, b.start]);
        if (rows.length) { await c.query("ROLLBACK"); throw takenErr(); }
        let clash = false;
        try {
          if (await hasTable(c, "bookings")) clash = (await c.query(PWC_OVERLAP_SQL, [b.date, b.start + b.hours, b.start])).rows.length > 0;
        } catch (e) { console.error("shared diary (create):", e.message); }
        if (clash) { await c.query("ROLLBACK"); throw takenErr(); }
        await c.query(
          `INSERT INTO diy_bookings (${COLS.join(",")}) VALUES (${COLS.map((_, i) => "$" + (i + 1)).join(",")})`,
          COLS.map((k) => b[k]));
        await c.query("COMMIT");
      } catch (e) {
        if (e.code !== "taken") { try { await c.query("ROLLBACK"); } catch (_) { /* ignore */ } }
        throw e;
      } finally { c.release(); }
    },
    async list() {
      const { rows } = await pool.query("SELECT * FROM diy_bookings ORDER BY date, start");
      return rows.map(toRow);
    },
    async setStatus(ref, status) {
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        await c.query("SELECT pg_advisory_xact_lock(918273)");
        const cur = (await c.query("SELECT * FROM diy_bookings WHERE ref = $1", [ref])).rows[0];
        if (!cur) { await c.query("ROLLBACK"); return false; }
        if (status !== "cancelled") {
          const { rows } = await c.query(
            "SELECT 1 FROM diy_bookings WHERE status <> 'cancelled' AND ref <> $1 AND date = $2 AND start < $3 AND $4 < start + hours",
            [ref, cur.date, cur.start + cur.hours, cur.start]);
          if (rows.length) { await c.query("ROLLBACK"); throw takenErr(); }
        }
        await c.query("UPDATE diy_bookings SET status = $1 WHERE ref = $2", [status, ref]);
        await c.query("COMMIT");
        return true;
      } catch (e) {
        if (e.code !== "taken") { try { await c.query("ROLLBACK"); } catch (_) { /* ignore */ } }
        throw e;
      } finally { c.release(); }
    },
    async update(ref, f) {
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        await c.query("SELECT pg_advisory_xact_lock(918273)");
        const cur = (await c.query("SELECT * FROM diy_bookings WHERE ref = $1", [ref])).rows[0];
        if (!cur) { await c.query("ROLLBACK"); return false; }
        const next = { ...cur, ...f };
        if (next.status !== "cancelled") {
          const { rows } = await c.query(
            "SELECT 1 FROM diy_bookings WHERE status <> 'cancelled' AND ref <> $1 AND date = $2 AND start < $3 AND $4 < start + hours",
            [ref, next.date, next.start + next.hours, next.start]);
          if (rows.length) { await c.query("ROLLBACK"); throw takenErr(); }
        }
        const keys = Object.keys(f);
        await c.query(`UPDATE diy_bookings SET ${keys.map((k, i) => k + " = $" + (i + 2)).join(", ")} WHERE ref = $1`, [ref, ...keys.map((k) => f[k])]);
        await c.query("COMMIT");
        return true;
      } catch (e) {
        if (e.code !== "taken") { try { await c.query("ROLLBACK"); } catch (_) { /* ignore */ } }
        throw e;
      } finally { c.release(); }
    },
    // The Plumbing and Water Company bookings, read-only, for showing on this site's admin calendar.
    async otherJobs() {
      try {
        if (!(await hasTable(pool, "bookings"))) return [];
        const { rows } = await pool.query(
          "SELECT ref, date, CAST(substr(win,1,2) AS int) AS start, CAST(substr(win,3,2) AS int) - CAST(substr(win,1,2) AS int) AS hours, " +
          "service_name AS title, name, phone, address, postcode, status FROM bookings WHERE status <> 'cancelled' ORDER BY date, win");
        return rows;
      } catch (e) { console.error("shared diary (otherJobs):", e.message); return []; }
    },
    // Permanently deletes one DIY Guy booking (and its photos). Only touches diy_ tables.
    async remove(ref) {
      await pool.query("DELETE FROM diy_booking_photos WHERE ref = $1", [ref]);
      const r = await pool.query("DELETE FROM diy_bookings WHERE ref = $1", [ref]);
      return r.rowCount > 0;
    },
    async closedDates() {
      const { rows } = await pool.query("SELECT date FROM diy_closed_dates ORDER BY date");
      const all = new Set(rows.map((r) => r.date));
      try {
        if (await hasTable(pool, "closed_dates")) (await pool.query("SELECT date FROM closed_dates")).rows.forEach((r) => all.add(r.date));
      } catch (e) { console.error("shared diary (days off):", e.message); }
      return [...all].sort();
    },
    // Days off are shared: closing or reopening a day here does the same on The Plumbing and Water Company.
    async closeDate(d) {
      await pool.query("INSERT INTO diy_closed_dates (date) VALUES ($1) ON CONFLICT DO NOTHING", [d]);
      try { if (await hasTable(pool, "closed_dates")) await pool.query("INSERT INTO closed_dates (date) VALUES ($1) ON CONFLICT DO NOTHING", [d]); }
      catch (e) { console.error("shared diary (close):", e.message); }
    },
    async openDate(d) {
      await pool.query("DELETE FROM diy_closed_dates WHERE date = $1", [d]);
      try { if (await hasTable(pool, "closed_dates")) await pool.query("DELETE FROM closed_dates WHERE date = $1", [d]); }
      catch (e) { console.error("shared diary (open):", e.message); }
    }
  };
}

// Safety: on the live site, never fall back to memory (bookings would be lost on restart).
if (!process.env.DATABASE_URL && process.env.NODE_ENV === "production") {
  console.error("DATABASE_URL is not set. In Render open the web service > Environment, add DATABASE_URL, then redeploy.");
  process.exit(1);
}

module.exports = process.env.DATABASE_URL ? postgresStore(process.env.DATABASE_URL) : memoryStore();
