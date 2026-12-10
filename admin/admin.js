(function () {
  var $ = function (s) { return document.querySelector(s); };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var hourLabel = function (h) { return h === 12 ? "12pm" : h > 12 ? (h - 12) + "pm" : h + "am"; };
  var winLabel = function (b) { return b.win_label || hourLabel(b.start) + " to " + hourLabel(b.start + b.hours); };
  var pad2 = function (n) { return String(n).padStart(2, "0"); };
  var STATUSES = ["new", "confirmed", "done", "cancelled"];
  var other = [], services = [], editing = "", all = [], today = "", showAll = true, closedList = [], blockList = [], calMonth = "", calSel = "";

  function longDate(s) {
    var p = s.split("-");
    return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  }
  function jobLine(b) { return esc(b.service_name) + (b.price ? " &middot; &pound;" + esc(b.price) : ""); }
  function contact(b) {
    return '<div class="meta">' + esc(b.name) + ' &middot; <a href="tel:' + esc(b.phone.replace(/[^\d+]/g, "")) + '">' + esc(b.phone) + "</a>" + (b.email ? " &middot; " + esc(b.email) : "") + "</div>" +
      '<div class="meta">' + esc(b.address) + ", " + esc(b.postcode) + "</div>";
  }

  function photosHtml(b) {
    if (!b.photos || !b.photos.length) return "";
    return '<div class="photos">' + b.photos.map(function (id) {
      return '<a href="/api/admin/photos/' + id + '" target="_blank" rel="noopener"><img src="/api/admin/photos/' + id + '" alt="Customer photo" loading="lazy"></a>';
    }).join("") + "</div>";
  }

  function editForm(b) {
    var f = function (id, label, val, type) { return '<label class="ef">' + label + '<input data-f="' + id + '" type="' + (type || "text") + '" value="' + esc(val) + '"></label>'; };
    var svc = '<label class="ef">Service<select data-f="service">' + services.map(function (s) { return '<option value="' + esc(s.id) + '"' + (s.id === b.service ? " selected" : "") + ">" + esc(s.name) + "</option>"; }).join("") + "</select></label>";
    var st = '<label class="ef">Start time<select data-f="start">';
    for (var h = 7; h <= 17; h++) st += '<option value="' + h + '"' + (h === b.start ? " selected" : "") + ">" + hourLabel(h) + "</option>";
    st += "</select></label>";
    var hr = '<label class="ef">Hours blocked<select data-f="hours">';
    for (var n = 1; n <= 10; n++) hr += '<option value="' + n + '"' + (n === b.hours ? " selected" : "") + ">" + n + "</option>";
    hr += "</select></label>";
    return '<div class="job editing" data-ref="' + esc(b.ref) + '"><div class="job-top"><b>Edit ' + esc(b.ref) + "</b></div>" +
      '<div class="eform">' + svc + f("date", "Date", b.date, "date") + st + hr + f("price", "Price (&pound;)", b.price, "number") +
      f("name", "Name", b.name) + f("phone", "Phone", b.phone, "tel") + f("email", "Email", b.email, "email") +
      f("address", "Address", b.address) + f("postcode", "Postcode", b.postcode) +
      '<label class="ef wide">Notes<textarea data-f="notes" rows="3">' + esc(b.notes) + "</textarea></label></div>" +
      '<div class="edmsg note"></div><div class="statusbtns"><button type="button" class="chip" data-save="' + esc(b.ref) + '" aria-pressed="true">Save changes</button>' +
      '<button type="button" class="chip" data-cancel-edit="1">Cancel</button></div></div>';
  }
  function editBtn(b) { return '<button type="button" class="chip" data-edit="' + esc(b.ref) + '">Edit</button>'; }

  function render() {
    var rows = all.filter(function (b) { return showAll || (b.date >= today && b.status !== "cancelled" && b.status !== "done"); });
    $("#count").textContent = rows.length ? rows.length + (rows.length === 1 ? " booking" : " bookings") : "";
    if (!rows.length) {
      $("#list").innerHTML = '<div class="empty-state">' + (showAll ? "No bookings yet." : "No upcoming bookings. New ones appear here as customers book.") + "</div>";
      return;
    }
    $("#list").innerHTML = rows.map(function (b) {
      if (editing === b.ref) return editForm(b);
      var btns = STATUSES.map(function (s) {
        return '<button type="button" class="chip" data-ref="' + esc(b.ref) + '" data-s="' + s + '" aria-pressed="' + (b.status === s) + '">' + s + "</button>";
      }).join("") + editBtn(b);
      return '<div class="job"><div class="job-top"><b>' + esc(b.ref) + '</b><span class="pill" data-s="' + esc(b.status) + '">' + esc(b.status) + "</span></div>" +
        "<div><strong>" + jobLine(b) + "</strong> &middot; " + esc(longDate(b.date)) + ", " + esc(winLabel(b)) + "</div>" +
        contact(b) + (b.notes ? '<div class="meta">Notes: ' + esc(b.notes) + "</div>" : "") + photosHtml(b) +
        '<div class="statusbtns">' + btns + "</div></div>";
    }).join("");
  }

  /* month calendar */
  function jobHtml(b) {
    if (editing === b.ref) return editForm(b);
    return '<div class="job"><div class="job-top"><b>' + esc(b.ref) + '</b><span class="pill" data-s="' + esc(b.status) + '">' + esc(b.status) + "</span></div>" +
      "<div><strong>" + jobLine(b) + "</strong> &middot; " + esc(winLabel(b)) + "</div>" + contact(b) + photosHtml(b) + '<div class="statusbtns">' + editBtn(b) + '<button type="button" data-delete="' + esc(b.ref) + '">Delete</button></div></div>';
  }
  function otherHtml(o) {
    return '<div class="job"><div class="job-top"><b>Plumbing and Water Co ' + esc(o.ref) + "</b></div>" +
      "<div><strong>" + esc(o.title) + "</strong> &middot; " + esc(hourLabel(o.start) + " to " + hourLabel(o.start + o.hours)) + "</div>" +
      '<div class="meta">' + esc(o.name) + ' &middot; <a href="tel:' + esc(o.phone.replace(/[^\d+]/g, "")) + '">' + esc(o.phone) + "</a></div>" +
      '<div class="meta">' + esc(o.address) + ", " + esc(o.postcode) + "</div></div>";
  }
  function renderCal() {
    if (!today) return;
    if (!calMonth) calMonth = today.slice(0, 7);
    var y = +calMonth.slice(0, 4), m = +calMonth.slice(5, 7);
    $("#cal-title").textContent = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
    $("#cal-dows").innerHTML = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(function (d) { return '<div class="cal-dow">' + d + "</div>"; }).join("");
    var live = {}, gone = {};
    all.forEach(function (b) { if (b.status !== "cancelled") (live[b.date] = live[b.date] || []).push(b); (gone[b.date] = gone[b.date] || []).push(b); });
    var lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
    var dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
    var cells = "";
    for (var i = 0; i < lead; i++) cells += '<div class="cal-day blank"></div>';
    for (var d = 1; d <= dim; d++) {
      var k = calMonth + "-" + pad2(d), dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
      var off = closedList.indexOf(k) !== -1, n = (live[k] || []).length + other.filter(function (o) { return o.date === k; }).length;
      cells += '<button type="button" class="cal-day' + (dow === 0 || dow === 6 ? " we" : "") + (k === today ? " today" : "") + (off ? " off" : "") + '" data-d="' + k + '" aria-pressed="' + (calSel === k) + '">' +
        '<span class="n">' + d + "</span>" + (off ? '<span class="o">Off</span>' : blockList.some(function (b) { return b.date === k; }) ? '<span class="o">Part</span>' : "") + (k <= today ? ((gone[k] || []).length + other.filter(function (o) { return o.date === k; }).length ? '<span class="b x">' + ((gone[k] || []).length + other.filter(function (o) { return o.date === k; }).length) + "</span>" : "") : n ? '<span class="b">' + n + "</span>" : (gone[k] || []).length ? '<span class="b x">' + gone[k].length + "</span>" : "") + "</button>";
    }
    $("#cal-grid").innerHTML = cells;
    var sel = calSel && calSel.slice(0, 7) === calMonth ? calSel : "";
    $("#cal-day").innerHTML = sel
      ? "<strong>" + esc(longDate(sel)) + (closedList.indexOf(sel) !== -1 ? " (day off)" : "") + "</strong>" +
        blockList.filter(function (b) { return b.date === sel; }).map(function (b) { return '<div class="note">Blocked ' + esc(hourLabel(b.start) + " to " + hourLabel(b.start + b.hours)) + (b.note ? " (" + esc(b.note) + ")" : "") + "</div>"; }).join("") +
        ((gone[sel] || []).length || other.some(function (o) { return o.date === sel; }) ? (gone[sel] || []).sort(function (a, b) { return a.start - b.start; }).map(jobHtml).join("") + other.filter(function (o) { return o.date === sel; }).map(otherHtml).join("") : '<div class="note">No bookings.</div>')
      : "";
  }
  function shiftMonth(delta) {
    var y = +calMonth.slice(0, 4), m = +calMonth.slice(5, 7) - 1 + delta;
    calMonth = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7); calSel = ""; renderCal();
  }
  $("#cal-prev").addEventListener("click", function () { shiftMonth(-1); });
  $("#cal-next").addEventListener("click", function () { shiftMonth(1); });
  $("#cal-grid").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-d]"); if (!b) return;
    calSel = calSel === b.dataset.d ? "" : b.dataset.d; renderCal();
  });

  /* days off */
  function renderClosed() {
    var sel = $("#c-date"), keep = sel.value, opts = '<option value="">Choose a day</option>';
    var t = new Date(today + "T12:00:00Z");
    for (var i = 0; i < 180; i++, t.setUTCDate(t.getUTCDate() + 1)) {
      var iso = t.toISOString().slice(0, 10), wd = t.getUTCDay();
      if (wd === 0 || wd === 6 || closedList.indexOf(iso) !== -1) continue;
      opts += '<option value="' + iso + '">' + esc(longDate(iso)) + "</option>";
    }
    sel.innerHTML = opts; sel.value = keep;
    var up = closedList.filter(function (d) { return d >= today; }).sort();
    $("#closed").innerHTML = up.length ? up.map(function (d) {
      return '<div class="job"><div class="job-top"><strong>' + esc(longDate(d)) + '</strong><button type="button" class="chip" data-open="' + esc(d) + '">Unblock</button></div></div>';
    }).join("") : '<div class="note">No days blocked.</div>';
  }

  /* blocked hours */
  function renderBlocks() {
    var sel = $("#b-date"), keep = sel.value, opts = '<option value="">Choose a day</option>';
    var t = new Date(today + "T12:00:00Z");
    for (var i = 0; i < 180; i++, t.setUTCDate(t.getUTCDate() + 1)) {
      var iso = t.toISOString().slice(0, 10), wd = t.getUTCDay();
      if (wd === 0 || wd === 6 || closedList.indexOf(iso) !== -1) continue;
      opts += '<option value="' + iso + '">' + esc(longDate(iso)) + "</option>";
    }
    sel.innerHTML = opts; sel.value = keep;
    var from = $("#b-from"), to = $("#b-to");
    if (!from.options.length) {
      for (var h = 7; h <= 17; h++) from.innerHTML += '<option value="' + h + '">' + hourLabel(h) + "</option>";
      for (var e = 8; e <= 18; e++) to.innerHTML += '<option value="' + e + '">' + hourLabel(e) + "</option>";
      from.value = "9"; to.value = "11";
    }
    var up = blockList.filter(function (b) { return b.date >= today; });
    $("#blocks").innerHTML = up.length ? up.map(function (b) {
      return '<div class="job"><div class="job-top"><strong>' + esc(longDate(b.date)) + ", " + esc(hourLabel(b.start) + " to " + hourLabel(b.start + b.hours)) +
        '</strong><button type="button" class="chip" data-unblock="' + esc(b.id) + '">Unblock</button></div>' + (b.note ? '<div class="meta">' + esc(b.note) + "</div>" : "") + "</div>";
    }).join("") : '<div class="note">No hours blocked.</div>';
  }
  $("#b-add").addEventListener("click", function () {
    var d = $("#b-date").value, f = +$("#b-from").value, t = +$("#b-to").value, m = $("#b-msg");
    if (!d) { m.textContent = "Choose a day."; return; }
    if (t <= f) { m.textContent = "The end time must be after the start time."; return; }
    m.textContent = "";
    fetch("/api/admin/blocks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ date: d, start: f, hours: t - f, note: $("#b-note").value }) })
      .then(function (r) { if (!r.ok) { m.textContent = "Could not save. Try again."; return; } $("#b-note").value = ""; return load(); });
  });
  $("#blocks").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-unblock]"); if (!b) return;
    fetch("/api/admin/blocks/" + encodeURIComponent(b.dataset.unblock), { method: "DELETE" }).then(load);
  });

  function load() {
    return fetch("/api/admin/bookings", { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error(String(r.status));
      return r.json();
    }).then(function (j) {
      all = j.bookings.slice().sort(function (a, b) { return a.date.localeCompare(b.date) || a.start - b.start; });
      other = j.other || []; services = j.services || services; today = j.today; closedList = j.closed || []; blockList = j.blocks || [];
      render(); renderCal(); renderClosed(); renderBlocks();
    }).catch(function () { $("#count").textContent = "Could not load bookings. Refresh the page and sign in again."; });
  }

  function onEditClick(e) {
    var del = e.target.closest("button[data-delete]");
    if (del) {
      if (confirm("Are you sure you want to DELETE booking " + del.dataset.delete + "? This cannot be undone.")) {
        fetch("/api/admin/bookings/" + encodeURIComponent(del.dataset.delete), { method: "DELETE" })
          .then(function (r) { if (!r.ok) { $("#count").textContent = "Could not delete. Try again."; return; } return load(); });
      }
      return true;
    }
    var ed = e.target.closest("button[data-edit]"), sv = e.target.closest("button[data-save]"), ce = e.target.closest("button[data-cancel-edit]");
    if (ed) { editing = ed.dataset.edit; render(); renderCal(); return true; }
    if (ce) { editing = ""; render(); renderCal(); return true; }
    if (sv) {
      var box = sv.closest(".editing"), body = {};
      box.querySelectorAll("[data-f]").forEach(function (el) { body[el.dataset.f] = el.value; });
      fetch("/api/admin/bookings/" + encodeURIComponent(sv.dataset.save), { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
        .then(function (r) { return r.json().then(function (j) { return { r: r, j: j }; }); })
        .then(function (x) {
          var m = box.querySelector(".edmsg");
          if (x.r.status === 409) { m.textContent = "That time clashes with another booking. Pick a different time."; return; }
          if (!x.r.ok) { m.textContent = (x.j && x.j.fields ? "Check: " + Object.keys(x.j.fields).join(", ") : "Could not save. Try again."); return; }
          editing = ""; return load();
        });
      return true;
    }
    return false;
  }
  $("#cal-day").addEventListener("click", onEditClick);
  $("#list").addEventListener("change", function (e) {
    var el = e.target, box = el.closest(".editing"); if (!box) return;
    var svcEl = box.querySelector('[data-f="service"]'), hrEl = box.querySelector('[data-f="hours"]'), stEl = box.querySelector('[data-f="start"]'), prEl = box.querySelector('[data-f="price"]');
    var s = services.filter(function (x) { return x.id === svcEl.value; })[0];
    if (!s) return;
    if (el === svcEl && s.slots) { stEl.value = s.slots[0][0]; hrEl.value = s.slots[0][1]; }
    if ((el === svcEl || el === hrEl) && s.rate !== undefined) prEl.value = s.rate ? s.rate * Number(hrEl.value) : 0;
  });
  $("#list").addEventListener("click", function (e) {
    if (onEditClick(e)) return;
    var b = e.target.closest("button[data-ref]"); if (!b) return;
    if (b.dataset.s === "cancelled" && !confirm("Are you sure you want to cancel booking " + b.dataset.ref + "?")) return;
    fetch("/api/admin/bookings/" + encodeURIComponent(b.dataset.ref), {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ status: b.dataset.s })
    }).then(function (r) {
      if (r.status === 409) { $("#count").textContent = "That time slot has since been booked by someone else, so this job cannot be un-cancelled."; return; }
      if (!r.ok) { $("#count").textContent = "Could not change the status. Try again."; return; }
      return load();
    });
  });
  $("#f-upcoming").addEventListener("click", function () { showAll = false; $("#f-upcoming").setAttribute("aria-pressed", "true"); $("#f-all").setAttribute("aria-pressed", "false"); render(); });
  $("#f-all").addEventListener("click", function () { showAll = true; $("#f-all").setAttribute("aria-pressed", "true"); $("#f-upcoming").setAttribute("aria-pressed", "false"); render(); });

  $("#c-add").addEventListener("click", function () {
    var d = $("#c-date").value; if (!d) { $("#c-date").focus(); return; }
    fetch("/api/admin/closed", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ date: d }) })
      .then(function () { $("#c-date").value = ""; return load(); });
  });
  $("#closed").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-open]"); if (!b) return;
    fetch("/api/admin/closed/" + encodeURIComponent(b.dataset.open), { method: "DELETE" }).then(load);
  });

  load();
  setInterval(function () { if (!document.hidden && !editing) load(); }, 30000);
})();
