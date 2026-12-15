// MAGLARD OS screens. Plain ES module, no build step; talks to the same server's JSON API.

const view = document.getElementById("view");

const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const money = (n) => (n == null ? "" : `₪${Number(n).toLocaleString("he-IL", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`);
const date = (d) => (d ? new Date(d).toLocaleDateString("he-IL") : "");
const today = () => new Date().toISOString().slice(0, 10);
// An apartment code that opens the apartment's card, where it can be completed.
const apt = (code, propertyId) =>
  propertyId ? `<a href="#/properties/${propertyId}">${esc(code || "—")}</a>` : esc(code || "—");
// The first and last day of a month given as YYYY-MM.
const monthStart = (m) => `${m}-01`;
const monthEnd = (m) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).toISOString().slice(0, 10);

const STATUS = {
  new: ["קריאה חדשה", "warn"],
  triage: ["בבירור ותיאום", "warn"],
  with_supplier: ["בטיפול ספק", ""],
  awaiting_resolution: ["ממתין לאישור פתרון", ""],
  closed: ["נסגרה", "good"],
};
const URGENCY = { emergency: ["חירום", "bad"], high: ["גבוהה", "warn"], normal: ["רגילה", ""], low: ["נמוכה", ""] };
const CATEGORY = {
  plumbing: "אינסטלציה",
  electricity: "חשמל",
  ac: "מיזוג אוויר",
  water_heater: "דוד ומים חמים",
  appliances: "מכשירי חשמל",
  carpentry: "נגרות ודלתות",
  locks: "מנעולים ומפתחות",
  paint: "צבע וטיח",
  pests: "הדברה",
  cleaning: "ניקיון",
  other: "אחר",
};
// Urgency is shown only when it is not the usual.
const urgencyPill = (u) => (u && u !== "normal" ? pill(URGENCY[u]) : "");
const options = (entries, selected) =>
  entries.map(([k, label]) => `<option value="${k}" ${k === selected ? "selected" : ""}>${esc(label)}</option>`).join("");
// Same list as the server (src/domain/contacts.ts).
const PAYMENT_TERMS = ["מיידי", "שוטף", "שוטף+15", "שוטף+30", "שוטף+45", "שוטף+60", "שוטף+90", "שוטף+120"];
const CHARGE = { client: "הלקוח", owner: "בעל הדירה", maglard: "מגלארד" };
const SYNC = { synced: ["סונכרן ל-Planfix", "good"], pending: ["ממתין לסנכרון", "warn"], failed: ["סנכרון נכשל", "bad"] };
const JOB = {
  "engagement.push": "קליטת דירה",
  "supplier_invoice.push": "חשבונית ספק",
  "service_request.sync": "קריאת שירות",
  "engagement.repush": "עדכון התקשרות",
  "property.repush": "עדכון דירה",
  "contact.push": "איש קשר",
};
// The state of a write to Planfix, in the words the sync screen uses.
const SYNC_STATE = {
  pending: ["ממתין", "warn"],
  running: ["בטיפול", "warn"],
  done: ["הצליח", "good"],
  succeeded: ["הצליח", "good"],
  failed: ["נכשל", "bad"],
  unknown: ["תוצאה לא ידועה", "bad"],
};
const OP_KIND = { create_task: "יצירת משימה", create_contact: "יצירת איש קשר" };
const OP_EVENT = {
  sent: "נשלח",
  succeeded: "Planfix אישר",
  failed: "נכשל בוודאות (לא בוצע)",
  unknown: "התשובה לא התקבלה",
  lease_expired: "התהליך נעצר באמצע",
  lookup: "חיפוש ב־Planfix",
  lookup_failed: "החיפוש נכשל",
  lookup_unavailable: "אין חיפוש מאומת לסוג הזה",
  matched: "נמצא ב־Planfix (אוטומטית)",
  decided_found: "סומן ידנית: נמצא ב־Planfix",
  decided_not_created: "סומן ידנית: לא נוצר, מותר לשלוח שוב",
  note: "הערה",
};
const FIELD_LABEL = {
  base_number: "מספר בסיס",
  address: "כתובת",
  owner: "בעל הדירה",
  client: "לקוח",
  apartment_code: "קוד דירה",
  starts_on: "תחילת התקשרות",
  ends_on: "סוף התקשרות",
  move_in_on: "תאריך כניסה",
  monthly_rent: "שכ״ד חודשי",
  status: "סטטוס",
};

// The signed-in user, with the permissions the server grants their role. The
// server enforces them; here they only decide what to show.
let me = null;
const allowed = (permission) => Boolean(me?.permissions.includes(permission));

const pill = ([text, tone]) => `<span class="pill ${tone}">${esc(text)}</span>`;

async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && url !== "/auth/login") {
    showLogin();
    throw new Error("נדרשת כניסה");
  }
  if (!res.ok) {
    const issue = data.issues?.[0];
    const err = new Error(issue ? `${issue.path.join(".")}: ${issue.message}` : data.error || `שגיאה ${res.status}`);
    // Each field's problem, for a form to show next to the field.
    err.issues = data.issues;
    throw err;
  }
  return data;
}

function toast(text) {
  const t = document.getElementById("toast");
  t.textContent = text;
  t.classList.add("show");
  setTimeout(() => t.classList.remove("show"), 2600);
}

// The client's approval covers the estimate when given for at least that amount.
const clientCovers = (r) => {
  const estimate = r.estimated_cost ?? r.approval_estimate;
  return Boolean(r.client_approved_at) && r.client_approved_amount != null && estimate != null && Number(r.client_approved_amount) >= Number(estimate);
};
const APPROVAL_METHOD = { email: "מייל", whatsapp: "וואטסאפ", phone: "טלפון", signed: "מסמך חתום", other: "אחר" };
// As the server lists them (src/domain/billing.ts).
const CREDIT_REASONS = ["טעות בחיוב", "יציאה מוקדמת", "זיכוי ספק שעובר ללקוח", "מחיקת הוצאה שלא תיגבה", "אחר"];
const REFUND_METHODS = ["העברה בנקאית", "צ׳ק", "מזומן", "כרטיס אשראי"];

// What the person should do next on a service request, and the button for it.
function nextStep(r) {
  switch (r.status) {
    case "new":
      return { text: "לבחור ספק ולקבוע על חשבון מי העבודה", action: "assign", label: "שיוך ספק" };
    case "triage": {
      const cost = r.approval?.status ?? (r.awaiting_approval ? "pending" : "none");
      if (r.charge_to === "client" && !clientCovers(r)) {
        return {
          text: r.client_approved_at
            ? "העלות מעל מה שהלקוח אישר: צריך אישור לקוח מחדש לפני שהספק מתחיל"
            : "העבודה על חשבון הלקוח: צריך את אישור הלקוח לפני שהספק מתחיל",
          action: "approve",
          label: "רישום אישור לקוח",
        };
      }
      if (cost === "pending") {
        return { text: "העלות מעל סף האישור: ממתין לאישור מנהל", action: "decide", label: "לתיבת האישורים" };
      }
      if (cost === "rejected") return { text: "המנהל דחה את העלות: לבחור ספק או הצעה אחרת", action: "assign", label: "שיוך מחדש" };
      return { text: "לבחור ספק", action: "assign", label: "שיוך ספק" };
    }
    case "with_supplier":
      return { text: "כשהספק סיים: לקלוט את החשבונית שלו", action: "invoice", label: "קליטת חשבונית ספק" };
    case "awaiting_resolution": {
      const inv = r.invoice;
      if (inv?.approval_state === "pending") {
        const c = inv.check;
        const missing = c.lines.filter((l) => l.startsWith("חסר:")).join(" · ") || "יש לבדוק שוב את החשבונית";
        const text = `החשבונית ממתינה לאישור חריגה: אין להמשיך לחיוב הלקוח ולא לסגור. ${missing}`;
        if (c.missing.includes("client")) return { text, action: "approve", label: "רישום אישור לקוח מחדש" };
        if (c.missing.includes("manager") && r.approval?.status === "pending") return { text, action: "decide", label: "לתיבת האישורים" };
        return { text, action: "review", label: "בדיקה מחדש" };
      }
      return { text: "לוודא מול הפונה שהתקלה נפתרה ולסגור", action: "close", label: "סגירת קריאה" };
    }
    default:
      return null;
  }
}

// ---------- dialogs ----------

// A field's problem in Hebrew, from the browser's own check.
function fieldProblem(el) {
  const v = el.validity;
  if (v.valid) return "";
  if (v.customError) return el.validationMessage;
  if (v.valueMissing) return el.type === "checkbox" ? "צריך לסמן" : el.tagName === "SELECT" ? "צריך לבחור" : "שדה חובה";
  if (v.typeMismatch) return el.type === "email" ? "כתובת אימייל לא תקינה" : "ערך לא תקין";
  if (v.rangeUnderflow) return `לא פחות מ־${el.min}`;
  if (v.rangeOverflow) return `לא יותר מ־${el.max}`;
  if (v.tooShort) return `לפחות ${el.minLength} תווים`;
  if (v.stepMismatch) return el.step === "1" ? "מספר שלם" : "עד שתי ספרות אחרי הנקודה";
  return "ערך לא תקין";
}

// Shows (or clears) a problem right under the field, tied to it for screen readers.
function markField(el, msg) {
  if (!el.id) el.id = `f-${Math.random().toString(36).slice(2, 9)}`;
  let span = document.getElementById(`${el.id}-err`);
  if (!span && msg) {
    span = document.createElement("span");
    span.className = "ferr";
    span.id = `${el.id}-err`;
    (el.closest("label") ?? el).append(span);
    el.setAttribute("aria-describedby", [el.getAttribute("aria-describedby"), span.id].filter(Boolean).join(" "));
  }
  if (span) span.textContent = msg;
  el.setAttribute("aria-invalid", msg ? "true" : "false");
}

// The fields of a form or step that are in use: not hidden inside it.
const controls = (root) =>
  [...root.querySelectorAll("input, select, textarea")].filter((el) => {
    if (el.type === "hidden" || el.disabled) return false;
    const h = el.closest("[hidden]");
    return !h || h === root || !root.contains(h);
  });

// Checks the fields in view; marks each problem and returns the first bad field.
function checkFields(root) {
  let first = null;
  for (const el of controls(root)) {
    const msg = fieldProblem(el);
    markField(el, msg);
    if (msg && !first) first = el;
  }
  return first;
}

// Marks the required fields with an asterisk, so they are known before sending.
function markRequired(root) {
  root.querySelectorAll("[required]").forEach((el) => {
    const label = el.closest("label");
    if (!label || label.querySelector(".req")) return;
    const req = document.createElement("span");
    req.className = "req";
    req.textContent = " *";
    req.setAttribute("aria-hidden", "true");
    const text = [...label.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
    if (text) text.after(req);
  });
}

// Forms with unsaved changes, so leaving the page warns first.
const dirtyForms = new Set();
window.addEventListener("beforeunload", (e) => {
  if (dirtyForms.size) e.preventDefault();
});

// A form in a dialog. `fields` is the HTML of the fields, or for a longer form
// a list of steps ({ title, html }), shown one at a time with "next" and
// "back"; `opts.summary(values)` adds a last step that shows what will be
// sent. Problems show next to their field, from the browser's check and from
// the server's answer. Closing with unsaved changes asks first.
function dialog(title, fields, onSubmit, submitLabel = "שמירה", opts = {}) {
  const d = document.createElement("dialog");
  const titleId = `dlg-${Math.random().toString(36).slice(2, 8)}`;
  const steps = Array.isArray(fields) ? [...fields] : [{ title: "", html: fields }];
  if (opts.summary) steps.push({ title: "סיכום לפני שליחה", html: `<div class="full summary-box" data-summary></div>`, summary: true });
  const many = steps.length > 1;
  d.setAttribute("aria-labelledby", titleId);
  d.innerHTML = `<form method="dialog" novalidate>
    <h3 id="${titleId}">${esc(title)}</h3>
    ${
      many
        ? `<ol class="steps" aria-label="שלבים">${steps
            .map((st, i) => `<li data-dot="${i}"><span>${i + 1}</span> ${esc(st.title)}</li>`)
            .join("")}</ol>`
        : ""
    }
    ${steps.map((st, i) => `<fieldset class="grid step" data-step="${i}" ${i ? "hidden" : ""}>${many ? `<legend class="sr">${esc(st.title)}</legend>` : ""}${st.html}</fieldset>`).join("")}
    <div class="err" role="alert"></div>
    <div class="confirm-leave" hidden role="alertdialog" aria-label="שינויים שלא נשמרו">יש שינויים שלא נשמרו. לצאת בלי לשמור?
      <button type="button" class="btn danger" data-leave>יציאה בלי שמירה</button><button type="button" class="btn" data-stay>חזרה לטופס</button></div>
    <div class="actions">
      ${many ? `<button type="button" class="btn" data-back hidden>הקודם</button><button type="button" class="btn primary" data-next>הבא</button>` : ""}
      <button class="btn primary" value="ok" ${many ? "hidden" : ""}>${esc(submitLabel)}</button>
      <button class="btn" value="cancel" formnovalidate>ביטול</button></div></form>`;
  document.body.append(d);
  const form = d.querySelector("form");
  markRequired(form);
  let at = 0;
  let dirty = false;
  let sent = false;
  const values = () => Object.fromEntries(new FormData(form));
  const show = (i) => {
    at = i;
    form.querySelectorAll("[data-step]").forEach((f) => (f.hidden = Number(f.dataset.step) !== i));
    form.querySelectorAll("[data-dot]").forEach((li) => {
      const n = Number(li.dataset.dot);
      li.className = n < i ? "done" : n === i ? "now" : "";
      if (n === i) li.setAttribute("aria-current", "step");
      else li.removeAttribute("aria-current");
    });
    if (many) {
      form.querySelector("[data-back]").hidden = i === 0;
      form.querySelector("[data-next]").hidden = i === steps.length - 1;
      form.querySelector("[value=ok]").hidden = i !== steps.length - 1;
    }
    if (steps[i].summary) form.querySelector("[data-summary]").innerHTML = opts.summary(values());
    form.querySelector(".err").textContent = "";
    (controls(form.querySelector(`[data-step="${i}"]`))[0] ?? form.querySelector(`[data-step="${i}"]`)).focus?.();
  };
  // Moving on checks the step in view; the server checks everything again.
  const stepOk = (i) => {
    const bad = checkFields(form.querySelector(`[data-step="${i}"]`));
    if (bad) {
      form.querySelector(".err").textContent = "יש שדות לתקן, מסומנים ליד השדה";
      bad.focus();
      return false;
    }
    return true;
  };
  form.querySelector("[data-next]")?.addEventListener("click", () => stepOk(at) && show(at + 1));
  form.querySelector("[data-back]")?.addEventListener("click", () => show(at - 1));
  form.addEventListener("input", (e) => {
    dirty = true;
    dirtyForms.add(form);
    if (e.target.getAttribute?.("aria-invalid") === "true") markField(e.target, fieldProblem(e.target));
  });
  // Enter in a field of an earlier step goes to the next step.
  form.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && many && at < steps.length - 1 && e.target.tagName !== "TEXTAREA") {
      e.preventDefault();
      form.querySelector("[data-next]").click();
    }
  });
  const leave = form.querySelector(".confirm-leave");
  const askLeave = () => {
    leave.hidden = false;
    leave.querySelector("[data-stay]").focus();
  };
  leave.querySelector("[data-leave]").onclick = () => {
    dirty = false;
    d.close();
  };
  leave.querySelector("[data-stay]").onclick = () => {
    leave.hidden = true;
    (controls(form.querySelector(`[data-step="${at}"]`))[0] ?? form).focus();
  };
  d.addEventListener("cancel", (e) => {
    if (dirty && !sent) {
      e.preventDefault();
      askLeave();
    }
  });
  form.addEventListener("submit", async (e) => {
    if (e.submitter?.value === "cancel") {
      if (dirty) {
        e.preventDefault();
        askLeave();
      }
      return;
    }
    e.preventDefault();
    for (let i = 0; i < steps.length; i++) {
      if (!checkFields(form.querySelector(`[data-step="${i}"]`))) continue;
      show(i);
      stepOk(i);
      return;
    }
    const btn = form.querySelector("[value=ok]");
    btn.disabled = true;
    btn.setAttribute("aria-busy", "true");
    form.querySelector(".err").textContent = "";
    try {
      await onSubmit(values());
      sent = true;
      dirty = false;
      d.close();
    } catch (err) {
      // A problem the server tied to a field shows next to it, on its step.
      const named = (err.issues || [])
        .map((i) => [form.querySelector(`[name="${(opts.fieldOf?.[i.path[0]] ?? i.path[0])}"]`), i.message])
        .filter(([el]) => el);
      named.forEach(([el, msg]) => markField(el, msg));
      if (named.length) {
        const stepOf = Number(named[0][0].closest("[data-step]").dataset.step);
        if (stepOf !== at) show(stepOf);
        named[0][0].focus();
        form.querySelector(".err").textContent = "יש שדות לתקן, מסומנים ליד השדה";
      } else form.querySelector(".err").textContent = err.message;
    } finally {
      btn.disabled = false;
      btn.removeAttribute("aria-busy");
    }
  });
  d.addEventListener("close", () => {
    dirtyForms.delete(form);
    d.remove();
  });
  d.showModal();
  if (many) show(0);
  return d;
}

const field = (name, label, attrs = "", full = false) =>
  `<label class="${full ? "full" : ""}">${esc(label)}<input name="${name}" ${attrs}></label>`;

// Picking the apartment a form acts on. Nothing is chosen until the user picks
// one (by code, address or client), unless the form was opened from that
// apartment. After a pick the full code, address and client are shown.
function apartmentPicker(list, preset) {
  const label = (e) => `${e.apartment_code} — ${e.address}${e.client_name ? ` — ${e.client_name}` : ""}`;
  const fixed = list.find((e) => e.id === preset);
  const html = fixed
    ? `<div class="full"><span class="sub">דירה</span><br><b>${esc(label(fixed))}</b><input type="hidden" name="engagementId" value="${fixed.id}"></div>`
    : `<label class="full">דירה<input name="apartment" list="dl-apartment" required autocomplete="off" placeholder="בחר דירה: הקלד קוד, כתובת או לקוח">
        <datalist id="dl-apartment">${list.map((e) => `<option value="${esc(label(e))}">`).join("")}</datalist></label>
       <input type="hidden" name="engagementId" value=""><p class="full sub" id="apartment-picked"></p>`;
  return {
    html,
    wire(d) {
      const input = d.querySelector("input[name=apartment]");
      if (!input) return;
      input.addEventListener("input", () => {
        const match = list.find((e) => label(e) === input.value.trim());
        input.setCustomValidity(match || !input.value ? "" : "צריך לבחור דירה מהרשימה");
        d.querySelector("input[name=engagementId]").value = match?.id ?? "";
        d.querySelector("#apartment-picked").textContent = match
          ? `נבחרה דירה ${match.apartment_code} · ${match.address} · לקוח: ${match.client_name ?? "—"}`
          : input.value ? "יש לבחור דירה מהרשימה" : "";
      });
    },
    // The chosen engagement id, or an error the form shows.
    value(v) {
      if (!v.engagementId) throw new Error("צריך לבחור דירה מהרשימה");
      return v.engagementId;
    },
  };
}

// A contact field: pick an existing name from the list, or type a new one.
async function contactField(name, label, kind) {
  const list = await api("GET", `/contacts?kind=${kind}`);
  const id = `dl-${name}`;
  return {
    html: `<label>${esc(label)}<input name="${name}" list="${id}" required autocomplete="off">
      <datalist id="${id}">${list.map((c) => `<option value="${esc(c.name)}">`).join("")}</datalist></label>`,
    resolve: (value) => {
      const match = list.find((c) => c.name === value.trim());
      return match ? { id: match.id } : { name: value.trim() };
    },
  };
}

async function intakeDialog() {
  const owner = await contactField("owner", "בעל הדירה", "owner");
  const client = await contactField("client", "לקוח (תאגיד)", "client");
  const known = (c, value) => (c.resolve(value).id ? "קיים במערכת" : "ייפתח כרטיס חדש");
  const d = dialog(
    "קליטת דירה חדשה",
    [
      {
        title: "הדירה",
        html:
          field("baseNumber", "מספר בסיס דירה", 'type="number" required min="1" step="1"') +
          (allowed("amounts.view") ? field("monthlyRent", "שכר דירה חודשי", 'type="number" required min="0" step="0.01"') : "") +
          field("address", "כתובת מלאה", "required", true),
      },
      { title: "בעלים ולקוח", html: owner.html + client.html },
      {
        title: "תקופה",
        html:
          field("startsOn", "תחילת התקשרות", 'type="date" required') +
          field("endsOn", "סיום התקשרות", 'type="date" required') +
          field("moveInOn", "תאריך כניסה", 'type="date" required'),
      },
    ],
    async (v) => {
      await api("POST", "/intakes", {
        baseNumber: Number(v.baseNumber),
        address: v.address,
        owner: owner.resolve(v.owner),
        client: client.resolve(v.client),
        startsOn: v.startsOn,
        endsOn: v.endsOn,
        moveInOn: v.moveInOn,
        monthlyRent: Number(v.monthlyRent ?? 0),
      });
      toast(SAVED_NOT_SYNCED);
      route();
    },
    "קליטה",
    {
      summary: (v) => summaryList([
        ["דירה", `${v.baseNumber} · ${v.address}`],
        ...(allowed("amounts.view") ? [["שכר דירה חודשי", money(v.monthlyRent)]] : []),
        ["בעל הדירה", `${v.owner} (${known(owner, v.owner)})`],
        ["לקוח", `${v.client} (${known(client, v.client)})`],
        ["תקופה", `${date(v.startsOn)} עד ${date(v.endsOn)} · כניסה ${date(v.moveInOn)}`],
      ]),
    },
  );
  // The end of the engagement comes after its start.
  const [startsOn, endsOn] = ["startsOn", "endsOn"].map((n) => d.querySelector(`[name=${n}]`));
  const order = () => endsOn.setCustomValidity(startsOn.value && endsOn.value && endsOn.value <= startsOn.value ? "הסיום צריך להיות אחרי ההתחלה" : "");
  startsOn.addEventListener("input", order);
  endsOn.addEventListener("input", order);
}

// What a form will send, for its last step. Values are shown as text.
const summaryList = (rows) =>
  `<p class="sub">כך זה יישמר. אפשר לחזור לשלב קודם ולתקן.</p><dl class="summary">${rows
    .map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v || "—")}</dd>`)
    .join("")}</dl>`;

// After a save: saved here, and on its way to Planfix. Success in Planfix is
// shown only once Planfix confirmed it, on the record itself.
const SAVED_NOT_SYNCED = "נשמר במערכת. השליחה ל־Planfix ממתינה, והמצב שלה מוצג ברשומה.";

// Opened from an apartment, the request is on it; from a client card, the
// list holds that client's apartments only.
async function newRequestDialog(engagementId, clientId) {
  const all = await api("GET", "/engagements");
  const engagements = clientId ? all.filter((e) => e.client_id === clientId) : all;
  if (!engagements.length) return toast("קודם צריך לקלוט דירה");
  const apartment = apartmentPicker(engagements, engagementId);
  const d = dialog(
    "פתיחת קריאת שירות",
    [
      { title: "דירה", html: apartment.html },
      {
        title: "התקלה",
        html:
          field("subject", "נושא התקלה", "required", true) +
          `<label>סוג תקלה<select name="category">${options(Object.entries(CATEGORY), "other")}</select></label>` +
          `<label>דחיפות<select name="urgency">${options(Object.entries(URGENCY).map(([k, [l]]) => [k, l]), "normal")}</select></label>` +
          field("reportedBy", "מי דיווח (דייר, בעלים וכו׳)", "required") +
          `<label class="full">פירוט<textarea name="description" rows="3"></textarea></label>`,
      },
    ],
    async (v) => {
      const { apartment: _, ...rest } = v;
      const { id } = await api("POST", "/service-requests", { ...rest, engagementId: apartment.value(v), description: v.description || undefined });
      toast(`הקריאה נפתחה. ${SAVED_NOT_SYNCED}`);
      location.hash = `#/requests/${id}`;
    },
    "פתיחה",
    {
      fieldOf: { engagementId: "apartment" },
      summary: (v) => {
        const e = engagements.find((x) => x.id === v.engagementId);
        return summaryList([
          ["דירה", e ? `${e.apartment_code} · ${e.address} · ${e.client_name}` : ""],
          ["נושא", v.subject],
          ["סוג ודחיפות", `${CATEGORY[v.category]} · ${URGENCY[v.urgency][0]}`],
          ["דיווח", v.reportedBy],
          ["פירוט", v.description],
        ]);
      },
    },
  );
  apartment.wire(d);
}

async function stepDialog(r, action) {
  const base = `/service-requests/${r.id}`;
  const done = (msg) => {
    toast(msg);
    route();
  };
  if (action === "decide") {
    location.hash = "#/approvals";
  } else if (action === "assign") {
    const [supplier, { approvalThreshold }] = await Promise.all([
      contactField("supplier", "ספק מטפל", "supplier"),
      api("GET", "/settings"),
    ]);
    const d = dialog(
      "שיוך ספק",
      supplier.html +
        `<label>על חשבון מי<select name="chargeTo" required>
          <option value="client">הלקוח</option><option value="owner">בעל הדירה</option><option value="maglard">מגלארד</option>
        </select></label>` +
        field("estimatedCost", "עלות משוערת כולל מע״מ", 'type="number" required min="0" step="0.01"') +
        `<label class="full" id="reason-box" hidden>מעל סף האישור (${money(approvalThreshold)}): למה החריגה נחוצה?
          <textarea name="reason" rows="2"></textarea></label>`,
      async (v) => {
        const res = await api("POST", `${base}/assign`, {
          supplier: supplier.resolve(v.supplier),
          chargeTo: v.chargeTo,
          estimatedCost: Number(v.estimatedCost),
          reason: v.reason?.trim() || undefined,
        });
        done(
          res.approval === "pending"
            ? "נשמר. ממתין לאישור מנהל על החריגה."
            : res.status === "triage"
              ? "נשמר. ממתין לאישור הלקוח."
              : "הקריאה עברה לספק",
        );
      },
    );
    const cost = d.querySelector('[name="estimatedCost"]');
    const box = d.querySelector("#reason-box");
    cost.addEventListener("input", () => {
      const over = Number(cost.value) > approvalThreshold;
      box.hidden = !over;
      box.querySelector("textarea").required = over;
    });
  } else if (action === "approve") {
    dialog(
      "אישור לקוח לעבודה לחיוב",
      `<label>איך הלקוח אישר<select name="method">${options(Object.entries(APPROVAL_METHOD), "email")}</select></label>` +
        field("approverName", "מי אישר אצל הלקוח", 'required placeholder="שם ותפקיד"') +
        field(
          "amount",
          "הלקוח אישר עד סכום (₪, כולל מע״מ)",
          `type="number" min="0.01" step="0.01" required ${
            r.invoice?.check?.clientAmount != null ? `value="${r.invoice.check.clientAmount}"` : r.estimated_cost == null ? "" : `value="${r.estimated_cost}"`
          }`,
        ) +
        field("reference", "אסמכתה (מייל, הודעה, מסמך)", "required", true) +
        `<p class="full sub">אישור מנהל לחריגה אינו מחליף את אישור הלקוח. אם העלות תעלה מעל הסכום שאושר, יידרש אישור לקוח מחדש.</p>`,
      async (v) => {
        if (!v.approverName.trim()) throw new Error("צריך לרשום מי אישר אצל הלקוח");
        if (!(Number(v.amount) > 0)) throw new Error("צריך לרשום את הסכום שהלקוח אישר, כולל מע״מ");
        if (!v.reference.trim()) throw new Error("צריך אסמכתה: מייל, הודעה או מסמך");
        const res = await api("POST", `${base}/client-approval`, { reference: v.reference, method: v.method, approverName: v.approverName, amount: Number(v.amount) });
        done(
          res.unchanged
            ? "האישור הזה כבר רשום"
            : res.invoice?.state === "approved"
              ? "אישור הלקוח נרשם. החשבונית אושרה להמשך חיוב"
              : res.invoice?.state === "pending"
                ? "אישור הלקוח נרשם. החשבונית עדיין ממתינה לאישור חריגה"
                : "אישור הלקוח נרשם",
        );
      },
    );
  } else if (action === "invoice") {
    dialog(
      "קליטת חשבונית ספק",
      field("invoiceNumber", "מספר חשבונית", "required") +
        field("invoiceDate", "תאריך חשבונית", `type="date" required value="${today()}"`) +
        field("amountNet", "סכום לפני מע״מ", 'type="number" required min="0" step="0.01"') +
        field("amountVat", "מע״מ", 'type="number" required min="0" step="0.01"'),
      async (v) => {
        const net = Number(v.amountNet);
        const vat = Number(v.amountVat);
        const res = await api("POST", `${base}/invoice`, {
          invoiceNumber: v.invoiceNumber,
          invoiceDate: v.invoiceDate,
          amountNet: net,
          amountVat: vat,
          amountTotal: Math.round((net + vat) * 100) / 100,
        });
        done(
          res.approval === "pending"
            ? "החשבונית נשמרה וממתינה לאישור חריגה: הסכום מעל האישורים שניתנו"
            : "החשבונית נקלטה ונשלחת ל-Planfix",
        );
      },
    );
  } else if (action === "review") {
    const rejected = r.invoice?.check?.lines.some((l) => l.includes("המנהל דחה"));
    dialog(
      "בדיקה מחדש של החשבונית",
      `<p class="full">החשבונית תיבדק שוב מול האישורים ומול כרטיס הלקוח.${rejected ? " המנהל דחה את הבקשה הקודמת: כדי לבקש שוב צריך לנמק." : ""}</p>` +
        (rejected ? `<label class="full">נימוק לבקשה החוזרת<textarea name="reason" rows="2" required></textarea></label>` : ""),
      async (v) => {
        const res = await api("POST", `${base}/invoice-review`, { reason: v.reason?.trim() || undefined });
        done(res.state === "approved" ? "החשבונית אושרה להמשך חיוב" : res.asked ? "נשלחה בקשה לאישור מנהל" : "החשבונית עדיין ממתינה לאישור חריגה");
      },
      "בדיקה",
    );
  } else if (action === "close") {
    dialog("סגירת קריאה", `<p class="full">לסגור את הקריאה "${esc(r.subject)}"?</p>`, async () => {
      await api("POST", `${base}/close`);
      done("הקריאה נסגרה");
    }, "סגירה");
  }
}

// ---------- moving between screens ----------

// The screens visited in this tab, so a card can lead back to where the
// person came from (a client, a property, a filtered list) and not only to
// the full list. Kept per tab; a private window simply starts empty.
function readTrail() {
  try {
    return JSON.parse(sessionStorage.getItem("trail")) || [];
  } catch {
    return [];
  }
}
function saveTrail(t) {
  try {
    sessionStorage.setItem("trail", JSON.stringify(t.slice(-10)));
  } catch {
    // no storage: the back link falls back to the full list
  }
}
function noteTrail(hash, title) {
  let t = readTrail();
  const i = t.findIndex((x) => x.hash === hash);
  if (i >= 0) t = t.slice(0, i);
  t.push({ hash, title });
  saveTrail(t);
}
const sectionOf = (hash) => hash.replace(/^#\/?/, "").split(/[/?]/)[0];

// "Back to" the screen the person came from, or to the full list.
function backLink(section, label) {
  const here = location.hash;
  const prev = readTrail().filter((x) => x.hash !== here).at(-1);
  return prev && prev.hash !== `#/${section}`
    ? `<p><a class="back" href="${esc(prev.hash)}">→ חזרה ל${esc(prev.title)}</a> · <a href="${esc(listHash(section))}">${esc(label)}</a></p>`
    : `<p><a class="back" href="${esc(listHash(section))}">→ ${esc(label)}</a></p>`;
}

// The list as last filtered, so going back keeps the search and filters.
function listHash(section) {
  try {
    return sessionStorage.getItem(`list:${section}`) || `#/${section}`;
  } catch {
    return `#/${section}`;
  }
}

// Fills a filter form from the address, and writes it back on each change,
// so the browser's back button and the back links return to the same view.
function keepFilters(form, section, keep = []) {
  const params = new URLSearchParams(location.hash.split("?")[1] || "");
  for (const el of form.elements) {
    if (!el.name || !params.has(el.name)) continue;
    if (el.type === "checkbox") el.checked = params.get(el.name) === el.value;
    else el.value = params.get(el.name);
  }
  const write = () => {
    const next = new URLSearchParams();
    for (const k of keep) if (params.has(k)) next.set(k, params.get(k));
    for (const [k, v] of new FormData(form)) if (v) next.set(k, v);
    const hash = `#/${section}${next.toString() ? `?${next}` : ""}`;
    history.replaceState(null, "", hash);
    try {
      sessionStorage.setItem(`list:${section}`, hash);
    } catch {
      // ignore
    }
    const t = readTrail();
    if (t.length && sectionOf(t.at(-1).hash) === section && !t.at(-1).hash.slice(2).includes("/")) {
      t[t.length - 1].hash = hash;
      saveTrail(t);
    }
  };
  form.addEventListener("input", write);
  form.addEventListener("change", write);
  form.addEventListener("reset", () => setTimeout(write));
  write();
}

// ---------- views ----------

// A number on the work center that opens the list it was counted from.
const kpi = (n, label, href, tone = "") =>
  `<a class="kpi ${tone}" href="${href}"><b>${n}</b><span>${esc(label)}</span></a>`;

function taskCard(t) {
  return `<div class="card"><div class="grow"><b><a href="#/tasks/${t.id}">${esc(t.title)}</a></b>
    ${t.urgent ? pill(["דחוף", "bad"]) : ""} ${t.overdue ? pill(["באיחור", "bad"]) : ""}<br>
    <small>${t.due_on ? `עד ${date(t.due_on)}` : "ללא מועד"}${t.apartment_code ? ` · דירה ${esc(t.apartment_code)}` : ""}</small></div>
    <a class="btn" href="#/tasks/${t.id}">פתיחה</a></div>`;
}

async function workCenterView() {
  const w = await api("GET", "/work-center");
  const c = w.counts;
  const hour = new Date().getHours();
  const hello = hour < 12 ? "בוקר טוב" : hour < 18 ? "צהריים טובים" : "ערב טוב";
  const requests = w.requests.map(requestCard);
  view.innerHTML = `
    <div class="head"><div><h1>${hello}, ${esc(me.name)}</h1>
    <p class="sub">מה עליך לעשות, מה דחוף, ומה מחכה למישהו אחר.</p></div>
    <div class="actions" style="margin:0">
      <button class="btn primary" id="new-task">משימה חדשה</button>
      ${allowed("requests.manage") ? `<button class="btn" id="new-req">קריאת שירות</button>` : ""}
    </div></div>
    ${welcomeCard()}
    ${exceptionsCard(w)}
    <div class="kpis">
      ${kpi(c.my_today, "המשימות שלי להיום", "#/tasks?filter=mine")}
      ${kpi(c.my_overdue, "באיחור", "#/tasks?filter=overdue", c.my_overdue ? "bad" : "")}
      ${kpi(c.my_urgent, "דחופות", "#/tasks?filter=urgent", c.my_urgent ? "bad" : "")}
      ${allowed("requests.view") && c.emergencies ? kpi(c.emergencies, "קריאות חירום פתוחות", "#/requests", "bad") : ""}
      ${allowed("approvals.decide") ? kpi(c.pending_approvals, "חריגות לאישורך", "#/approvals", c.pending_approvals ? "warn" : "") : ""}
      ${allowed("sync.resolve") && c.planfix_conflicts ? kpi(c.planfix_conflicts, "התנגשויות מול Planfix", "#/sync", "warn") : ""}
      ${allowed("requests.view") ? kpi(c.awaiting_client, "ממתינות לאישור לקוח", "#/requests") : ""}
      ${allowed("requests.view") ? kpi(c.open_requests, "קריאות שירות פתוחות", "#/requests") : ""}
    </div>
    <h2>המשימות שלי לפי מועד</h2>
    ${myTasksByDue(w.myTasks)}
    ${
      w.myRequests?.length
        ? `<h2>קריאות שפתחתי ועדיין פתוחות</h2>${w.myRequests.map(requestCard).join("")}
           <p class="sub"><a href="#/requests?mine=1">לכל הקריאות שפתחתי</a></p>`
        : ""
    }
    ${
      w.syncFailures.length
        ? `<h2>כשלי סנכרון</h2>${w.syncFailures
            .map(
              (f) => `<div class="card"><div class="grow"><b>${esc(JOB[f.job_type] || f.job_type)}</b><br>
              <small>${esc(f.last_error)}</small></div><a class="btn" href="#/sync">לטיפול</a></div>`,
            )
            .join("")}`
        : ""
    }
    ${allowed("requests.view") ? `<h2>קריאות שמחכות לפעולה</h2>${requests.length ? requests.join("") : `<div class="empty">אין קריאות פתוחות. קריאה חדשה נפתחת מכרטיס הדירה או מ"קריאות שירות".</div>`}
      ${c.open_requests > requests.length ? `<p class="sub">מוצגות ${requests.length} הדחופות מתוך ${c.open_requests} קריאות פתוחות. <a href="#/requests">לכל הקריאות</a></p>` : ""}` : ""}
    ${w.workload ? teamSection(w) : ""}
    ${w.company ? companySection(w.company) : ""}`;
  wireWelcome();
  view.querySelector("#new-task").onclick = () => newTaskDialog();
  view.querySelector("#new-req")?.addEventListener("click", () => newRequestDialog());
}

// A request with its next action, as the work center lists it.
function requestCard(r) {
  const n = nextStep(r);
  return `<div class="card"><div class="grow"><b><a href="#/requests/${r.id}">${esc(r.subject)}</a></b> ${pill(STATUS[r.status])} ${urgencyPill(r.urgency)}<br>
    <small>${esc(r.apartment_code)} · ${esc(r.address)} · נפתחה ${date(r.created_at)}</small><br><span class="next-text">הבא: ${esc(n.text)}</span></div>
    <a class="btn primary" href="#/requests/${r.id}" aria-label="${esc(`${n.label}: ${r.subject}`)}">${esc(n.label)}</a></div>`;
}

// What needs this person now: overdue tasks, emergencies, own requests that wait.
function exceptionsCard(w) {
  const c = w.counts;
  const blocked = (w.myRequests || []).filter((r) => r.awaiting_approval || (r.status === "triage" && r.charge_to === "client" && !clientCovers(r)));
  const items = [
    c.my_overdue ? `<a href="#/tasks?filter=overdue">${c.my_overdue} משימות שלך באיחור</a>` : "",
    allowed("requests.view") && c.emergencies ? `<a href="#/requests?urgency=emergency">${c.emergencies} קריאות חירום פתוחות</a>` : "",
    blocked.length ? `<a href="#/requests?mine=1">${blocked.length} קריאות שפתחת ממתינות לאישור</a>` : "",
    allowed("approvals.decide") && c.pending_approvals ? `<a href="#/approvals">${c.pending_approvals} חריגות ממתינות לאישורך</a>` : "",
  ].filter(Boolean);
  return items.length
    ? `<div class="exceptions" role="region" aria-label="דורש טיפול"><b>דורש טיפול:</b><ul>${items.map((i) => `<li>${i}</li>`).join("")}</ul></div>`
    : `<div class="notice">אין חריגות: אין משימות באיחור ואין קריאות שלך שממתינות.</div>`;
}

// The person's open tasks by when they are due.
function myTasksByDue(tasks) {
  if (!tasks.length) return `<div class="empty">אין לך משימות פתוחות. משימה חדשה נפתחת בכפתור "משימה חדשה".</div>`;
  const t0 = today();
  const week = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const due = (t) => String(t.due_on || "").slice(0, 10);
  const groups = [
    ["באיחור", tasks.filter((t) => t.overdue)],
    ["היום", tasks.filter((t) => !t.overdue && due(t) === t0)],
    ["השבוע", tasks.filter((t) => due(t) > t0 && due(t) <= week)],
    ["בהמשך או בלי מועד", tasks.filter((t) => !due(t) || due(t) > week)],
  ].filter(([, list]) => list.length);
  return groups.map(([label, list]) => `<h3 class="group">${esc(label)} <small>(${list.length})</small></h3>${list.map(taskCard).join("")}`).join("");
}

// Department manager and up: who carries what, what holds work up, and what has not moved.
function teamSection(w) {
  const pct = (u) => (u.done_30d ? `${Math.round((100 * u.on_time_30d) / u.done_30d)}%` : "—");
  const b = w.blockers || {};
  const tone = (n) => (n ? "warn" : "");
  return `<h2>עומסים וחסמים${me.scopeMode === "scoped" ? " בתחום שלך" : ""}</h2>
    <div class="kpis">
      ${kpi(b.awaiting_manager ?? 0, "ממתינות לאישור מנהל", "#/requests?state=awaiting_manager", tone(b.awaiting_manager))}
      ${kpi(b.awaiting_client ?? 0, "ממתינות לאישור לקוח", "#/requests?state=awaiting_client", tone(b.awaiting_client))}
      ${kpi(b.invoice_pending ?? 0, "חשבוניות ממתינות לאישור חריגה", "#/requests?state=invoice_pending", tone(b.invoice_pending))}
      ${kpi(b.unassigned ?? 0, "חדשות בלי ספק יותר מיום", "#/requests?state=unassigned", tone(b.unassigned))}
      ${kpi(b.stuck ?? 0, "קריאות שלא זזו 3 ימים", "#/requests?state=stuck", tone(b.stuck))}
      ${kpi(b.overdue_tasks ?? 0, "משימות צוות באיחור", "#/tasks?filter=overdue", b.overdue_tasks ? "bad" : "")}
    </div>
    <h2>הצוות</h2>
    <div class="wrap"><table class="table"><thead><tr><th>עובד</th><th>משימות פתוחות</th><th>באיחור</th><th>הושלמו ב-30 יום</th><th>בזמן</th></tr></thead><tbody>${w.workload
      .map(
        (u) => `<tr><td>${esc(u.name)}</td><td>${u.open}</td><td>${u.overdue ? pill([String(u.overdue), "bad"]) : "0"}</td>
        <td>${u.done_30d}</td><td>${pct(u)}</td></tr>`,
      )
      .join("")}</tbody></table></div>
    <h2>קריאות תקועות (לא זזו 3 ימים)</h2>
    ${
      w.stuck.length
        ? w.stuck
            .map(
              (r) => `<div class="card"><div class="grow"><b>${esc(r.subject)}</b> ${pill(STATUS[r.status])}<br>
              <small>דירה ${esc(r.apartment_code)} · שינוי אחרון ${date(r.last_move)}</small></div>
              <a class="btn" href="#/requests/${r.id}">פתיחה</a></div>`,
            )
            .join("")
        : `<div class="empty">אין קריאות תקועות</div>`
    }`;
}

// Management: the company at a glance.
function companySection(co) {
  return `<h2>החברה</h2>
    <div class="kpis">
      ${kpi(co.active_properties, "דירות בהתקשרות בתוקף", "#/apartments")}
      ${kpi(co.active_clients, "לקוחות פעילים", "#/clients")}
      ${kpi(co.ending.length, "חוזים שמסתיימים ב-90 יום", "#/apartments", co.ending.length ? "warn" : "")}
    </div>
    ${
      co.ending.length
        ? `<div class="wrap"><table class="table"><thead><tr><th>דירה</th><th>כתובת</th><th>לקוח</th><th>מסתיים</th></tr></thead><tbody>${co.ending
            .map(
              (e) => `<tr><td>${esc(e.apartment_code)}</td><td><a href="#/properties/${e.property_id}">${esc(e.address)}</a></td>
              <td>${esc(e.client_name)}</td><td>${date(e.ends_on)}</td></tr>`,
            )
            .join("")}</tbody></table></div>`
        : ""
    }`;
}

// ---------- tasks ----------

const TASK_STATUS = { open: ["פתוחה", "warn"], in_progress: ["בטיפול", ""], done: ["הושלמה", "good"] };

async function newTaskDialog(prefill = {}) {
  const team = await api("GET", "/team");
  const assignees = team
    .map((u) => `<option value="${u.id}" ${u.id === me.id ? "selected" : ""}>${esc(u.name)}${u.id === me.id ? " (אני)" : ""}</option>`)
    .join("");
  dialog(
    "משימה חדשה",
    field("title", "מה צריך לעשות", "required", true) +
      `<label>אחראי<select name="assigneeId">${assignees}</select></label>` +
      field("dueOn", "עד מתי", 'type="date"') +
      `<label class="full">פירוט<textarea name="description" rows="3"></textarea></label>` +
      `<label style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" name="urgent" value="1"> דחוף</label>`,
    async (v) => {
      const { id } = await api("POST", "/tasks", {
        title: v.title,
        assigneeId: v.assigneeId,
        dueOn: v.dueOn || undefined,
        description: v.description || undefined,
        urgent: v.urgent === "1",
        ...prefill,
      });
      toast("המשימה נוצרה");
      location.hash = `#/tasks/${id}`;
    },
    "יצירה",
  );
}

async function tasksView(params) {
  const filter = params.get("filter") || "mine";
  const rows = await api("GET", `/tasks?filter=${encodeURIComponent(filter)}`);
  const tabs = [
    ["mine", "שלי"],
    ["overdue", "באיחור"],
    ["urgent", "דחופות"],
    ...(allowed("tasks.manage_all") ? [["all", "של כולם"]] : []),
    ["done", "הושלמו"],
  ];
  view.innerHTML = `
    <div class="head"><div><h1>משימות</h1><p class="sub">${
      allowed("tasks.manage_all") ? "המשימות שלך ושל הצוות." : "המשימות שלך."
    }</p></div><button class="btn primary" id="add">משימה חדשה</button></div>
    <div class="tabs">${tabs
      .map(([k, label]) => `<a class="btn ${k === filter ? "primary" : ""}" href="#/tasks?filter=${k}">${label}</a>`)
      .join("")}</div>
    ${
      rows.length
        ? `<div class="wrap"><table class="table"><thead><tr><th>משימה</th><th>אחראי</th><th>עד</th><th>סטטוס</th><th>דירה</th></tr></thead><tbody>${rows
            .map(
              (t) => `<tr class="click" data-href="#/tasks/${t.id}" tabindex="0"><td>${esc(t.title)} ${t.urgent ? pill(["דחוף", "bad"]) : ""}</td>
              <td>${esc(t.assignee_name)}</td><td>${t.due_on ? date(t.due_on) : "—"} ${t.overdue ? pill(["באיחור", "bad"]) : ""}</td>
              <td>${pill(TASK_STATUS[t.status])}</td><td>${t.apartment_code ? apt(t.apartment_code, t.property_id) : ""}</td></tr>`,
            )
            .join("")}</tbody></table></div>`
        : `<div class="empty">אין משימות כאן</div>`
    }`;
  view.querySelector("#add").onclick = () => newTaskDialog();
  clickableRows();
  selectable(view.querySelector(".wrap"), rows, { file: "משימות", name: (r) => r.title });
}

async function taskView(id) {
  const t = await api("GET", `/tasks/${id}`);
  const team = await api("GET", "/team");
  const next = { open: ["in_progress", "התחלת טיפול"], in_progress: ["done", "סימון כהושלמה"], done: ["open", "פתיחה מחדש"] }[t.status];
  view.innerHTML = `
    ${backLink("tasks", "כל המשימות")}
    <h1>${esc(t.title)}</h1>
    <p class="sub">${pill(TASK_STATUS[t.status])} ${t.urgent ? pill(["דחוף", "bad"]) : ""} ${t.overdue ? pill(["באיחור", "bad"]) : ""}</p>
    <div class="next"><div class="grow" style="flex:1">אחראי: <b>${esc(t.assignee_name)}</b> · ${t.due_on ? `עד ${date(t.due_on)}` : "ללא מועד"}
      ${t.apartment_code ? ` · <a href="#/properties/${t.property_id}">דירה ${esc(t.apartment_code)}</a>` : ""}
      ${t.service_request_id ? ` · <a href="#/requests/${t.service_request_id}">הקריאה</a>` : ""}</div>
      <button class="btn primary" id="advance">${next[1]}</button></div>
    ${t.description ? `<p>${esc(t.description)}</p>` : ""}
    <div class="facts">
      <div><span>העברה לאחראי אחר</span><select id="assignee">${team
        .map((u) => `<option value="${u.id}" ${u.id === t.assignee_id ? "selected" : ""}>${esc(u.name)}</option>`)
        .join("")}</select></div>
      <div><span>מועד יעד</span><input type="date" id="due" value="${t.due_on || ""}"></div>
    </div>
    ${await filesSection("task", t.id, true)}
    <h2>הערות והיסטוריה</h2>
    <ul class="timeline">${t.notes
      .map(
        (n) => `<li>${n.system ? `<small>${esc(n.body)}</small>` : esc(n.body)}
        <small> · ${esc(n.user_name || "")} · ${new Date(n.created_at).toLocaleString("he-IL")}</small></li>`,
      )
      .join("")}</ul>
    <form id="note" class="card" style="margin-top:12px"><input name="body" class="grow" placeholder="הערה פנימית" required>
      <button class="btn">הוספה</button></form>`;
  const change = async (body, msg) => {
    try {
      await api("POST", `/tasks/${id}`, body);
      toast(msg);
    } catch (err) {
      toast(err.message);
    }
    route();
  };
  wireFiles();
  view.querySelector("#advance").onclick = () => change({ status: next[0] }, "עודכן");
  view.querySelector("#assignee").onchange = (e) => change({ assigneeId: e.target.value }, "המשימה הועברה");
  view.querySelector("#due").onchange = (e) => change({ dueOn: e.target.value || null }, "המועד עודכן");
  view.querySelector("#note").onsubmit = async (e) => {
    e.preventDefault();
    const body = new FormData(e.target).get("body");
    if (!String(body).trim()) return;
    try {
      await api("POST", `/tasks/${id}/notes`, { body });
    } catch (err) {
      return toast(err.message);
    }
    route();
  };
}

// The engagement's contract against today: in force, ended or not started.
const contractState = (e) => {
  const now = today();
  const from = String(e.starts_on).slice(0, 10);
  const to = String(e.ends_on).slice(0, 10);
  return to < now ? "ended" : from > now ? "future" : "active";
};
const CONTRACT = { active: ["חוזה בתוקף", "good"], ended: ["חוזה הסתיים", ""], future: ["חוזה עתידי", "warn"] };
const cityOf = (address) => (address || "").split(",").at(-1).trim();

async function apartmentsView(params) {
  const archived = params.get("archived") === "1";
  const rows = await api("GET", `/engagements${archived ? "?archived=1" : ""}`);
  const clients = [...new Map(rows.map((e) => [e.client_id, e.client_name])).entries()].sort((a, b) => a[1].localeCompare(b[1], "he"));
  const cities = [...new Set(rows.map((e) => cityOf(e.address)).filter(Boolean))].sort((a, b) => a.localeCompare(b, "he"));
  view.innerHTML = `
    <div class="head"><div><h1>דירות</h1><p class="sub">דירות בהתקשרות, מצב החוזה וסטטוס הסנכרון ל-Planfix.</p></div>
    ${allowed("apartments.create") ? `<button class="btn primary" id="add">קליטת דירה</button>` : ""}</div>
    ${archiveTabs("apartments", archived)}
    ${
      rows.length
        ? `<form class="filters" id="filters">
            <input name="q" type="search" placeholder="קוד, כתובת או בעל דירה" aria-label="חיפוש בדירות">
            <select name="client" aria-label="לקוח"><option value="">כל הלקוחות</option>${clients.map(([id, name]) => `<option value="${id}">${esc(name)}</option>`).join("")}</select>
            <select name="city" aria-label="עיר"><option value="">כל הערים</option>${cities.map((c) => `<option>${esc(c)}</option>`).join("")}</select>
            <select name="state" aria-label="מצב חוזה"><option value="">כל מצבי החוזה</option>${Object.entries(CONTRACT).map(([k, [l]]) => `<option value="${k}">${l}</option>`).join("")}</select>
            <select name="ends" aria-label="סיום חוזה"><option value="">כל מועדי הסיום</option><option value="30">מסתיים תוך 30 יום</option><option value="60">תוך 60 יום</option><option value="90">תוך 90 יום</option><option value="180">תוך חצי שנה</option></select>
            <button class="btn" type="reset">איפוס</button>
            <span class="sub" id="count"></span>
          </form><div id="apartment-rows"></div>`
        : `<div class="empty">${archived ? "אין דירות בארכיון" : "עדיין אין דירות. לוחצים \"קליטת דירה\" כדי לקלוט את הראשונה."}</div>`
    }`;
  view.querySelector("#add")?.addEventListener("click", intakeDialog);
  const form = view.querySelector("#filters");
  if (!form) return;
  keepFilters(form, "apartments", ["archived"]);
  const render = () => {
    const f = Object.fromEntries(new FormData(form));
    const q = f.q.trim().toLowerCase();
    const limit = f.ends ? new Date(Date.now() + Number(f.ends) * 86400000).toISOString().slice(0, 10) : null;
    const shown = rows.filter(
      (e) =>
        (!q || `${e.apartment_code} ${e.address} ${e.owner_name}`.toLowerCase().includes(q)) &&
        (!f.client || e.client_id === f.client) &&
        (!f.city || cityOf(e.address) === f.city) &&
        (!f.state || contractState(e) === f.state) &&
        (!limit || (contractState(e) !== "ended" && String(e.ends_on).slice(0, 10) <= limit)),
    );
    view.querySelector("#count").textContent = `${shown.length} מתוך ${rows.length}`;
    view.querySelector("#apartment-rows").innerHTML = shown.length
      ? `<div class="wrap"><table class="table stack"><thead><tr><th>קוד</th><th>כתובת</th><th>בעל דירה</th><th>לקוח</th>
          <th>תקופה</th><th>חוזה</th>${allowed("amounts.view") ? "<th>שכ״ד</th>" : ""}<th>Planfix</th></tr></thead><tbody>${shown
            .map(
              (e) => `<tr><td data-label="קוד">${esc(e.apartment_code)}</td><td data-label="כתובת"><a href="#/properties/${e.property_id}">${esc(e.address)}</a></td>
              <td data-label="בעל דירה">${esc(e.owner_name)}</td><td data-label="לקוח"><a href="#/clients/${e.client_id}">${esc(e.client_name)}</a></td>
              <td data-label="תקופה">${date(e.starts_on)}–${date(e.ends_on)}</td><td data-label="חוזה">${pill(CONTRACT[contractState(e)])}</td>
              ${allowed("amounts.view") ? `<td data-label="שכ״ד">${money(e.monthly_rent)}</td>` : ""}
              <td data-label="Planfix">${pill(SYNC[e.sync])}${e.planfix_task_id ? ` <small>#${e.planfix_task_id}</small>` : ""}</td></tr>`,
            )
            .join("")}</tbody></table></div>`
      : `<div class="empty">אין דירות שמתאימות לסינון. אפשר ללחוץ "איפוס".</div>`;
    view.querySelector(".bulk")?.remove();
    // An apartment is archived as a whole, once for all its engagements. (A
    // listed apartment has engagements, so it is never one to delete.)
    const properties = (picked) => [...new Map(picked.map((e) => [e.property_id, e])).values()];
    selectable(view.querySelector("#apartment-rows .wrap"), shown, {
      file: "דירות",
      name: (e) => `${e.apartment_code} · ${e.address}`,
      actions: [
        {
          label: archived ? "החזרה מהארכיון" : "העברה לארכיון",
          allowed: "records.archive",
          id: (e) => e.property_id,
          items: properties,
          ask: (n) => (archived ? `להחזיר ${n} דירות מהארכיון?` : `להעביר ${n} דירות לארכיון? דירה עם התקשרות פעילה או קריאה פתוחה לא תועבר.`),
          run: (items) => api("POST", "/bulk/archive", { type: "property", archived: !archived, ids: items.map((e) => e.property_id) }),
        },
      ],
    });
  };
  form.addEventListener("input", render);
  form.addEventListener("reset", () => setTimeout(render));
  form.addEventListener("submit", (e) => e.preventDefault());
  render();
}

// What holds a request up, for the work center's links and the list filter.
const BLOCKER = {
  awaiting_manager: ["ממתינות לאישור מנהל", (r) => r.awaiting_approval],
  awaiting_client: ["ממתינות לאישור לקוח", (r) => r.status === "triage" && r.charge_to === "client" && !clientCovers(r)],
  invoice_pending: ["חשבונית ממתינה לאישור חריגה", (r) => r.invoice_pending],
  unassigned: ["חדשות בלי ספק יותר מיום", (r) => r.status === "new" && Date.now() - new Date(r.created_at) > 86400000],
  stuck: ["לא זזו 3 ימים", (r) => r.status !== "closed" && r.last_move && Date.now() - new Date(r.last_move) > 3 * 86400000],
};

async function requestsView() {
  const rows = await api("GET", "/service-requests");
  view.innerHTML = `
    <div class="head"><div><h1>קריאות שירות</h1><p class="sub">תקלות וקריאות, כולל עבודה לחיוב הלקוח.</p></div>
    ${allowed("requests.manage") ? `<button class="btn primary" id="add">קריאה חדשה</button>` : ""}</div>
    ${
      rows.length
        ? `<form class="filters" id="filters" role="search" aria-label="סינון קריאות">
            <label>חיפוש<input name="q" type="search" placeholder="נושא, דירה, כתובת או לקוח"></label>
            <label>מצב<select name="status"><option value="">פתוחות</option><option value="all">הכול</option>${Object.entries(STATUS)
              .map(([k, [l]]) => `<option value="${k}">${esc(l)}</option>`)
              .join("")}</select></label>
            <label>דחיפות<select name="urgency"><option value="">כל הדחיפויות</option>${Object.entries(URGENCY)
              .map(([k, [l]]) => `<option value="${k}">${esc(l)}</option>`)
              .join("")}</select></label>
            <label>חסם<select name="state"><option value="">הכול</option>${Object.entries(BLOCKER)
              .map(([k, [l]]) => `<option value="${k}">${esc(l)}</option>`)
              .join("")}</select></label>
            <label class="check"><span><input type="checkbox" name="mine" value="1"> שפתחתי</span></label>
            <button class="btn" type="reset">איפוס</button>
            <span class="count" id="count" aria-live="polite"></span>
          </form><div id="request-rows"></div>`
        : `<div class="empty">אין קריאות. קריאה חדשה נפתחת מכרטיס הדירה או בכפתור "קריאה חדשה".</div>`
    }`;
  view.querySelector("#add")?.addEventListener("click", () => newRequestDialog());
  const form = view.querySelector("#filters");
  if (!form) return;
  keepFilters(form, "requests");
  const render = () => {
    const f = Object.fromEntries(new FormData(form));
    const q = (f.q || "").trim().toLowerCase();
    const shown = rows.filter(
      (r) =>
        (f.status === "all" ? true : f.status ? r.status === f.status : r.status !== "closed") &&
        (!f.urgency || r.urgency === f.urgency) &&
        (!f.state || BLOCKER[f.state]?.[1](r)) &&
        (!f.mine || r.created_by === me.id) &&
        (!q || `${r.subject} ${r.apartment_code} ${r.address} ${r.client_name}`.toLowerCase().includes(q)),
    );
    view.querySelector("#count").textContent = `${shown.length} מתוך ${rows.length}`;
    view.querySelector(".bulk")?.remove();
    view.querySelector("#request-rows").innerHTML = shown.length
      ? `<div class="wrap"><table class="table stack"><thead><tr><th>נושא</th><th>סוג</th><th>דירה</th><th>לקוח</th><th>סטטוס</th><th>על חשבון</th>
          <th>ספק</th><th>נפתחה</th></tr></thead><tbody>${shown
            .map(
              (r) => `<tr class="click" data-id="${r.id}"><td data-label="נושא"><a href="#/requests/${r.id}">${esc(r.subject)}</a> ${urgencyPill(r.urgency)}</td>
              <td data-label="סוג">${esc(CATEGORY[r.category] || "")}</td>
              <td data-label="דירה">${apt(r.apartment_code, r.property_id)}</td>
              <td data-label="לקוח"><a href="#/clients/${r.client_id}">${esc(r.client_name)}</a></td>
              <td data-label="סטטוס">${pill(STATUS[r.status])} ${r.awaiting_approval ? pill(["ממתין לאישור חריגה", "warn"]) : ""}${r.invoice_pending ? pill(["חשבונית ממתינה", "warn"]) : ""}</td>
              <td data-label="על חשבון">${esc(CHARGE[r.charge_to] || "")}</td>
              <td data-label="ספק">${esc(r.supplier_name || "")}</td><td data-label="נפתחה">${date(r.created_at)}</td></tr>`,
            )
            .join("")}</tbody></table></div>`
      : `<div class="empty">אין קריאות שמתאימות לסינון. אפשר ללחוץ "איפוס".</div>`;
    view.querySelectorAll("#request-rows tr.click").forEach((tr) => {
      // A block body: an on-handler that returns false cancels the click, which
      // would stop the links inside the row.
      tr.onclick = (e) => {
        if (!e.target.closest("a, button, input, select")) location.hash = `#/requests/${tr.dataset.id}`;
      };
    });
    selectable(view.querySelector("#request-rows .wrap"), shown, { file: "קריאות-שירות", name: (r) => `${r.apartment_code} · ${r.subject}` });
  };
  // On input only: a re-render on "change" (when the search box loses focus)
  // would replace the link being clicked.
  form.addEventListener("input", render);
  form.addEventListener("reset", () => setTimeout(render));
  form.addEventListener("submit", (e) => e.preventDefault());
  render();
}

// Saved here, and separately where it stands in Planfix: success there is
// shown only once Planfix confirmed it.
const PLANFIX_STATE = {
  synced: ["סונכרן ל־Planfix", "good"],
  pending: ["ממתין לסנכרון ל־Planfix", "warn"],
  failed: ["הסנכרון ל־Planfix נכשל", "bad"],
  unknown: ["לא ידוע אם הגיע ל־Planfix: בבדיקה", "bad"],
};
const syncPills = (state, planfixId) =>
  `${pill(["נשמר במערכת", "good"])} ${pill(PLANFIX_STATE[state] || PLANFIX_STATE.pending)}${
    state === "synced" && planfixId ? ` ${planfixLink("task", planfixId, `#${planfixId}`)}` : ""
  }`;

// Who may take a step, for saying why a button is missing.
const PERMISSION_NAME = {
  "invoices.create": "קליטת חשבוניות ספק",
  "approvals.decide": "אישור חריגות",
  "requests.manage": "ניהול קריאות שירות",
};

// The request's way from opening to closing, each stage done, current,
// waiting on someone, or not needed.
function requestStages(r) {
  const order = ["new", "triage", "with_supplier", "awaiting_resolution", "closed"];
  const at = order.indexOf(r.status);
  const a = r.approval;
  const needsClient = r.charge_to === "client";
  const approvalsBlocked = a?.status === "pending" || a?.status === "rejected" || (needsClient && !clientCovers(r) && at <= 1);
  const inv = r.invoice;
  const stage = (label, state, detail) => ({ label, state, detail });
  return [
    stage("נפתחה", "done", `${date(r.created_at)}${r.opened_by_name ? ` · ${r.opened_by_name}` : ""}`),
    stage("ספק ועלות", r.supplier_id ? "done" : "now", r.supplier_name || "טרם נבחר ספק"),
    stage(
      "אישורים",
      !a && !needsClient ? (r.supplier_id ? "skip" : "todo") : approvalsBlocked ? "blocked" : r.supplier_id ? "done" : "todo",
      [
        a ? `מנהל: ${{ pending: "ממתין", approved: "אושר", rejected: "נדחה", superseded: "הוחלף" }[a.status]}` : "מנהל: לא נדרש",
        needsClient ? `לקוח: ${clientCovers(r) ? "אושר" : r.client_approved_at ? "נדרש מחדש" : "ממתין"}` : "",
      ]
        .filter(Boolean)
        .join(" · "),
    ),
    stage("אצל הספק", at >= 3 ? "done" : at === 2 ? "now" : "todo", at >= 3 ? "הספק סיים" : at === 2 ? "בעבודה" : ""),
    stage(
      "חשבונית",
      inv ? (inv.approval_state === "pending" ? "blocked" : "done") : at === 3 ? "now" : "todo",
      inv ? `${inv.invoice_number}${inv.approval_state === "pending" ? " · ממתינה לאישור חריגה" : ""}` : "",
    ),
    stage("נסגרה", at === 4 ? "done" : "todo", r.closed_at ? date(r.closed_at) : ""),
  ];
}
const STAGE = { done: "הושלם", now: "השלב הנוכחי", blocked: "ממתין, חסום", todo: "עוד לא", skip: "לא נדרש" };
const stagesHtml = (stages) =>
  `<ol class="progress" aria-label="התקדמות הקריאה">${stages
    .map(
      (st) => `<li class="${st.state}" ${st.state === "now" || st.state === "blocked" ? 'aria-current="step"' : ""}>
        <b>${esc(st.label)}</b><span class="sr">: ${STAGE[st.state]}</span><small>${esc(st.detail || STAGE[st.state])}</small></li>`,
    )
    .join("")}</ol>`;

async function requestView(id) {
  const r = await api("GET", `/service-requests/${id}`);
  const step = nextStep(r);
  // Show the step to everyone, but the button only to a role that may take it,
  // and say why when it is missing.
  const needs = { invoice: "invoices.create", decide: "approvals.decide" }[step?.action] || "requests.manage";
  const own = step?.action === "decide" && r.approval?.requested_by === me.id;
  const mayAct = step && allowed(needs) && !own;
  const why = !step || mayAct ? "" : own ? "ביקשת את החריגה בעצמך, ולכן מנהל אחר יאשר אותה." : `הפעולה דורשת הרשאת ${PERMISSION_NAME[needs]}, ולתפקיד שלך (${me.roleLabel}) אין אותה.`;
  const n = step && { ...step, label: mayAct ? step.label : null };
  const a = r.approval;
  const APPROVAL = { pending: ["ממתין לאישור", "warn"], approved: ["אושרה", "good"], rejected: ["נדחתה", "bad"] };
  const people = [
    r.opened_by_name ? `פתח במערכת: ${r.opened_by_name}` : "",
    ...r.tasks.filter((t) => t.status !== "done").map((t) => `${t.assignee_name}: ${t.title}${t.due_on ? ` (עד ${date(t.due_on)})` : ""}`),
  ].filter(Boolean);
  view.innerHTML = `
    ${backLink("requests", "כל הקריאות")}
    <nav class="crumbs" aria-label="מיקום"><ol>
      <li><a href="#/clients/${r.client_id}">${esc(r.client_name)}</a></li>
      <li><a href="#/properties/${r.property_id}">${esc(r.address)}</a></li>
      <li>התקשרות ${esc(r.apartment_code)}</li>
      <li aria-current="page">${esc(r.subject)}</li>
      ${r.invoice ? `<li><button type="button" class="linkish" data-jump="invoice-card">חשבונית ${esc(r.invoice.invoice_number)}</button></li>` : ""}
    </ol></nav>
    <div class="head"><div><h1>${esc(r.subject)}</h1>
    <p class="sub">${pill(STATUS[r.status])} ${urgencyPill(r.urgency)} · ${esc(CATEGORY[r.category] || "")} · דיווח: ${esc(r.reported_by)} · ${date(r.created_at)}</p></div>
    ${allowed("invoices.view") ? `<a class="btn" href="#/requests/${r.id}/file">תיק שירות לכספים</a>` : ""}</div>
    <p class="sync-line">${syncPills(r.sync.request, r.planfix_task_id)}</p>
    ${
      n
        ? `<div class="next" role="region" aria-label="הפעולה הבאה"><div class="grow" style="flex:1"><b>הפעולה הבאה:</b> ${esc(n.text)}
            ${why ? `<br><small class="why">${esc(why)}</small>` : ""}</div>${n.label ? `<button class="btn primary" id="next">${esc(n.label)}</button>` : ""}</div>`
        : r.status === "closed"
          ? `<div class="next"><div class="grow">הקריאה נסגרה ${date(r.closed_at)}. אין פעולה נוספת.</div></div>`
          : ""
    }
    ${stagesHtml(requestStages(r))}
    ${r.description ? `<p>${esc(r.description)}</p>` : ""}
    <div class="facts">
      <div><span>אחראי</span><b>${people.length ? people.map(esc).join("<br>") : "אין משימה פתוחה על הקריאה"}</b></div>
      <div><span>ספק</span><b>${r.supplier_id ? `<a href="#/suppliers/${r.supplier_id}">${esc(r.supplier_name)}</a>` : "טרם נבחר"}</b></div>
      <div><span>על חשבון</span><b>${esc(CHARGE[r.charge_to] || "טרם נקבע")}</b></div>
      <div><span>עלות משוערת</span><b>${r.estimated_cost == null ? "—" : money(r.estimated_cost)}</b></div>
      ${r.invoice?.amount_total != null ? `<div><span>חשבונית ספק</span><b>${money(r.invoice.amount_total)}</b></div>` : ""}
      ${r.client_approved_amount != null ? `<div><span>הלקוח אישר עד</span><b>${money(r.client_approved_amount)}</b></div>` : ""}
      <div><span>אישור מנהל לעלות</span><b>${a ? pill(APPROVAL[a.status]) : r.estimated_cost == null ? "—" : "לא נדרש (מתחת לסף)"}</b></div>
    </div>
    ${
      r.charge_to === "client"
        ? `<div class="card"><div class="grow"><b>אישור לקוח</b> ${
            r.invoice?.check?.missing.includes("client")
              ? pill(["החשבונית מעל האישור: נדרש אישור מחדש", "warn"])
              : clientCovers(r)
                ? pill(["אושר", "good"])
                : r.client_approved_at
                  ? pill(["נדרש אישור מחדש", "warn"])
                  : pill(["ממתין לאישור הלקוח", "warn"])
          }<br><small>${
            r.client_approved_at
              ? `${r.client_approver_name ? `${esc(r.client_approver_name)} אישר/ה ` : ""}עד ${money(r.client_approved_amount)} כולל מע״מ · ${esc(APPROVAL_METHOD[r.client_approval_method] || "")}: ${esc(r.client_approval_ref)} · נרשם על ידי ${esc(r.client_approved_by_name || "—")} · ${new Date(r.client_approved_at).toLocaleString("he-IL")}`
              : "העבודה על חשבון הלקוח. הספק לא מתחיל לפני אישור הלקוח."
          }</small></div></div>`
        : ""
    }
    ${
      a
        ? `<div class="card"><div class="grow"><b>חריגה מסף האישור</b> ${pill(APPROVAL[a.status])}<br>
          <small>${money(a.amount)} מעל סף של ${money(a.threshold)} · ${esc(a.reason)}${
            a.decided_by_name ? ` · ${esc(a.decided_by_name)}${a.decision_note ? `: ${esc(a.decision_note)}` : ""}` : ""
          }</small></div></div>`
        : ""
    }
    ${invoiceApprovalCard(r)}
    ${approvalHistory(r)}
    ${r.tasks.length ? `<h2>משימות על הקריאה</h2>${r.tasks.map(taskCard).join("")}` : ""}
    ${await filesSection("service_request", r.id, allowed("requests.manage"))}
    <h2>היסטוריה</h2>
    <ul class="timeline">${r.events
      .map((e) => `<li>${esc(STATUS[e.to_status][0])} ${e.note ? `· ${esc(e.note)}` : ""} <small>${new Date(e.created_at).toLocaleString("he-IL")}</small></li>`)
      .join("")}</ul>`;
  view.querySelector("#next")?.addEventListener("click", () => stepDialog(r, n.action));
  view.querySelectorAll("[data-jump]").forEach((b) => {
    b.onclick = () => {
      const target = document.getElementById(b.dataset.jump);
      target.scrollIntoView({ block: "center" });
      target.focus({ preventScroll: true });
    };
  });
  view.querySelector("#invoice-review")?.addEventListener("click", () => stepDialog(r, "review"));
  wireFiles();
}

// The service file for finance: the client and apartment, approvals,
// supplier, the work, the invoice and amounts, and where each part stands
// with Planfix. Printed or saved as PDF from the browser; a file with
// anything missing says so at the top of every printed page.
async function serviceFileView(id) {
  const f = await api("GET", `/service-requests/${id}/file`);
  const r = f.request;
  const row = (k, v) => `<tr><th scope="row">${esc(k)}</th><td>${v || "—"}</td></tr>`;
  const inv = f.invoice;
  const MG = { pending: "ממתין", approved: "אושר", rejected: "נדחה", superseded: "הוחלף" };
  view.innerHTML = `
    <div class="no-print">${backLink("requests", "כל הקריאות")}</div>
    <div class="head"><div><h1>תיק שירות: ${esc(r.subject)}</h1>
      <p class="sub">${esc(f.client.name)} · ${esc(f.property.address)} · התקשרות ${esc(f.engagement.apartment_code)} · הופק ${new Date(f.generated_at).toLocaleString("he-IL")} על ידי ${esc(me.name)}</p></div>
      <div class="actions no-print" style="margin:0"><a class="btn" href="#/requests/${r.id}">לקריאה</a><button class="btn primary" id="print">הדפסה או שמירה כ־PDF</button></div></div>
    ${
      f.partial
        ? `<div class="partial" role="note"><b>מסמך חלקי.</b> חסר: ${esc(f.missing.join(" · "))}</div>`
        : `<div class="notice" role="note">התיק מלא: יש אישורים, חשבונית, חיוב וסנכרון.</div>`
    }
    <section class="file-part"><h2>לקוח ונכס</h2><table class="table kv"><tbody>
      ${row("לקוח", `<a href="#/clients/${f.client.id}">${esc(f.client.name)}</a>`)}
      ${row("נכס", `<a href="#/properties/${f.property.id}">${f.property.base_number} · ${esc(f.property.address)}</a>`)}
      ${row("בעל הדירה", esc(f.engagement.owner_name))}
      ${row("התקשרות", `${esc(f.engagement.apartment_code)} · ${date(f.engagement.starts_on)} עד ${date(f.engagement.ends_on)}`)}
    </tbody></table></section>
    <section class="file-part"><h2>הקריאה</h2><table class="table kv"><tbody>
      ${row("נושא", esc(r.subject))}
      ${row("סוג ודחיפות", `${esc(CATEGORY[r.category] || "")} · ${esc(URGENCY[r.urgency]?.[0] || "")}`)}
      ${row("מצב", pill(STATUS[r.status]))}
      ${row("דיווח", esc(r.reported_by))}
      ${row("נפתחה", `${new Date(r.created_at).toLocaleString("he-IL")}${r.opened_by_name ? ` · ${esc(r.opened_by_name)}` : ""}`)}
      ${row("נסגרה", r.closed_at ? new Date(r.closed_at).toLocaleString("he-IL") : "")}
      ${row("על חשבון", esc(CHARGE[r.charge_to] || ""))}
      ${r.estimated_cost !== undefined ? row("עלות משוערת", money(r.estimated_cost)) : ""}
      ${row("Planfix", syncPills(f.sync.request, r.planfix_task_id))}
    </tbody></table></section>
    <section class="file-part"><h2>אישורים</h2>
      ${
        f.approvals.client.length || f.approvals.manager.length
          ? `<ul class="timeline">${f.approvals.client
              .map(
                (c) => `<li>לקוח: ${c.amount != null ? `${money(c.amount)} כולל מע״מ · ` : ""}${esc(c.approver_name || "—")} · ${esc(APPROVAL_METHOD[c.method] || c.method || "")}: ${esc(c.reference || "")} · נרשם על ידי ${esc(c.recorded_by_name || "—")} <small>${new Date(c.recorded_at).toLocaleString("he-IL")}</small></li>`,
              )
              .join("")}${f.approvals.manager
              .map(
                (a) => `<li>מנהל: ${a.amount != null ? `${money(a.amount)} · ` : ""}${a.supplier_invoice_id ? "חשבונית" : "הערכת עלות"} · ${esc(MG[a.status])}${a.decided_by_name ? ` · ${esc(a.decided_by_name)}` : ""} · ${esc(a.reason)} <small>${new Date(a.decided_at || a.created_at).toLocaleString("he-IL")}</small></li>`,
              )
              .join("")}</ul>`
          : `<p class="sub">לא נרשמו אישורים${r.charge_to === "client" ? ", והעבודה על חשבון הלקוח" : ""}.</p>`
      }</section>
    <section class="file-part"><h2>ספק</h2>${
      f.supplier
        ? `<table class="table kv"><tbody>
          ${row("שם", `<a href="#/suppliers/${f.supplier.id}">${esc(f.supplier.name)}</a>`)}
          ${row("ח.פ / ת.ז", esc(f.supplier.id_number))}
          ${row("טלפון ואימייל", esc([f.supplier.phone, f.supplier.email].filter(Boolean).join(" · ")))}
          ${row("תנאי תשלום", esc(f.supplier.payment_terms))}
          ${row("בנק", esc([f.supplier.bank_name, f.supplier.bank_branch, f.supplier.bank_account].filter(Boolean).join(" · ")))}
        </tbody></table>`
        : `<p class="sub">לא נבחר ספק.</p>`
    }</section>
    <section class="file-part"><h2>ביצוע</h2>
      <ul class="timeline">${f.execution.events
        .map((e) => `<li>${esc(STATUS[e.to_status][0])}${e.note ? ` · ${esc(e.note)}` : ""} <small>${new Date(e.created_at).toLocaleString("he-IL")}</small></li>`)
        .join("")}</ul>
      ${f.execution.tasks.length ? `<h3>משימות</h3><ul class="timeline">${f.execution.tasks.map((t) => `<li>${esc(t.title)} · ${esc(t.assignee_name)} · ${esc(TASK_STATUS[t.status][0])}</li>`).join("")}</ul>` : ""}
    </section>
    <section class="file-part"><h2>חשבונית וסכומים</h2>${
      inv
        ? `<table class="table kv"><tbody>
          ${row("מספר ותאריך", `${esc(inv.invoice_number)} · ${date(inv.invoice_date)}`)}
          ${inv.amount_total !== undefined ? row("לפני מע״מ", money(inv.amount_net)) + row("מע״מ", money(inv.amount_vat)) + row("סה״כ", `<b>${money(inv.amount_total)}</b>`) : ""}
          ${row("אישור החשבונית", inv.approval_state === "pending" ? pill(["ממתינה לאישור חריגה", "warn"]) : inv.approval_state === "approved" ? pill(["מאושרת", "good"]) : "נקלטה לפני בקרת האישורים")}
          ${row("בדיקת אישורים", `<ul class="approval-lines">${inv.check.lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>`)}
          ${row("חיוב ללקוח", inv.charged_as ? `חויבה ${planfixLink("task", inv.charged_as, `#${inv.charged_as}`)}` : r.charge_to === "client" ? pill(["עוד לא חויבה", "warn"]) : "לא לחיוב הלקוח")}
          ${row("Planfix", syncPills(f.sync.invoice, inv.planfix_task_id))}
        </tbody></table>`
        : `<p class="sub">לא נקלטה חשבונית ספק.</p>`
    }</section>
    <section class="file-part"><h2>מסמכים מצורפים</h2>${
      f.files.length
        ? `<ul>${f.files.map((x) => `<li><a href="/files/${x.id}" target="_blank" rel="noopener">${esc(x.filename)}</a> · ${x.entity_type === "supplier_invoice" ? "חשבונית" : "קריאה"}</li>`).join("")}</ul>`
        : `<p class="sub">אין מסמכים.</p>`
    }</section>
    ${f.partial ? `<p class="partial-foot">מסמך חלקי · ${esc(f.missing.join(" · "))}</p>` : ""}`;
  view.querySelector("#print").onclick = () => window.print();
}

// The supplier's invoice against the approvals: what was approved, the new
// amount, the difference and which approval is missing, as the server checks it.
function invoiceApprovalCard(r) {
  const inv = r.invoice;
  if (!inv) return "";
  const STATE = { approved: ["מאושרת להמשך חיוב", "good"], pending: ["ממתין לאישור חריגה", "warn"] };
  const state = inv.approval_state ? pill(STATE[inv.approval_state]) : pill(["נקלטה לפני בקרת האישורים", ""]);
  const c = inv.check;
  return `<div class="card" id="invoice-card" tabindex="-1"><div class="grow"><b>חשבונית ספק ${esc(inv.invoice_number)}</b> ${state}
    ${r.sync?.invoice ? `<br>${syncPills(r.sync.invoice, inv.planfix_task_id)}` : ""}
    ${inv.charged_as ? pill([`חויבה ללקוח (#${inv.charged_as})`, "good"]) : ""}
    <ul class="approval-lines">${c.lines
      .map((l) => `<li class="${l.startsWith("חסר:") || l.startsWith("אי אפשר") ? "bad" : ""}">${esc(l)}</li>`)
      .join("")}</ul>
    ${!c.ok && inv.approval_state === null ? `<small>החשבונית נקלטה לפני הבקרה ולא שונתה. חיוב הלקוח עליה ייבדק בזמן החיוב.</small>` : ""}
    </div>${
      r.status === "awaiting_resolution" && allowed("requests.manage") && !inv.charged_as
        ? `<button class="btn" id="invoice-review">בדיקה מחדש</button>`
        : ""
    }</div>`;
}

// Every approval given or asked for on the request, oldest first.
function approvalHistory(r) {
  const cl = r.client_approvals || [];
  const mg = r.approvals || [];
  if (!cl.length && !mg.length) return "";
  const MG = { pending: "ממתין", approved: "אושר", rejected: "נדחה", superseded: "הוחלף" };
  const when = (t) => (t ? new Date(t).toLocaleString("he-IL") : "");
  return `<details class="history"><summary>היסטוריית אישורים (${cl.length + mg.length})</summary>
    ${
      cl.length
        ? `<h3>אישורי לקוח</h3><ul class="timeline">${cl
            .map(
              (c) => `<li>${money(c.amount)} כולל מע״מ · ${esc(c.approver_name || "—")} · ${esc(APPROVAL_METHOD[c.method] || c.method || "")}: ${esc(c.reference || "")}
              · נרשם על ידי ${esc(c.recorded_by_name || "—")}${c.migrated ? " (הועתק מהרשומה הקודמת)" : ""} <small>${when(c.recorded_at)}</small></li>`,
            )
            .join("")}</ul>`
        : ""
    }
    ${
      mg.length
        ? `<h3>אישורי מנהל</h3><ul class="timeline">${mg
            .map(
              (a) => `<li>${money(a.amount)} (סף ${money(a.threshold)}) · ${a.supplier_invoice_id ? "חשבונית" : "הערכת עלות"} · ${esc(MG[a.status])}
              · ביקש: ${esc(a.requested_by_name || "—")}${a.decided_by_name ? ` · ${esc(a.decided_by_name)}${a.decision_note ? `: ${esc(a.decision_note)}` : ""}` : ""}
              · ${esc(a.reason)} <small>${when(a.decided_at || a.created_at)}</small></li>`,
            )
            .join("")}</ul>`
        : ""
    }</details>`;
}

// ---------- files ----------

const FILE_TYPES = "image/jpeg,image/png,image/webp,image/heic,application/pdf,.docx,.xlsx";
const MIME_BY_EXT = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  heic: "image/heic",
};

// Photos and documents on a record. The server decides who may see and add them.
async function filesSection(type, id, canAdd) {
  const list = await api("GET", `/files/${type}/${id}`).catch(() => null);
  if (!list) return "";
  const kb = (n) => (n < 1024 * 1024 ? `${Math.ceil(n / 1024)}KB` : `${(n / 1024 / 1024).toFixed(1)}MB`);
  return `<h2>תמונות ומסמכים</h2>
    <div class="files">${list
      .map((f) =>
        f.mime.startsWith("image/") && f.mime !== "image/heic"
          ? `<a class="thumb" href="/files/${f.id}" target="_blank" rel="noopener"><img src="/files/${f.id}" alt="${esc(f.filename)}" loading="lazy"><small>${esc(f.filename)}</small></a>`
          : `<a class="thumb doc" href="/files/${f.id}" target="_blank" rel="noopener"><b>${esc(f.filename.split(".").pop().toUpperCase())}</b><small>${esc(f.filename)} · ${kb(f.size)}</small></a>`,
      )
      .join("")}
    ${
      canAdd
        ? `<label class="thumb add">+ הוספת קובץ<input type="file" multiple accept="${FILE_TYPES}" data-upload="${type}/${id}" hidden></label>`
        : list.length
          ? ""
          : `<div class="empty">אין קבצים</div>`
    }</div>`;
}

function wireFiles() {
  view.querySelectorAll("[data-upload]").forEach((input) => {
    input.onchange = async () => {
      for (const file of input.files) {
        const type = file.type || MIME_BY_EXT[file.name.split(".").pop().toLowerCase()] || "application/octet-stream";
        const res = await fetch(`/files/${input.dataset.upload}`, {
          method: "POST",
          headers: { "Content-Type": type, "X-Filename": encodeURIComponent(file.name) },
          body: file,
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          toast(`${file.name}: ${data.error || `שגיאה ${res.status}`}`);
          return route();
        }
      }
      toast(input.files.length > 1 ? "הקבצים נשמרו" : "הקובץ נשמר");
      route();
    };
  });
}

// ---------- approvals, suppliers, notifications ----------

async function approvalsView(params) {
  const which = params.get("which") === "decided" ? "decided" : "pending";
  const rows = await api("GET", `/approvals?which=${which}`);
  const { approvalThreshold } = await api("GET", "/settings");
  view.innerHTML = `
    <div class="head"><div><h1>אישורים</h1>
    <p class="sub">קריאות שירות שהעלות שלהן מעל סף האישור (${money(approvalThreshold)}). הספק מתחיל רק אחרי אישור.</p></div></div>
    <div class="tabs">
      <a class="btn ${which === "pending" ? "primary" : ""}" href="#/approvals">ממתינים</a>
      <a class="btn ${which === "decided" ? "primary" : ""}" href="#/approvals?which=decided">טופלו</a>
    </div>
    ${
      rows.length
        ? rows
            .map(
              (a) => `<div class="card"><div class="grow"><b><a href="#/requests/${a.service_request_id}">${esc(a.subject)}</a></b>
              ${urgencyPill(a.urgency)} · ${money(a.amount)}${a.supplier_invoice_id ? ` · ${pill([`חשבונית ${a.invoice_number}`, "warn"])}` : ""}<br>
              <small>${esc(a.apartment_code)} · ${esc(a.address)} · ספק: ${esc(a.supplier_name || "")} · על חשבון ${esc(CHARGE[a.charge_to] || "")}
              · ביקש: ${esc(a.requested_by_name || "")}</small><br>${esc(a.reason)}
              ${a.decided_by_name ? `<br><small>${a.status === "approved" ? "אושרה" : "נדחתה"} על ידי ${esc(a.decided_by_name)} ${a.decision_note ? `: ${esc(a.decision_note)}` : ""}</small>` : ""}</div>
              ${
                which === "pending"
                  ? a.requested_by === me.id
                    ? `<small>ביקשת בעצמך: מנהל אחר יאשר</small>`
                    : `<button class="btn primary" data-approve="${a.id}">אישור</button><button class="btn" data-reject="${a.id}">דחייה</button>`
                  : ""
              }</div>`,
            )
            .join("")
        : `<div class="empty">${which === "pending" ? "אין בקשות שממתינות לאישור" : "עדיין לא טופלו בקשות"}</div>`
    }`;
  const decide = (id, decision) =>
    dialog(
      decision === "approved" ? "אישור החריגה" : "דחיית החריגה",
      `<label class="full">${decision === "approved" ? "הערה (לא חובה)" : "למה נדחתה? מה צריך לעשות?"}
        <textarea name="note" rows="2" ${decision === "rejected" ? "required" : ""}></textarea></label>`,
      async (v) => {
        await api("POST", `/approvals/${id}`, { decision, note: v.note?.trim() || undefined });
        toast(decision === "approved" ? "אושר. הקריאה עוברת לספק כשהיא מוכנה." : "נדחה. מי שביקש קיבל התראה.");
        route();
      },
      decision === "approved" ? "אישור" : "דחייה",
    );
  view.querySelectorAll("[data-approve]").forEach((b) => (b.onclick = () => decide(b.dataset.approve, "approved")));
  view.querySelectorAll("[data-reject]").forEach((b) => (b.onclick = () => decide(b.dataset.reject, "rejected")));
}

// ---------- client, owner and supplier cards ----------

const KIND_LABEL = { client: "לקוח", owner: "בעל דירה", supplier: "ספק" };
const yesNo = (v) => (v === true ? "כן" : v === false ? "לא" : "—");
const cardPill = (missing) => (missing.length ? pill(["לא מלא", "warn"]) : pill(["מלא", "good"]));

// The fields of each kind, in form order: [key, column, label, type, required].
function contactFields(kind) {
  const f = [
    ["name", "name", "שם", "text", true],
    ...(kind !== "owner" ? [["isCompany", "is_company", "סוג", "company", false]] : []),
    ["idNumber", "id_number", kind === "client" ? "ח.פ / ת.ז" : "ת.ז / ח.פ", "text", true],
    ["phone", "phone", "טלפון", "tel", false],
    ["email", "email", "דוא״ל", "email", false],
    ["address", "address", "כתובת", "text", false],
  ];
  if (kind === "client") {
    f.push(
      ["vatOnRent", "vat_on_rent", "מע״מ על שכירות", "bool", true],
      ["vatOnExpenses", "vat_on_expenses", "מע״מ על הוצאות (טכנאים, חשמל, מים וכד׳)", "bool", true],
      ["expenseVatBasis", "expense_vat_basis", "המע״מ על הוצאות מחושב על", "vatbasis", false],
      ["withholdingTax", "withholding_tax", "ניכוי מס במקור", "bool", true],
      ["withholdingRate", "withholding_rate", "שיעור ניכוי במקור (%)", "number", false],
      ["ledgerCard", "ledger_card", "מספר כרטיס", "text", true],
      ["managementFee", "management_fee", "דמי ניהול (לפני מע״מ)", "money", true],
      ["managementFeeBasis", "management_fee_basis", "דמי ניהול לפי", "basis", false],
      ["setupFee", "setup_fee", "דמי הקמה לדירה חדשה, כשאין דמי תיווך (₪ לפני מע״מ)", "money", true],
    );
  }
  if (kind === "owner") {
    f.push(
      ["licensedDealer", "licensed_dealer", "עוסק מורשה", "bool", true],
      ["withholdingCertUntil", "withholding_cert_until", "אישור ניכוי במקור בתוקף עד", "date", true],
      ["ledgerCard", "ledger_card", "מספר כרטיס", "text", true],
    );
  }
  if (kind === "supplier") {
    f.push(
      ["supplierType", "supplier_type", "סוג ספק", "text", true],
      ["serviceAreas", "service_areas", "תחומי שירות", "text", true],
      ["regions", "regions", "אזורים", "text", false],
      ["withholdingCertUntil", "withholding_cert_until", "אישור ניכוי במקור בתוקף עד", "date", true],
      ["paymentTerms", "payment_terms", "תנאי תשלום", "terms", true],
    );
  }
  if (kind !== "client" && allowed("bank.view")) {
    f.push(
      ["bankName", "bank_name", "בנק", "text", true],
      ["bankBranch", "bank_branch", "סניף", "text", true],
      ["bankAccount", "bank_account", "מספר חשבון", "text", true],
    );
  }
  f.push(["notes", "notes", "הערות", "textarea", false]);
  return f;
}

const FEE_BASIS = { per_apartment: "₪ לדירה לחודש", percent_of_rent: "% משכר הדירה" };
// What the VAT on an expense charged on to the client is computed on.
const EXPENSE_VAT_BASIS = { net: "מע״מ על הקרן", gross: "מע״מ על מלוא חשבונית הספק" };
const BASIS_TEXT = { ...EXPENSE_VAT_BASIS, no_vat: "בלי מע״מ (הלקוח לא משלם מע״מ על הוצאות)" };
// The two methods side by side, on a supplier invoice of ₪1,000 + VAT.
const basisExample = (rate = 18) => {
  const r = rate / 100;
  const sup = 1000 * (1 + r);
  return `<p class="full sub" id="basis-help"><b>מע״מ על הקרן:</b> המע״מ מחושב על סכום החשבונית לפני המע״מ של הספק.<br>
    <b>מע״מ על מלוא חשבונית הספק:</b> המע״מ מחושב על כל החשבונית, כולל המע״מ של הספק.
    <br>דוגמה: חשבונית ספק של ${money(1000)} + ${rate}% מע״מ = ${money(sup)}.
    <br>על הקרן: ${money(1000)} + ${money(1000 * r)} מע״מ = <b>${money(1000 * (1 + r))}</b> ללקוח.
    <br>על מלוא החשבונית: ${money(sup)} + ${money(sup * r)} מע״מ = <b>${money(sup * (1 + r))}</b> ללקוח.</p>`;
};
// "₪ 450 לדירה לחודש" or "8% משכר הדירה", as the card shows the management fee.
const feeText = (fee, basis) =>
  fee == null ? "—" : basis === "percent_of_rent" ? `${Number(fee)}% משכר הדירה` : `${money(fee)}${basis ? " לדירה לחודש" : ""}`;

function contactDialog(kind, c, onSaved) {
  const input = ([key, col, label, type, required]) => {
    const v = c?.[col];
    // Only the name is needed to open the card; the starred fields complete it.
    const mark = key === "name" ? " (חובה)" : required ? " *" : "";
    if (type === "bool") {
      return `<label>${esc(label + mark)}<select name="${key}"><option value="">—</option>
        <option value="true" ${v === true ? "selected" : ""}>כן</option><option value="false" ${v === false ? "selected" : ""}>לא</option></select></label>`;
    }
    if (type === "company") {
      return `<label>${esc(label)}<select name="${key}"><option value="true" ${v !== false ? "selected" : ""}>תאגיד</option>
        <option value="false" ${v === false ? "selected" : ""}>פרטי</option></select></label>`;
    }
    if (type === "terms") {
      // A value saved before the list existed stays selectable.
      const terms = PAYMENT_TERMS.includes(v) || !v ? PAYMENT_TERMS : [v, ...PAYMENT_TERMS];
      return `<label>${esc(label + mark)}<select name="${key}"><option value="">—</option>${options(
        terms.map((t) => [t, t]),
        v,
      )}</select></label>`;
    }
    if (type === "vatbasis") {
      return `<label>${esc(label)}<select name="${key}"><option value="">—</option>${options(Object.entries(EXPENSE_VAT_BASIS), v)}</select></label>` + basisExample();
    }
    if (type === "basis") {
      return `<label>${esc(label)}<select name="${key}"><option value="">—</option>${options(
        Object.entries(FEE_BASIS),
        v,
      )}</select></label>`;
    }
    if (type === "money") {
      return `<label>${esc(label + mark)}<input name="${key}" type="number" step="0.01" min="0" inputmode="decimal" value="${esc(v ?? "")}"></label>`;
    }
    if (type === "textarea") return `<label class="full">${esc(label)}<textarea name="${key}" rows="2">${esc(v ?? "")}</textarea></label>`;
    const attrs = `type="${type}" value="${esc(v ?? "")}" ${key === "name" ? "required" : ""} ${type === "number" ? 'step="0.01" min="0" max="100"' : ""}`;
    return `<label>${esc(label + mark)}<input name="${key}" ${attrs}></label>`;
  };
  const fields = contactFields(kind);
  const d = dialog(
    c ? `עריכת פרטי ${KIND_LABEL[kind]}` : `${KIND_LABEL[kind]} חדש`,
    fields.map(input).join("") + `<p class="full"><small>(חובה) נדרש כדי לפתוח את הכרטיס. * נדרש כדי שהכרטיס יהיה מלא: אפשר לשמור גם בלי, והכרטיס יסומן "לא מלא" עד שישלימו.</small></p>`,
    async (v) => {
      const body = {};
      for (const [key, , , type] of fields) {
        const raw = v[key];
        if (raw === undefined) continue;
        if (type === "bool" || type === "company") body[key] = raw === "" ? null : raw === "true";
        else if (type === "number" || type === "money") body[key] = raw === "" ? null : Number(raw);
        else body[key] = raw.trim() === "" ? null : raw.trim();
      }
      if (c) {
        // Bank details come masked for roles without bank access; never send the mask back.
        for (const k of ["bankName", "bankBranch", "bankAccount"]) if (body[k] === "•••") delete body[k];
        await api("POST", `/contacts/${c.id}`, body);
        toast("הפרטים נשמרו");
        onSaved?.(c.id);
      } else {
        const { id } = await api("POST", "/contacts", { kind, ...body });
        toast("הכרטיס נפתח");
        onSaved?.(id);
      }
    },
    c ? "שמירה" : "פתיחת כרטיס",
  );
  // A percentage cannot exceed 100.
  const form = d.querySelector("form");
  const basis = () => {
    if (form.managementFee) form.managementFee.max = form.managementFeeBasis.value === "percent_of_rent" ? "100" : "";
  };
  form.managementFeeBasis?.addEventListener("change", basis);
  if (form.managementFeeBasis) basis();
  // The basis applies only to a client who pays VAT on expenses.
  const vatBasis = () => {
    const on = form.vatOnExpenses.value === "true";
    form.expenseVatBasis.closest("label").hidden = !on;
    d.querySelector("#basis-help").hidden = !on;
    form.expenseVatBasis.disabled = !on;
  };
  if (form.expenseVatBasis) {
    form.vatOnExpenses.addEventListener("change", vatBasis);
    vatBasis();
  }
}

// ---------- archive ----------

// Active cards or the archive, on top of each list.
const archiveTabs = (base, archived) => `
  <div class="tabs">
    <a class="btn ${archived ? "" : "primary"}" href="#/${base}" title="רשומות שלא הועברו לארכיון, בלי קשר למצב החוזה">לא בארכיון</a>
    <a class="btn ${archived ? "primary" : ""}" href="#/${base}?archived=1">ארכיון</a>
  </div>`;

// Archive, restore, and delete for a card opened by mistake. The server
// decides what is allowed; these buttons only follow it.
function recordActions(rec) {
  const archive = allowed("records.archive");
  const del = allowed("records.delete") && rec.deletable;
  return `
    ${rec.archived_at ? `<div class="missing"><b>בארכיון</b> מאז ${date(rec.archived_at)}. לא מופיע ברשימות ובחיפוש, וההיסטוריה נשמרת.</div>` : ""}
    ${
      archive || del
        ? `<p class="actions">${archive ? `<button class="btn" id="archive">${rec.archived_at ? "החזרה מהארכיון" : "העברה לארכיון"}</button>` : ""}
           ${del ? `<button class="btn" id="delete">מחיקה</button>` : ""}</p>`
        : ""
    }`;
}

function wireRecordActions(type, rec, back) {
  const base = type === "contact" ? "/contacts" : "/properties";
  view.querySelector("#archive")?.addEventListener("click", async () => {
    try {
      await api("POST", `${base}/${rec.id}/archive`, { archived: !rec.archived_at });
      toast(rec.archived_at ? "הוחזר מהארכיון" : "הועבר לארכיון");
      route();
    } catch (err) {
      toast(err.message);
    }
  });
  view.querySelector("#delete")?.addEventListener("click", () =>
    dialog(
      "מחיקת כרטיס",
      `<p class="full">${esc(rec.name ?? rec.address)} יימחק לצמיתות. אפשר למחוק רק כרטיס שנפתח בטעות: אין לו קישורים והוא לא נשלח ל-Planfix.</p>`,
      async () => {
        await api("POST", `${base}/${rec.id}/delete`);
        toast("הכרטיס נמחק");
        location.hash = back;
      },
      "מחיקה",
    ),
  );
}

// Details, missing fields and contact people, on the client, owner and supplier cards.
function contactSection(c) {
  const shown = contactFields(c.kind).filter(([key]) => !["name", "notes", "managementFeeBasis"].includes(key));
  const value = ([key, col, , type]) =>
    key === "managementFee"
      ? esc(feeText(c.management_fee, c.management_fee_basis))
      : type === "vatbasis"
        ? esc(c.vat_on_expenses === false ? "לא רלוונטי (בלי מע״מ על הוצאות)" : EXPENSE_VAT_BASIS[c[col]] ?? "—")
      : type === "money"
        ? (c[col] == null ? "—" : money(c[col]))
        : type === "bool" ? yesNo(c[col]) : type === "company" ? (c[col] ? "תאגיד" : "פרטי") : type === "date" ? date(c[col]) || "—" : esc(c[col] ?? "—");
  const edit = allowed("contacts.manage");
  return `
    ${recordActions(c)}
    ${c.missing.length ? `<div class="missing"><b>כרטיס לא מלא. חסר:</b> ${esc(c.missing.join(" · "))}</div>` : ""}
    <div class="head" style="align-items:center"><h2 style="margin:16px 0 0">פרטים</h2>
      ${edit ? `<button class="btn" id="edit-contact">עריכת פרטים</button>` : ""}</div>
    <div class="facts">${shown.map((f) => `<div><span>${esc(f[2])}</span><b>${value(f)}</b></div>`).join("")}</div>
    ${c.notes ? `<p>${esc(c.notes)}</p>` : ""}
    <h2>אנשי קשר</h2>
    ${
      c.people.length
        ? `<div class="wrap"><table class="table"><thead><tr><th>שם</th><th>תפקיד</th><th>טלפון</th><th>דוא״ל</th>${edit ? "<th></th>" : ""}</tr></thead><tbody>${c.people
            .map(
              (p) => `<tr><td>${esc(p.name)}</td><td>${esc(p.role || "")}</td>
              <td>${p.phone ? `<a href="tel:${esc(p.phone)}">${esc(p.phone)}</a>` : ""}</td>
              <td>${p.email ? `<a href="mailto:${esc(p.email)}">${esc(p.email)}</a>` : ""}</td>
              ${edit ? `<td><button class="btn" data-remove-person="${p.id}">הסרה</button></td>` : ""}</tr>`,
            )
            .join("")}</tbody></table></div>`
        : `<div class="empty">אין אנשי קשר</div>`
    }
    ${edit ? `<p><button class="btn" id="add-person">הוספת איש קשר</button></p>` : ""}`;
}

function wireContact(c) {
  wireRecordActions("contact", c, { client: "#/clients", owner: "#/owners", supplier: "#/suppliers" }[c.kind]);
  view.querySelector("#edit-contact")?.addEventListener("click", () => contactDialog(c.kind, c, () => route()));
  view.querySelector("#add-person")?.addEventListener("click", () =>
    dialog(
      "איש קשר חדש",
      field("name", "שם", "required") + field("role", "תפקיד") + field("phone", "טלפון", 'type="tel"') + field("email", "דוא״ל", 'type="email"'),
      async (v) => {
        await api("POST", `/contacts/${c.id}/people`, {
          name: v.name,
          role: v.role || null,
          phone: v.phone || null,
          email: v.email || null,
        });
        toast("איש הקשר נוסף");
        route();
      },
      "הוספה",
    ),
  );
  view.querySelectorAll("[data-remove-person]").forEach((b) => {
    b.onclick = async () => {
      try {
        await api("POST", `/contacts/${c.id}/people/${b.dataset.removePerson}/remove`);
        toast("איש הקשר הוסר");
      } catch (err) {
        toast(err.message);
      }
      route();
    };
  });
}

async function ownersView(params) {
  const archived = params.get("archived") === "1";
  const rows = await api("GET", `/owners${archived ? "?archived=1" : ""}`);
  view.innerHTML = `
    <div class="head"><div><h1>בעלי דירות</h1><p class="sub">בעלי הדירות שמגלארד שוכרת מהם, ומה חסר בכרטיס של כל אחד.</p></div>
    ${allowed("contacts.manage") ? `<button class="btn primary" id="add">בעל דירה חדש</button>` : ""}</div>
    ${archiveTabs("owners", archived)}
    ${
      rows.length
        ? `<div class="wrap"><table class="table"><thead><tr><th>שם</th><th>ת.ז / ח.פ</th><th>טלפון</th><th>דירות</th><th>כרטיס</th></tr></thead><tbody>${rows
            .map(
              (o) => `<tr class="click" data-href="#/owners/${o.id}" tabindex="0"><td>${esc(o.name)}</td><td>${esc(o.id_number || "")}</td>
              <td>${esc(o.phone || "")}</td><td>${o.properties}</td><td>${cardPill(o.missing)}</td></tr>`,
            )
            .join("")}</tbody></table></div>`
        : `<div class="empty">${archived ? "אין בעלי דירות בארכיון" : "אין בעלי דירות עדיין"}</div>`
    }`;
  view.querySelector("#add")?.addEventListener("click", () => contactDialog("owner", null, (id) => (location.hash = `#/owners/${id}`)));
  clickableRows();
  selectable(view.querySelector(".wrap"), rows, { file: "בעלי-דירות", name: (r) => r.name, actions: contactActions(archived) });
}

async function ownerView(id) {
  const [c, { properties }] = await Promise.all([api("GET", `/contacts/${id}`), api("GET", `/owners/${id}`)]);
  view.innerHTML = `
    ${backLink("owners", "כל בעלי הדירות")}
    <h1>${esc(c.name)}</h1>
    <p class="sub">בעל דירה · ${cardPill(c.missing)}${c.planfix_id ? ` · איש קשר ${c.planfix_id} ב-Planfix` : ""}</p>
    ${contactSection(c)}
    <h2>דירות</h2>
    ${
      properties.length
        ? `<ul>${properties.map((p) => `<li><a href="#/properties/${p.id}">${esc(p.address)}</a> · דירה ${p.base_number}${p.client_name ? ` · ${esc(p.client_name)}` : ""}</li>`).join("")}</ul>`
        : `<div class="empty">אין דירות</div>`
    }`;
  wireContact(c);
}

async function suppliersView(params) {
  const archived = params.get("archived") === "1";
  const rows = await api("GET", `/suppliers${archived ? "?archived=1" : ""}`);
  view.innerHTML = `
    <div class="head"><div><h1>ספקים</h1><p class="sub">ספקים וטכנאים, ועבודות פתוחות אצל כל אחד.</p></div>
    ${allowed("contacts.manage") ? `<button class="btn primary" id="add">ספק חדש</button>` : ""}</div>
    ${archiveTabs("suppliers", archived)}
    ${
      rows.length
        ? `<div class="wrap"><table class="table"><thead><tr><th>ספק</th><th>עבודות פתוחות</th><th>עבודות שנסגרו</th><th>עבודה אחרונה</th><th>כרטיס</th></tr></thead><tbody>${rows
            .map(
              (s) => `<tr class="click" data-href="#/suppliers/${s.id}" tabindex="0"><td>${esc(s.name)}</td><td>${s.open_jobs}</td>
              <td>${s.closed_jobs}</td><td>${s.last_job ? date(s.last_job) : "—"}</td><td>${cardPill(s.missing)}</td></tr>`,
            )
            .join("")}</tbody></table></div>`
        : `<div class="empty">${archived ? "אין ספקים בארכיון" : "עדיין אין ספקים"}</div>`
    }`;
  view.querySelector("#add")?.addEventListener("click", () => contactDialog("supplier", null, (id) => (location.hash = `#/suppliers/${id}`)));
  clickableRows();
  selectable(view.querySelector(".wrap"), rows, { file: "ספקים", name: (r) => r.name, actions: contactActions(archived) });
}

async function supplierView(id, params) {
  const month = /^\d{4}-\d{2}$/.test(params.get("month") || "") ? params.get("month") : today().slice(0, 7);
  const [s, c] = await Promise.all([api("GET", `/suppliers/${id}`), api("GET", `/contacts/${id}`)]);
  view.innerHTML = `
    ${backLink("suppliers", "כל הספקים")}
    <h1>${esc(s.name)}</h1>
    <p class="sub">ספק · ${cardPill(c.missing)}${s.planfix_id ? ` · איש קשר ${s.planfix_id} ב-Planfix` : ""}</p>
    <div class="facts">
      <div><span>עבודות פתוחות</span><b>${s.open_jobs}</b></div>
      <div><span>עבודות שנסגרו</span><b>${s.closed_jobs}</b></div>
      <div><span>זמן ממוצע עד סגירה</span><b>${s.avg_days_to_close == null ? "—" : `${s.avg_days_to_close} ימים`}</b></div>
      <div><span>דירות שעבד בהן</span><b>${s.properties.length}</b></div>
    </div>
    ${contactSection(c)}
    ${allowed("invoices.view") ? `<div id="statement">${await statementSection(id, month)}</div>` : ""}
    <h2>קריאות שירות</h2>${requestsTable(s.requests)}
    ${invoicesTable(s.invoices)}
    <h2>דירות</h2>
    ${s.properties.length ? `<ul>${s.properties.map((p) => `<li><a href="#/properties/${p.id}">${esc(p.address)}</a> · ${p.jobs} קריאות</li>`).join("")}</ul>` : `<div class="empty">עדיין לא</div>`}`;
  wireContact(c);
  view.querySelector("#statement-month")?.addEventListener("change", (e) => {
    if (e.target.value) location.hash = `#/suppliers/${id}?month=${e.target.value}`;
  });
}

async function notificationsView() {
  const rows = await api("GET", "/notifications");
  view.innerHTML = `
    <div class="head"><div><h1>התראות</h1><p class="sub">משימות שהועברו אליך, אישורים, וקריאות חירום.</p></div>
    ${rows.some((n) => !n.read_at) ? `<button class="btn" id="read-all">סימון הכול כנקרא</button>` : ""}</div>
    ${
      rows.length
        ? rows
            .map(
              (n) => `<div class="card ${n.read_at ? "" : "unread"}"><div class="grow">${n.read_at ? "" : "● "}${esc(n.title)}<br>
              <small>${new Date(n.created_at).toLocaleString("he-IL")}</small></div>
              ${n.link ? `<a class="btn" href="${esc(n.link)}" data-read="${n.id}">פתיחה</a>` : ""}</div>`,
            )
            .join("")
        : `<div class="empty">אין התראות</div>`
    }`;
  view.querySelector("#read-all")?.addEventListener("click", async () => {
    await api("POST", "/notifications/read", {});
    route();
  });
  view.querySelectorAll("[data-read]").forEach((a) =>
    a.addEventListener("click", () => api("POST", "/notifications/read", { id: Number(a.dataset.read) }).catch(() => {})),
  );
}

// Values of Planfix field 9978 "אופן טיפול בהוצאה" seen on maglardsand invoices.
const HANDLING = ["לחיוב", "כללי"];
// What happens to the expense after it is taken in.
const HANDLING_LABEL = {
  "לחיוב": "לחיוב הלקוח: ההוצאה תיכנס לחשבון הבא של הלקוח",
  "כללי": "הוצאה כללית של מגלארד: לא מחויבת ללקוח",
};

async function invoiceDialog() {
  const [engagements, supplier] = await Promise.all([api("GET", "/engagements"), contactField("supplier", "ספק", "supplier")]);
  if (!engagements.length) return toast("קודם צריך לקלוט דירה");
  const apartment = apartmentPicker(engagements);
  const d = dialog(
    "קליטת חשבונית ספק",
    apartment.html +
      supplier.html +
      field("invoiceNumber", "מספר חשבונית", "required") +
      field("invoiceDate", "תאריך חשבונית", `type="date" required value="${today()}"`) +
      field("amountNet", "סכום לפני מע״מ (₪)", 'type="number" required min="0" step="0.01"') +
      field("amountVat", "סכום המע״מ בחשבונית (₪, לא אחוז)", 'type="number" required min="0" step="0.01"') +
      `<label>אופן טיפול בהוצאה<select name="handling">${options(HANDLING.map((h) => [h, HANDLING_LABEL[h]]), HANDLING[0])}</select></label>
      <p class="full sub" id="invoice-total"></p>`,
    async (v) => {
      const net = Number(v.amountNet);
      const vat = Number(v.amountVat);
      await api("POST", "/supplier-invoices", {
        engagementId: apartment.value(v),
        supplier: supplier.resolve(v.supplier),
        invoiceNumber: v.invoiceNumber,
        invoiceDate: v.invoiceDate,
        amountNet: net,
        amountVat: vat,
        amountTotal: Math.round((net + vat) * 100) / 100,
        handling: v.handling,
      });
      toast(`החשבונית נקלטה. ${SAVED_NOT_SYNCED}`);
      route();
    },
    "קליטה",
  );
  apartment.wire(d);
  // The total the invoice will carry, before it is taken in.
  const form = d.querySelector("form");
  const total = () => {
    const net = Number(form.amountNet.value || 0);
    const vat = Number(form.amountVat.value || 0);
    const rate = net ? Math.round((vat / net) * 1000) / 10 : 0;
    d.querySelector("#invoice-total").textContent = `סה״כ חשבונית: ${money(Math.round((net + vat) * 100) / 100)}${net ? ` (מע״מ ${rate}%)` : ""}`;
  };
  form.addEventListener("input", total);
  total();
}

// Where an invoice came from: made here (with its sync state), or entered in Planfix and shown read only.
const invoiceSource = (i) =>
  i.source === "planfix"
    ? `${pill(["נקלטה ב-Planfix", ""])} <small>#${i.planfix_task_id}</small>`
    : `${pill(SYNC[i.sync])}${i.planfix_task_id ? ` <small>#${i.planfix_task_id}</small>` : ""}`;
const supplierLink = (i) => (i.supplier_id ? `<a href="#/suppliers/${i.supplier_id}">${esc(i.supplier_name)}</a>` : esc(i.supplier_name || "—"));

async function invoicesView() {
  const rows = await api("GET", "/supplier-invoices");
  const charge = allowed("billing.manage");
  view.innerHTML = `
    <div class="head"><div><h1>חשבוניות ספק</h1><p class="sub">חשבוניות שנקלטו כאן ומצב הסנכרון שלהן, וחשבוניות שנקלטו ישירות ב-Planfix (לקריאה בלבד).</p></div>
    <div class="actions" style="margin:0">
      ${allowed("invoices.create") ? `<button class="btn primary" id="add">קליטת חשבונית</button>` : ""}
      <button class="btn" id="refresh">רענון מ-Planfix</button>
    </div></div>
    ${
      rows.length
        ? `<div class="wrap"><table class="table stack"><thead><tr><th>מספר</th><th>ספק</th><th>דירה</th><th>תאריך</th>
          <th>לפני מע״מ</th><th>סה״כ</th><th>אופן טיפול</th><th>Planfix</th>${charge ? "<th>חיוב ללקוח</th>" : ""}</tr></thead><tbody>${rows
            .map(
              (i) => `<tr><td data-label="מספר">${esc(i.invoice_number || "—")}${i.suspected_duplicate ? ` ${pill(["חשד לכפילות", "warn"])}` : ""}</td><td data-label="ספק">${supplierLink(i)}</td><td data-label="דירה">${apt(i.apartment_code, i.property_id)}</td>
              <td data-label="תאריך">${date(i.invoice_date)}</td><td data-label="לפני מע״מ">${money(i.amount_net)}</td><td data-label="סה״כ">${money(i.amount_total)}</td>
              <td data-label="אופן טיפול">${esc(i.handling || "")}</td><td data-label="Planfix">${invoiceSource(i)}</td>${
                charge
                  ? `<td data-label="חיוב ללקוח">${
                      i.charged_as
                        ? pill([`חויב #${i.charged_as}`, "good"])
                        : i.handling === "לחיוב"
                          ? `<button class="btn" data-charge="${esc(i.id)}">חיוב ללקוח</button>`
                          : ""
                    }</td>`
                  : ""
              }</tr>`,
            )
            .join("")}</tbody></table></div>`
        : `<div class="empty">אין עדיין חשבוניות ספק. חשבונית נקלטת מכאן ("קליטת חשבונית") או מתוך קריאת שירות, וחשבוניות שנקלטו ב-Planfix יופיעו אחרי "רענון מ-Planfix".</div>`
    }`;
  view.querySelector("#add")?.addEventListener("click", invoiceDialog);
  view.querySelectorAll("[data-charge]").forEach((b) =>
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      expenseChargeDialog(b.dataset.charge).catch((err) => toast(err.message));
    }),
  );
  selectable(view.querySelector(".wrap"), rows, {
    file: "חשבוניות-ספק",
    name: (r) => `${r.invoice_number || "—"} · ${r.supplier_name || ""}`,
    actions: [
      {
        label: "מחיקה",
        allowed: "records.delete",
        danger: true,
        id: (r) => r.id,
        // Invoices read from Planfix are not deleted here.
        items: (picked) => picked.filter((r) => r.source === "maglard"),
        ask: (n) => `למחוק לצמיתות ${n} חשבוניות? אפשר למחוק רק חשבונית שנקלטה כאן בטעות, לא נשלחה ל־Planfix ולא שייכת לקריאת שירות.`,
        run: (items) => api("POST", "/bulk/delete", { type: "invoice", ids: items.map((r) => r.id) }),
      },
    ],
  });
  view.querySelector("#refresh").addEventListener("click", async (e) => {
    e.target.disabled = true;
    try {
      const r = await api("POST", "/supplier-invoices/refresh");
      toast(`נקראו ${r.read} חשבוניות מ-Planfix`);
      route();
    } catch (err) {
      toast(err.message);
      e.target.disabled = false;
    }
  });
}

// Charges a supplier invoice on to the client. The server works out the base,
// the VAT and the total by the client's card; the dialog shows them before
// anything is written, and the server opens the charge only for that total.
async function expenseChargeDialog(ref) {
  const p = await api("GET", `/supplier-invoices/${encodeURIComponent(ref)}/charge`);
  const inv = p.invoice;
  const [y, m] = (inv.invoiceDate || today()).split("-");
  const from = `${y}-${m}-01`;
  const to = new Date(Date.UTC(Number(y), Number(m), 0)).toISOString().slice(0, 10);
  const a = p.amounts;
  const key = crypto.randomUUID();
  const facts = `<div class="facts full">
      <div><span>לקוח</span><b>${esc(p.client.name)}</b></div>
      <div><span>דירה</span><b>${esc(p.apartmentCode || "—")}</b></div>
      <div><span>חשבונית ספק</span><b>${esc(inv.invoiceNumber || "—")} · ${esc(inv.supplierName || "")}</b></div>
      <div><span>בחשבונית</span><b>${money(inv.amountNet)} + ${money(inv.amountVat)} מע״מ = ${money(inv.amountTotal)}</b></div>
    </div>`;
  const sum = a
    ? `<div class="full" id="charge-sum">
        <p class="sub">שיטת הלקוח: <b>${esc(BASIS_TEXT[a.basis])}</b></p>
        <div class="facts">
          <div><span>בסיס חיוב</span><b>${money(a.base)}</b></div>
          <div><span>מע״מ לחיוב${a.basis === "no_vat" ? "" : ` (${p.vatRate}%)`}</span><b>${money(a.vat)}</b></div>
          <div><span>סכום סופי ללקוח</span><b>${money(a.total)}</b></div>
        </div></div>`
    : `<div class="missing full"><b>אי אפשר לחייב עדיין:</b> ${esc(p.problem)}
        <a href="#/clients/${p.client.id}">לכרטיס הלקוח</a></div>`;
  const d = dialog(
    "חיוב הלקוח על חשבונית ספק",
    facts +
      (p.chargedAs ? `<div class="missing full">החשבונית כבר חויבה ללקוח (חיוב #${p.chargedAs} ב־Planfix).</div>` : sum) +
      (!p.chargedAs && p.blocked
        ? `<div class="missing full"><b>${p.check.approvalState === "pending" ? "ממתין לאישור חריגה: " : ""}אי אפשר לחייב לפני האישורים</b>
            <ul>${p.check.lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul></div>`
        : "") +
      `<label>סוג חיוב<select name="chargeType">${options(p.chargeTypes.map((t) => [t, t]), "תפעול ואחזקה")}</select></label>` +
      field("periodFrom", "תקופה מתאריך", `type="date" required value="${from}"`) +
      field("periodTo", "עד תאריך", `type="date" required value="${to}"`),
    async (v) => {
      const r = await api("POST", `/supplier-invoices/${encodeURIComponent(ref)}/charge`, {
        chargeType: v.chargeType,
        periodFrom: v.periodFrom,
        periodTo: v.periodTo,
        expectedTotal: a.total,
        requestKey: key,
      });
      toast(`החיוב נפתח ב־Planfix (#${r.planfixTaskId}): ${money(r.total)}`);
      route();
    },
    "פתיחת חיוב",
  );
  d.querySelector(".primary").disabled = !a || !!p.chargedAs || p.blocked;
}

// The supplier's monthly account: the month's invoices, totals and due dates.
async function statementSection(supplierId, month) {
  const st = await api("GET", `/suppliers/${supplierId}/statement?month=${month}`);
  return `
    <div class="head" style="align-items:end"><h2 style="margin:16px 0 0">חשבון חודשי</h2>
      <label>חודש <input type="month" id="statement-month" value="${month}"></label></div>
    <p class="sub">תנאי תשלום: ${esc(st.supplier.payment_terms || "לא נקבעו")}${st.supplier.payment_terms ? "" : " (בלי תנאי תשלום אין תאריך לתשלום)"}</p>
    ${st.partial ? `<div class="notice" role="note">החשבון כולל רק חשבוניות של דירות שבתחום האחריות שלך, והסיכומים בהתאם.</div>` : ""}
    ${
      st.invoices.length
        ? `<div class="wrap"><table class="table"><thead><tr><th>מספר</th><th>דירה</th><th>תאריך</th><th>לפני מע״מ</th><th>מע״מ</th>
          <th>סה״כ</th><th>לתשלום עד</th><th>מקור</th></tr></thead><tbody>${st.invoices
            .map(
              (i) => `<tr><td>${esc(i.invoice_number || "—")}</td><td>${esc(i.apartment_code || "—")}</td><td>${date(i.invoice_date)}</td>
              <td>${money(i.amount_net)}</td><td>${money(i.amount_vat)}</td><td>${money(i.amount_total)}</td>
              <td>${i.due_on ? date(i.due_on) : "—"}</td><td>${invoiceSource(i)}</td></tr>`,
            )
            .join("")}
            <tr><td colspan="3"><b>סה״כ לחודש</b></td><td><b>${money(st.totals.net)}</b></td><td><b>${money(st.totals.vat)}</b></td>
            <td><b>${money(st.totals.total)}</b></td><td colspan="2"></td></tr></tbody></table></div>`
        : `<div class="empty">אין חשבוניות בחודש הזה</div>`
    }`;
}

// Import of the apartments that already live in Planfix (admin). A dry run
// first shows what would change; only the second button writes.
function importCard() {
  if (!allowed("import.run")) return "";
  return `<div class="card" id="import"><div class="grow"><b>ייבוא מ-Planfix</b><br>
    <small>מביא את כל הלקוחות, בעלי הדירות והספקים (לפי הקבוצה שלהם ב-Planfix), וגם דירות והתקשרויות. הרצה חוזרת מעדכנת ולא יוצרת כפילויות. Planfix לא משתנה.</small>
    <div id="import-result"></div></div>
    <button class="btn" id="import-dry">בדיקה בלי לשמור</button></div>`;
}

// Contacts from a Google Sheets link or a CSV file exported from it (admin).
function sheetCard() {
  if (!allowed("import.run")) return "";
  return `<div class="card" id="sheet"><div class="grow"><b>ייבוא אנשי קשר מגיליון</b><br>
    <small>מקישור ל־Google Sheets (משותף ל"כל מי שיש לו את הקישור") או מקובץ CSV. השורה הראשונה היא כותרות: שם (חובה), סוג, טלפון, דוא״ל, כתובת, ת.ז / ח.פ, הערות.
    איש קשר שכבר קיים מתעדכן רק בשדות ריקים. חדשים נוצרים גם ב־Planfix.</small>
    <form id="sheet-form" class="grid">
      ${field("url", "קישור לגיליון", 'type="url" placeholder="https://docs.google.com/spreadsheets/d/…" dir="ltr"', true)}
      <label class="full">או קובץ CSV<input type="file" name="file" accept=".csv,text/csv"></label>
      <label>סוג, כשאין עמודת "סוג"<select name="kind">${options(
        [["client", "לקוחות"], ["owner", "בעלי דירות"], ["supplier", "ספקים"]],
        "client",
      )}</select></label>
    </form>
    <div id="sheet-result"></div></div>
    <button class="btn" id="sheet-dry">בדיקה בלי לשמור</button></div>`;
}

const KIND_NAME = { client: "לקוח", owner: "בעל דירה", supplier: "ספק" };

function sheetReport(r) {
  const list = (title, items, show) =>
    items.length
      ? `<details${items.length <= 20 ? " open" : ""}><summary>${title}: ${items.length}</summary><ul>${items.map(show).join("")}</ul></details>`
      : "";
  const who = (x) => `<li>שורה ${x.row}: ${esc(x.name)} (${KIND_NAME[x.kind]})</li>`;
  return `<p><b>${r.dryRun ? "בדיקה, שום דבר לא נשמר:" : "הייבוא הסתיים:"}</b> ${r.rows} שורות בגיליון</p>
    ${list(r.dryRun ? "ייווצרו" : "נוצרו", r.created, who)}
    ${list(r.dryRun ? "קיימים, ישלימו שדות ריקים" : "קיימים, הושלמו שדות ריקים", r.updated, who)}
    ${list(r.dryRun ? "לא ייובאו" : "לא יובאו", r.skipped, (x) => `<li>שורה ${x.row}${x.name ? `: ${esc(x.name)}` : ""}. ${esc(x.reason)}</li>`)}
    ${r.dryRun && (r.created.length || r.updated.length) ? `<button class="btn primary" id="sheet-run">ייבוא בפועל</button>` : ""}`;
}

function wireSheet() {
  const box = view.querySelector("#sheet-result");
  if (!box) return;
  const form = view.querySelector("#sheet-form");
  let source = null;
  const run = async (dryRun, btn) => {
    btn.disabled = true;
    try {
      if (dryRun) {
        const file = form.file.files[0];
        const url = form.url.value.trim();
        if (!file && !url) throw new Error("צריך קישור לגיליון או קובץ CSV");
        source = file ? { csv: await file.text() } : { url };
      }
      box.innerHTML = "<p>קורא את הגיליון…</p>";
      const report = await api("POST", "/import/contacts/sheet", { ...source, kind: form.kind.value, dryRun });
      box.innerHTML = sheetReport(report);
      box.querySelector("#sheet-run")?.addEventListener("click", (e) => run(false, e.target));
      if (!dryRun) toast(`נוצרו ${report.created.length} אנשי קשר, עודכנו ${report.updated.length}`);
    } catch (err) {
      box.innerHTML = `<p class="err">${esc(err.message)}</p>`;
    } finally {
      btn.disabled = false;
    }
  };
  // A new source needs a new check before importing.
  form.addEventListener("input", () => (box.innerHTML = ""));
  view.querySelector("#sheet-dry").onclick = (e) => run(true, e.target);
}

function importReport(r) {
  const line = (label, t) => `<li>${label}: ${t.created} חדשים, ${t.updated} עודכנו</li>`;
  const skipped = r.skipped.length
    ? `<p><b>${r.skipped.length} לא ${r.dryRun ? "ייובאו" : "יובאו"}:</b></p><ul>${r.skipped
        .map(
          (s) => `<li>משימה ${planfixLink("task", s.planfixTaskId, s.planfixTaskId)} (${
            s.what === "property" ? "דירה" : "התקשרות"
          })${s.about ? ` <b>${esc(s.about)}</b>` : ""}<br>${esc(s.reason)}${s.fix ? ` <button class="btn" data-fix="${s.planfixTaskId}">תיקון</button>` : ""}</li>`,
        )
        .join("")}</ul>`
    : "";
  const others = r.contactsSkipped?.length
    ? `<details><summary>${r.contactsSkipped.length} אנשי קשר ב־Planfix לא ${r.dryRun ? "ייובאו" : "יובאו"}, כי הם לא בקבוצה Customer, בעלי דירות או Provider</summary><ul>${r.contactsSkipped
        .map((c) => `<li>${planfixLink("contact", c.planfixId, esc(c.name || `איש קשר ${c.planfixId}`))} (${esc(c.group || "בלי קבוצה")})</li>`)
        .join("")}</ul><small>כדי לייבא אותם: לשייך אותם לקבוצה ב־Planfix ולהריץ שוב.</small></details>`
    : "";
  return `<p><b>${r.dryRun ? "בדיקה, שום דבר לא נשמר:" : "הייבוא הסתיים:"}</b></p><ul>
    ${line("אנשי קשר", r.contacts)}${line("דירות", r.properties)}${line("התקשרויות", r.engagements)}</ul>${others}${skipped}
    ${r.dryRun ? `<button class="btn primary" id="import-run">ייבוא בפועל</button>` : ""}`;
}

// Links to Planfix, from the server's own Planfix setting (none when it is not a Planfix address).
const planfixLink = (kind, id, text) =>
  me?.planfixUrl ? `<a href="${me.planfixUrl}/${kind}/${id}" target="_blank" rel="noopener">${text}</a>` : text;

// Completes in Planfix an engagement the import skipped: only the fields that
// changed are sent, then the check runs again.
function fixEngagementDialog(skip, choices, onSaved) {
  const f = skip.fix;
  const people = (list, current) => {
    const all = current && !list.some((c) => c.planfixId === current.planfixId) ? [current, ...list] : list;
    return `<option value="">— לא נבחר —</option>${options(all.map((c) => [String(c.planfixId), c.name]), current ? String(current.planfixId) : "")}`;
  };
  const props = choices.properties;
  const d = dialog(
    `השלמת התקשרות: משימה ${skip.planfixTaskId} ב־Planfix`,
    `<p class="full"><b>${esc(skip.about ?? "")}</b></p><p class="full sub">חסר: ${esc(f.missing.join(", "))}. השדות יעודכנו במשימה ב־Planfix, ואחר כך הבדיקה תרוץ שוב.</p>` +
      `<label class="full">דירה פיזית<select name="propertyTaskId"><option value="">— לא נבחרה —</option>${options(
        props.map((p) => [String(p.planfixTaskId), `${p.baseNumber} — ${p.address}`]),
        f.propertyTaskId ? String(f.propertyTaskId) : "",
      )}</select></label>` +
      field("apartmentCode", "קוד דירה מלא", `value="${esc(f.apartmentCode ?? "")}" maxlength="20"`) +
      field("address", "כתובת מלאה של הנכס", `value="${esc(f.address ?? "")}"`) +
      `<label>בעל דירה<select name="ownerPlanfixId">${people(choices.owners, f.owner)}</select></label>` +
      `<label>לקוח<select name="clientPlanfixId">${people(choices.clients, f.client)}</select></label>` +
      field("startsOn", "תחילת תוקף התקשרות", `type="date" value="${f.startsOn ?? ""}"`) +
      field("endsOn", "סיום תוקף התקשרות", `type="date" value="${f.endsOn ?? ""}"`),
    async (v) => {
      const body = {};
      const text = (k, was) => v[k].trim() && v[k].trim() !== (was ?? "") && (body[k] = v[k].trim());
      const id = (k, was) => v[k] && Number(v[k]) !== (was ?? null) && (body[k] = Number(v[k]));
      id("propertyTaskId", f.propertyTaskId);
      text("apartmentCode", f.apartmentCode);
      text("address", f.address);
      id("ownerPlanfixId", f.owner?.planfixId);
      id("clientPlanfixId", f.client?.planfixId);
      text("startsOn", f.startsOn);
      text("endsOn", f.endsOn);
      if (!Object.keys(body).length) throw new Error("לא שונה אף שדה");
      await api("POST", `/import/engagements/${skip.planfixTaskId}`, body);
      toast(`משימה ${skip.planfixTaskId} עודכנה ב־Planfix`);
      onSaved();
    },
    "עדכון ב־Planfix",
  );
  // Picking the apartment fills its code and address when they are empty.
  const form = d.querySelector("form");
  form.propertyTaskId.addEventListener("change", () => {
    const p = props.find((x) => String(x.planfixTaskId) === form.propertyTaskId.value);
    if (!p) return;
    if (!form.apartmentCode.value) form.apartmentCode.value = String(p.baseNumber);
    if (!form.address.value) form.address.value = p.address;
  });
}

function wireImport() {
  const box = view.querySelector("#import-result");
  if (!box) return;
  const run = async (dryRun, btn) => {
    btn.disabled = true;
    box.innerHTML = "<p>קורא מ-Planfix…</p>";
    try {
      const report = await api("POST", "/import/planfix", { dryRun });
      box.innerHTML = importReport(report);
      box.querySelectorAll("[data-fix]").forEach((b) =>
        b.addEventListener("click", () =>
          fixEngagementDialog(
            report.skipped.find((x) => String(x.planfixTaskId) === b.dataset.fix),
            report.choices,
            () => run(true, view.querySelector("#import-dry")),
          ),
        ),
      );
      box.querySelector("#import-run")?.addEventListener("click", (e) => run(false, e.target));
      if (!dryRun) toast("הייבוא הסתיים");
    } catch (err) {
      box.innerHTML = `<p class="err">${esc(err.message)}</p>`;
    } finally {
      btn.disabled = false;
    }
  };
  view.querySelector("#import-dry").onclick = (e) => run(true, e.target);
}

// Changes made directly in Planfix: the conflicts that wait for a person,
// and what was applied on its own.
function readbackSection(rb) {
  const last = rb.lastRun;
  const when = last ? new Date(last.finished_at).toLocaleString("he-IL") : "עדיין לא";
  const resolver = allowed("sync.resolve");
  return `<h2>שינויים שנעשו ב-Planfix</h2>
    <div class="next"><div class="grow" style="flex:1">בדיקה אחרונה: ${esc(when)}${
      last ? (last.ok ? ` · נבדקו ${last.checked} רשומות` : ` · ${pill(["נכשלה", "bad"])} ${esc(last.error || "")}`) : ""
    }${last?.new_in_planfix ? ` · ${last.new_in_planfix} רשומות קיימות רק ב-Planfix (אפשר לייבא)` : ""}</div>
      ${allowed("sync.retry") ? `<button class="btn" id="readback-run">לבדוק עכשיו</button>` : ""}</div>
    ${
      rb.open.length
        ? rb.open
            .map(
              (c) => `<div class="card"><div class="grow"><b>${esc(c.entity_label || "")}</b> · ${esc(FIELD_LABEL[c.field] || c.field)}<br>
              במערכת: <b>${esc(c.local_label)}</b> · ב-Planfix: <b>${esc(c.remote_label)}</b><br><small>${esc(c.note || "")}</small></div>
              ${
                resolver
                  ? `<button class="btn primary" data-choice="remote" data-change="${c.id}">לקבל מ-Planfix</button>
                     <button class="btn" data-choice="local" data-change="${c.id}">להשאיר ולעדכן את Planfix</button>`
                  : ""
              }</div>`,
            )
            .join("")
        : `<div class="empty">אין התנגשויות שממתינות להחלטה</div>`
    }
    ${
      rb.recent.length
        ? `<details><summary>שינויים אחרונים (${rb.recent.length})</summary><div class="wrap"><table class="table"><thead><tr><th>רשומה</th><th>שדה</th><th>היה</th><th>עכשיו ב-Planfix</th><th>מה נעשה</th><th>מתי</th></tr></thead><tbody>${rb.recent
            .map(
              (c) => `<tr><td>${esc(c.entity_label || "")}</td><td>${esc(FIELD_LABEL[c.field] || c.field)}</td><td>${esc(c.local_label)}</td>
              <td>${esc(c.remote_label)}</td><td>${esc(
                { applied: "נקלט אוטומטית", took_remote: "התקבל מ-Planfix", kept_local: "נשאר ערך המערכת", settled: "הערכים התיישרו" }[c.status],
              )}${c.resolved_by_name ? ` · ${esc(c.resolved_by_name)}` : ""}</td><td>${new Date(c.updated_at).toLocaleString("he-IL")}</td></tr>`,
            )
            .join("")}</tbody></table></div></details>`
        : ""
    }`;
}

function wireReadback() {
  view.querySelector("#readback-run")?.addEventListener("click", async (e) => {
    e.target.disabled = true;
    try {
      const r = await api("POST", "/readback/run");
      toast(r.skipped ? "בדיקה אחרת כבר רצה" : `נבדק. נקלטו ${r.applied}, להחלטה ${r.conflicts}`);
    } catch (err) {
      toast(err.message);
    }
    route();
  });
  view.querySelectorAll("[data-change]").forEach((b) => {
    b.onclick = async () => {
      try {
        await api("POST", `/readback/changes/${b.dataset.change}`, { choice: b.dataset.choice });
        toast(b.dataset.choice === "remote" ? "הערך מ-Planfix נקלט" : "נשאר ערך המערכת, ו-Planfix יעודכן");
      } catch (err) {
        toast(err.message);
      }
      route();
    };
  });
}

async function syncView() {
  const [{ jobs }, rb, operations] = await Promise.all([api("GET", "/sync/status"), api("GET", "/readback"), api("GET", "/sync/operations")]);
  const tone = SYNC_STATE;
  view.innerHTML = `
    <h1>סנכרון Planfix</h1><p class="sub">כל פעולה נשמרת קודם כאן ונשלחת ל-Planfix ברקע. פעולה שנכשלה אפשר לשלוח שוב.
      פעולה שתוצאתה לא ידועה (Planfix אולי ביצע אותה והתשובה לא הגיעה) לא נשלחת שוב עד שמבררים אותה, כדי לא ליצור כפילות.</p>
    ${operationsSection(operations)}
    ${readbackSection(rb)}
    ${importCard()}
    ${sheetCard()}
    <h2>שליחות ל-Planfix</h2>
    ${
      jobs.length
        ? `<div class="wrap"><table class="table"><thead><tr><th>פעולה</th><th>מצב</th><th>ניסיונות</th><th>שגיאה</th><th>עודכן</th><th></th></tr></thead><tbody>${jobs
            .map(
              (j) => `<tr><td>${esc(JOB[j.job_type] || j.job_type)}</td><td>${pill(tone[j.status])}</td><td>${j.attempts}</td>
              <td><small>${esc(j.last_error || "")}</small></td><td>${new Date(j.updated_at).toLocaleString("he-IL")}</td>
              <td>${j.status === "failed" && allowed("sync.retry") ? `<button class="btn" data-retry="${j.id}">שליחה חוזרת</button>` : j.status === "unknown" ? `<small>ממתין לבירור למעלה</small>` : ""}</td></tr>`,
            )
            .join("")}</tbody></table></div>`
        : `<div class="empty">עדיין לא נשלח דבר ל-Planfix</div>`
    }`;
  wireImport();
  wireSheet();
  wireReadback();
  wireOperations(operations);
  view.querySelectorAll("[data-retry]").forEach((b) => {
    b.onclick = async () => {
      b.disabled = true;
      try {
        await api("POST", `/sync/${b.dataset.retry}/retry`);
        toast("נשלח שוב לתור");
        route();
      } catch (err) {
        toast(err.message);
        b.disabled = false;
      }
    };
  });
}

// Writes to Planfix: those waiting for a check first, each with its history.
function operationsSection(list) {
  const open = list.filter((o) => o.status === "unknown" || o.stale);
  const rows = (items) =>
    items
      .map((o) => {
        const state = o.stale ? ["בטיפול זמן רב: התהליך כנראה נעצר", "bad"] : SYNC_STATE[o.status];
        const found = o.result?.id ? ` · ${planfixLink(o.kind === "create_contact" ? "contact" : "task", o.result.id, `#${o.result.id}`)}` : "";
        const actions =
          o.status === "unknown" && allowed("sync.resolve")
            ? `${o.lookup ? `<button class="btn" data-op-lookup="${o.id}">חיפוש ב־Planfix</button>` : ""}
               <button class="btn" data-op-found="${o.id}">נמצא ב־Planfix</button>
               <button class="btn" data-op-none="${o.id}">לא נוצר</button>`
            : "";
        return `<tr><td>${esc(OP_KIND[o.kind] || o.kind)}<br><small>${esc(o.entity)}</small></td><td>${pill(state)}${found}</td>
          <td>${o.attempts}</td><td><small>${esc(o.last_error || "")}</small>
          ${o.lookup ? `<br><small>לחיפוש: תבנית ${o.lookup.template}, בשם "${esc(o.lookup.name)}", בתיאור "op ${o.id}"</small>` : ""}
          <details><summary><small>יומן (${o.events.length})</small></summary><ul class="timeline">${o.events
            .map((e) => `<li>${esc(OP_EVENT[e.action] || e.action)}${e.by ? ` · ${esc(e.by)}` : ""}${e.detail?.note ? `: ${esc(e.detail.note)}` : ""}${
              e.detail?.found ? ` · נמצאו ${e.detail.found.length}` : ""
            } <small>${new Date(e.at).toLocaleString("he-IL")}</small></li>`)
            .join("")}</ul></details></td>
          <td>${new Date(o.updated_at).toLocaleString("he-IL")}</td><td>${actions}</td></tr>`;
      })
      .join("");
  const table = (items) => `<div class="wrap"><table class="table"><thead><tr><th>פעולה</th><th>מצב</th><th>ניסיונות</th><th>פרטים</th><th>עודכן</th><th></th></tr></thead>
    <tbody>${rows(items)}</tbody></table></div>`;
  return `<h2>פעולות לבירור ${open.length ? pill([String(open.length), "bad"]) : ""}</h2>
    ${
      open.length
        ? `<p class="sub">לא ידוע אם Planfix ביצע את הפעולות האלה. המערכת מחפשת אותן ב־Planfix (קריאה בלבד). מה שלא נמצא אוטומטית מחכה להחלטה:
            לבדוק ב־Planfix לפי השם והסימון שבתיאור, ואז לסמן "נמצא" עם מספר המשימה, או "לא נוצר" כדי לאפשר שליחה חוזרת.</p>${table(open)}`
        : `<div class="empty">אין פעולות שממתינות לבירור</div>`
    }
    <details><summary>כל הכתיבות ל־Planfix (${list.length})</summary>${list.length ? table(list) : ""}</details>`;
}

function wireOperations(list) {
  const done = (msg) => {
    toast(msg);
    route();
  };
  view.querySelectorAll("[data-op-lookup]").forEach((b) => {
    b.onclick = async () => {
      b.disabled = true;
      try {
        const r = await api("POST", `/sync/operations/${b.dataset.opLookup}/lookup`);
        done(r.status === "succeeded" ? "נמצא ב־Planfix. הפעולה סומנה כהצליחה." : r.found?.length > 1 ? `נמצאו ${r.found.length} משימות: צריך להחליט ידנית` : "לא נמצא ב־Planfix");
      } catch (err) {
        toast(err.message);
        b.disabled = false;
      }
    };
  });
  const decide = (id, decision) =>
    dialog(
      decision === "found" ? "הפעולה נמצאה ב־Planfix" : "הפעולה לא נוצרה ב־Planfix",
      (decision === "found" ? field("planfixId", "מספר המשימה ב־Planfix", 'type="number" min="1" required') : "") +
        `<label class="full">מה נבדק (נשמר ביומן)<textarea name="note" rows="2" required></textarea></label>` +
        (decision === "found"
          ? ""
          : `<p class="full sub">אחרי הסימון הפעולה תישלח שוב כשתבוקש. אם היא בכל זאת קיימת ב־Planfix, תיווצר כפילות: כדאי לחפש לפני הסימון.</p>`),
      async (v) => {
        await api("POST", `/sync/operations/${id}/decide`, {
          decision,
          note: v.note,
          ...(decision === "found" ? { planfixId: Number(v.planfixId) } : {}),
        });
        done("ההחלטה נשמרה ביומן");
      },
      "שמירה",
    );
  view.querySelectorAll("[data-op-found]").forEach((b) => (b.onclick = () => decide(b.dataset.opFound, "found")));
  view.querySelectorAll("[data-op-none]").forEach((b) => (b.onclick = () => decide(b.dataset.opNone, "not_created")));
}

// ---------- login ----------

function showLogin() {
  if (document.getElementById("login")) return;
  document.body.innerHTML = `<main class="login">
    <form id="login" novalidate>
      <h1>MAGLARD OS</h1><p class="sub">כניסה למערכת</p>
      <label>אימייל<input name="email" type="email" autocomplete="username" required aria-describedby="email-err"><span class="ferr" id="email-err"></span></label>
      <label>סיסמה<input name="password" type="password" autocomplete="current-password" required aria-describedby="password-err"><span class="ferr" id="password-err"></span></label>
      <div class="err" role="alert"></div>
      <button class="btn primary">כניסה</button>
      <p class="sub" style="margin:0">שכחת סיסמה? פנה למנהל המערכת, והוא יקבע לך סיסמה חדשה.</p>
    </form></main>`;
  const form = document.getElementById("login");
  form.querySelector("input").focus();
  const check = (input) => {
    const msg = !input.value.trim()
      ? input.name === "email" ? "צריך למלא אימייל" : "צריך למלא סיסמה"
      : input.validity.typeMismatch ? "האימייל לא תקין, למשל name@example.com" : "";
    form.querySelector(`#${input.name}-err`).textContent = msg;
    input.setAttribute("aria-invalid", msg ? "true" : "false");
    return !msg;
  };
  form.querySelectorAll("input").forEach((i) => i.addEventListener("input", () => i.getAttribute("aria-invalid") === "true" && check(i)));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    form.querySelector(".err").textContent = "";
    const bad = [...form.querySelectorAll("input")].filter((i) => !check(i));
    if (bad.length) return bad[0].focus();
    try {
      await api("POST", "/auth/login", Object.fromEntries(new FormData(form)));
      location.reload();
    } catch (err) {
      form.querySelector(".err").textContent = err.message;
    }
  });
}


// ---------- clients and properties ----------

const period = (e) => `${date(e.starts_on)} עד ${date(e.ends_on)}`;
const activePill = (e) => (e.active ? pill(["בתוקף", "good"]) : pill([new Date(e.ends_on) < new Date() ? "הסתיים" : "עתידי", ""]));

function requestsTable(rows) {
  if (!rows.length) return `<div class="empty">אין קריאות שירות</div>`;
  return `<div class="wrap"><table class="table"><thead><tr><th>נושא</th><th>דירה</th><th>סטטוס</th><th>ספק</th><th>נפתחה</th></tr></thead><tbody>${rows
    .map(
      (r) => `<tr><td><a href="#/requests/${r.id}">${esc(r.subject)}</a> ${urgencyPill(r.urgency)}</td><td>${apt(r.apartment_code, r.property_id)}</td>
      <td>${pill(STATUS[r.status])}</td><td>${esc(r.supplier_name || "")}</td><td>${date(r.created_at)}</td></tr>`,
    )
    .join("")}</tbody></table></div>`;
}

function invoicesTable(rows) {
  if (!allowed("invoices.view")) return "";
  return `<h2>חשבוניות ספק</h2>${
    rows.length
      ? `<div class="wrap"><table class="table"><thead><tr><th>מספר</th><th>ספק</th><th>דירה</th><th>תאריך</th>${
          allowed("amounts.view") ? "<th>סה״כ</th>" : ""
        }<th>אופן טיפול</th></tr></thead><tbody>${rows
          .map(
            (i) => `<tr><td>${esc(i.invoice_number)}</td><td>${esc(i.supplier_name)}</td><td>${apt(i.apartment_code, i.property_id)}</td>
            <td>${date(i.invoice_date)}</td>${allowed("amounts.view") ? `<td>${money(i.amount_total)}</td>` : ""}<td>${esc(i.handling)}</td></tr>`,
          )
          .join("")}</tbody></table></div>`
      : `<div class="empty">אין חשבוניות</div>`
  }`;
}

// What an engagement still lacks, in the words an employee would use.
function missingFor(e) {
  const gaps = [];
  if (!e.move_in_on) gaps.push("תאריך כניסה");
  if (allowed("amounts.view") && e.monthly_rent == null) gaps.push("שכר דירה");
  return gaps;
}

async function clientsView(params) {
  const archived = params.get("archived") === "1";
  const rows = await api("GET", `/clients${archived ? "?archived=1" : ""}`);
  view.innerHTML = `
    <div class="head"><div><h1>לקוחות</h1><p class="sub">התאגידים שמגלארד מנהלת עבורם דירות.</p></div>
    ${allowed("contacts.manage") ? `<button class="btn primary" id="add">קליטת לקוח</button>` : ""}</div>
    ${archiveTabs("clients", archived)}
    ${
      rows.length
        ? `<div class="wrap"><table class="table"><thead><tr><th>לקוח</th><th>דירות בתוקף</th><th>כל הדירות</th><th>קריאות פתוחות</th><th>כרטיס</th></tr></thead><tbody>${rows
            .map(
              (c) => `<tr class="click" data-href="#/clients/${c.id}" tabindex="0"><td>${esc(c.name)}</td><td>${c.active_apartments}</td>
              <td>${c.apartments}</td><td>${c.open_requests ?? 0}</td><td>${cardPill(c.missing)}</td></tr>`,
            )
            .join("")}</tbody></table></div>`
        : `<div class="empty">${archived ? "אין לקוחות בארכיון" : "אין לקוחות עדיין"}</div>`
    }`;
  view.querySelector("#add")?.addEventListener("click", () => contactDialog("client", null, (id) => (location.hash = `#/clients/${id}`)));
  clickableRows();
  selectable(view.querySelector(".wrap"), rows, { file: "לקוחות", name: (r) => r.name, actions: contactActions(archived) });
}

async function clientView(id) {
  const [c, details] = await Promise.all([api("GET", `/clients/${id}`), api("GET", `/contacts/${id}`)]);
  const active = c.engagements.filter((e) => e.active);
  const openReqs = c.requests.filter((r) => r.status !== "closed");
  const gaps = active.flatMap((e) => missingFor(e).map((g) => `${e.apartment_code}: ${g}`));
  view.innerHTML = `
    ${backLink("clients", "כל הלקוחות")}
    <div class="head"><div><h1>${esc(c.name)}</h1><p class="sub">לקוח · ${cardPill(details.missing)}${c.planfix_id ? ` · איש קשר ${c.planfix_id} ב-Planfix` : ""}</p></div>
    ${allowed("requests.manage") && active.length ? `<button class="btn primary" id="new-req">פתיחת קריאת שירות</button>` : ""}</div>
    ${c.partial ? `<div class="notice" role="note">מוצג חלק מהלקוח: רק הדירות שבתחום האחריות שלך. חיובים וחשבונות של הלקוח כולו פתוחים למי שהלקוח כולו בתחום שלו.</div>` : ""}
    ${gaps.length ? `<div class="missing"><b>מה חסר בדירות:</b> ${esc(gaps.join(" · "))}</div>` : ""}
    <div class="facts">
      <div><span>דירות בתוקף</span><b>${active.length}</b></div>
      <div><span>קריאות פתוחות</span><b>${openReqs.length}</b></div>
      ${allowed("amounts.view") ? `<div><span>שכ״ד חודשי בדירות בתוקף</span><b>${money(active.reduce((t, e) => t + Number(e.monthly_rent || 0), 0))}</b></div>` : ""}
    </div>
    ${contactSection(details)}
    <h2>דירות</h2>
    ${
      c.engagements.length
        ? `<div class="wrap"><table class="table"><thead><tr><th>קוד</th><th>כתובת</th><th>בעל דירה</th><th>תקופה</th>${
            allowed("amounts.view") ? "<th>שכ״ד</th>" : ""
          }<th></th></tr></thead><tbody>${c.engagements
            .map(
              (e) => `<tr><td>${esc(e.apartment_code)}</td><td><a href="#/properties/${e.property_id}">${esc(e.address)}</a></td>
              <td>${esc(e.owner_name)}</td><td>${period(e)}</td>${allowed("amounts.view") ? `<td>${money(e.monthly_rent)}</td>` : ""}
              <td>${activePill(e)}</td></tr>`,
            )
            .join("")}</tbody></table></div>`
        : `<div class="empty">אין דירות</div>`
    }
    <h2>קריאות שירות</h2>${requestsTable(c.requests)}
    ${invoicesTable(c.invoices)}
    ${allowed("billing.view") && !c.partial ? `<div id="billing">${await billingSection(id)}</div>` : ""}`;
  view.querySelector("#new-req")?.addEventListener("click", () =>
    newRequestDialog(active.length === 1 ? active[0].id : undefined, id),
  );
  wireBilling(id);
  wireContact(details);
}

// The client's contracts, charges and accumulated bills as Planfix computes
// them. Read only: amounts are changed in Planfix.
const span = (from, to) => (from || to ? `${date(from)} עד ${date(to)}` : "—");
const chargesTable = (rows, status = true, edit = false) =>
  `<div class="wrap"><table class="table"><thead><tr><th>דירה</th><th>סוג</th><th>תקופה</th><th>לפני מע״מ</th><th>מע״מ</th>
    <th>סה״כ</th><th>התקבל</th><th>יתרה</th>${status ? "<th>סטטוס</th>" : ""}${edit ? "<th></th>" : ""}</tr></thead><tbody>${rows
      .map(
        (c) => `<tr><td>${apt(c.apartment_code, c.property_id)}</td><td>${esc(c.charge_type || c.name)}${Number(c.amount_total) < 0 ? ` ${pill(["זיכוי", ""])}` : ""}</td><td>${span(c.period_from, c.period_to)}</td>
        <td>${money(c.amount_net)}</td><td>${money(c.amount_vat)}</td><td>${money(c.amount_total)}</td><td>${money(c.received)}</td>
        <td><b>${money(c.balance)}</b></td>${status ? `<td>${esc(c.status || "")}</td>` : ""}${
          edit ? `<td>${Number(c.received || 0) || c.refunded ? "" : `<button class="btn" data-amount="${c.planfix_task_id}">תיקון סכום</button>`}</td>` : ""
        }</tr>`,
      )
      .join("")}</tbody></table></div>`;

const CREDIT_STATE = {
  open: ["פתוח: חייבים ללקוח", "warn"],
  partly_refunded: ["הוחזר חלקית", "warn"],
  refunded: ["הוחזר ללקוח", "good"],
  offset: ["קוזז בחשבון", "good"],
};

// Credits apart from charges: the charge each corrects, and whether the money
// was offset on a bill or paid back, with the refund's details.
function creditsTable(credits) {
  if (!credits.length) return "";
  const manage = allowed("billing.manage");
  return `<h3>זיכויים והחזרים ללקוח</h3>
    <div class="wrap"><table class="table stack"><thead><tr><th>זיכוי</th><th>חיוב מקורי</th><th>סיבה</th><th>סכום</th>
      <th>מצב</th><th>החזרים שבוצעו</th><th>נשאר להחזיר</th>${manage ? "<th></th>" : ""}</tr></thead><tbody>${credits
      .map(
        (c) => `<tr><td data-label="זיכוי">${apt(c.apartment_code, c.property_id)} · ${esc(c.charge_type || c.name)}</td>
        <td data-label="חיוב מקורי">${c.original ? `${esc(c.original.name)} (${money(c.original.amount_total)})` : "—"}</td>
        <td data-label="סיבה">${esc(c.reason || "לא נרשמה")}</td><td data-label="סכום">${money(c.amount)}</td>
        <td data-label="מצב">${pill(CREDIT_STATE[c.state])}</td>
        <td data-label="החזרים שבוצעו">${
          c.refunds.length
            ? c.refunds
                .map((r) => `${money(r.amount)} · ${date(r.paid_on)} · ${esc(r.method)} · ${esc(r.reference)}${r.recorded_by_name ? ` · נרשם על ידי ${esc(r.recorded_by_name)}` : ""}`)
                .join("<br>")
            : "—"
        }</td>
        <td data-label="נשאר להחזיר"><b>${money(c.remaining)}</b></td>${
          manage ? `<td>${c.remaining > 0 ? `<button class="btn" data-refund="${c.planfix_task_id}">רישום החזר</button>` : ""}</td>` : ""
        }</tr>`,
      )
      .join("")}</tbody></table></div>
    <p class="sub">זיכוי פתוח מקוזז בחשבון הבא, או מוחזר ללקוח ונרשם כאן. אחת משתיים, כדי שלא ייספר פעמיים.</p>`;
}

function refundDialog(clientId, c) {
  const key = crypto.randomUUID();
  dialog(
    `רישום החזר ללקוח: ${c.apartment_code || ""} ${c.charge_type || ""}`,
    `<p class="full sub">זיכוי ${money(c.amount)}${c.refunded ? `, כבר הוחזרו ${money(c.refunded)}` : ""}. רושמים אחרי שהכסף יצא בפועל.</p>` +
      field("amount", "סכום שהוחזר (₪)", `type="number" required min="0.01" step="0.01" max="${c.remaining}" value="${c.remaining}"`) +
      field("paidOn", "תאריך ההחזר", `type="date" required value="${today()}" max="${today()}"`) +
      `<label>אמצעי ההחזר<select name="method">${options(REFUND_METHODS.map((m) => [m, m]), "העברה בנקאית")}</select></label>` +
      field("reference", "אסמכתה (מספר העברה, צ׳ק או קבלה)", "required"),
    async (v) => {
      await api("POST", `/clients/${clientId}/credits/${c.planfix_task_id}/refunds`, {
        amount: Number(v.amount),
        paidOn: v.paidOn,
        method: v.method,
        reference: v.reference,
        requestKey: key,
      });
      toast("ההחזר נרשם, והיתרה עודכנה ב־Planfix");
      view.querySelector("#billing").innerHTML = await billingSection(clientId);
      wireBilling(clientId);
    },
    "רישום החזר",
  );
}

let billing = null;
async function billingSection(clientId) {
  const b = (billing = await api("GET", `/clients/${clientId}/billing`));
  const canCharge = allowed("billing.manage") && b.linked && b.apartments.length;
  const head = `<div class="head" style="align-items:end"><h2 style="margin:16px 0 0">חיובים וחשבונות</h2>
    <div class="actions" style="margin:0">${canCharge ? `<button class="btn primary" id="new-charge">חיוב חדש</button>` : ""}
    ${allowed("billing.manage") && b.linked && b.contracts.length ? `<button class="btn primary" id="rent-bill">חשבון שכירות לחודש</button><button class="btn" id="rent-charges">חיובי שכירות</button>` : ""}
    ${allowed("billing.manage") && b.unbilled.length ? `<button class="btn primary" id="issue-bill">הפקת חשבון</button>` : ""}
    <button class="btn" id="billing-refresh">רענון מ־Planfix</button></div></div>
    <p class="sub">הסכומים מחושבים ונשמרים ב־Planfix. חיוב שעוד לא נכלל בחשבון אפשר לתקן כאן, ועל חיוב ששולם פותחים זיכוי.${
      b.readAt ? ` נקרא לאחרונה: ${new Date(b.readAt).toLocaleString("he-IL")}` : ""
    }</p>`;
  if (!b.linked) return `${head}<div class="empty">הלקוח עוד לא נשלח ל־Planfix, ולכן אין לו חיובים שם</div>`;
  return `${head}
    <div class="facts">
      <div><span>הלקוח חייב (יתרת חיובים)</span><b>${money(b.totals.owedByClient)}</b></div>
      <div><span>זיכויים שעוד לא קוזזו או הוחזרו</span><b>${money(b.totals.owedToClient)}</b></div>
      <div><span>הוחזר ללקוח</span><b>${money(b.totals.refunded)}</b></div>
      <div><span>יתרה לגבייה ב־Planfix</span><b>${money(b.totals.balance)}</b></div>
      <div><span>חיובים שעוד לא נכללו בחשבון</span><b>${b.unbilled.length} · ${money(b.totals.unbilled)}</b></div>
      <div><span>חשבונות מצטברים</span><b>${b.bills.filter((x) => !x.cancelled_at).length}</b></div>
    </div>
    <h3>חוזי שכירות ללקוח</h3>
    <div id="contracts">${contractsTable(b)}</div>
    <h3>חיובים שעוד לא נכללו בחשבון</h3>
    ${b.unbilled.length ? chargesTable(b.unbilled, true, allowed("billing.manage")) : `<div class="empty">כל החיובים כבר בחשבון</div>`}
    ${creditsTable(b.credits)}
    <h3>חשבונות מצטברים</h3>
    ${
      b.bills.length
        ? `<div class="wrap"><table class="table"><thead><tr><th>חשבון</th><th>תקופה</th><th>סכום</th><th>יתרה לגבייה</th>
          <th>חיובים חסרים</th><th>הוגש</th><th>סטטוס</th>${allowed("billing.manage") ? "<th></th>" : ""}</tr></thead><tbody>${b.bills
            .map((x) =>
              x.cancelled_at
                ? `<tr class="muted"><td>${esc(x.name)}</td><td>${span(x.period_from, x.period_to)}</td><td>—</td><td>—</td><td>—</td><td>—</td>
                   <td>${pill(["בוטל", ""])} ${date(x.cancelled_at)} · ${esc(x.cancel_reason)}</td>${allowed("billing.manage") ? "<td></td>" : ""}</tr>`
                : `<tr class="click" data-href="#/clients/${clientId}/bills/${x.planfix_task_id}" tabindex="0"><td>${esc(x.name)}</td><td>${span(x.period_from, x.period_to)}</td><td>${money(x.computed_total ?? x.amount)}</td>
              <td><b>${money(x.balance)}</b></td><td>${x.missing_charges ? pill([`${x.missing_charges} חסרים`, "warn"]) : "—"}</td>
              <td>${x.submitted_on ? date(x.submitted_on) : "—"}</td><td>${esc(x.status || "")}</td>${
                allowed("billing.manage")
                  ? `<td>${x.submitted_on || x.submission_verified || x.approved ? "" : `<button class="btn" data-cancel-bill="${x.planfix_task_id}">ביטול חשבון</button>`}</td>`
                  : ""
              }</tr>`,
            )
            .join("")}</tbody></table></div>`
        : `<div class="empty">אין חשבונות ב־Planfix</div>`
    }
    ${b.billed.length ? `<details><summary>חיובים שכבר בחשבון (${b.billed.length})</summary>${chargesTable(b.billed)}</details>` : ""}`;
}

// A charge or credit opened in Planfix. The VAT split shown follows Planfix's
// expense-type table; the server makes the same split.
function chargeDialog(clientId) {
  const b = billing;
  const now = today();
  const end = new Date(Date.UTC(Number(now.slice(0, 4)), Number(now.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const key = crypto.randomUUID();
  const apartment = apartmentPicker(
    b.apartments.map((a) => ({ ...a, client_name: b.client.name })),
    b.apartments.length === 1 ? b.apartments[0].id : undefined,
  );
  const d = dialog(
    "חיוב חדש ב־Planfix",
    apartment.html +
      `<label>סוג חיוב<select name="chargeType">${options(b.chargeTypes.map((t) => [t.name, t.name]), b.chargeTypes[0].name)}</select></label>` +
      field("note", "פירוט (לא חובה)", 'maxlength="80" placeholder="למשל: בלון גז"') +
      field("periodFrom", "תקופה מתאריך", `type="date" required value="${now.slice(0, 8)}01"`) +
      field("periodTo", "עד תאריך", `type="date" required value="${end}"`) +
      field("amountTotal", "סכום כולל מע״מ (זיכוי במינוס)", 'type="number" required step="0.01"') +
      `<div class="full grid" id="credit-box" hidden>
        <label>סיבת הזיכוי<select name="creditReason"><option value="">בחר סיבה</option>${options(CREDIT_REASONS.map((r) => [r, r]))}</select></label>
        <label>החיוב שהזיכוי מתקן<select name="creditFor"><option value="">לא קשור לחיוב מסוים</option>${options(
          [...b.unbilled, ...b.billed]
            .filter((c) => Number(c.amount_total) > 0)
            .map((c) => [String(c.planfix_task_id), `${c.apartment_code || ""} · ${c.charge_type || c.name} · ${span(c.period_from, c.period_to)} · ${money(c.amount_total)}`]),
        )}</select></label></div>` +
      `<p class="full sub" id="split"></p>`,
    async (v) => {
      const r = await api("POST", `/clients/${clientId}/charges`, {
        engagementId: apartment.value(v),
        chargeType: v.chargeType,
        note: v.note || undefined,
        periodFrom: v.periodFrom,
        periodTo: v.periodTo,
        amountTotal: Number(v.amountTotal),
        ...(Number(v.amountTotal) < 0 ? { creditReason: v.creditReason || undefined, creditFor: v.creditFor ? Number(v.creditFor) : undefined } : {}),
        requestKey: key,
      });
      toast(`${Number(v.amountTotal) < 0 ? "הזיכוי" : "החיוב"} נפתח ב־Planfix (#${r.planfixTaskId})`);
      view.querySelector("#billing").innerHTML = await billingSection(clientId);
      wireBilling(clientId);
    },
    "פתיחת חיוב",
  );
  const form = d.querySelector("form");
  const showSplit = () => {
    const type = b.chargeTypes.find((t) => t.name === form.chargeType.value);
    const total = Number(form.amountTotal.value);
    const box = d.querySelector("#split");
    const from = { client_rent: "כרטיס הלקוח (מע״מ על שכירות)", client_expenses: "כרטיס הלקוח (מע״מ על הוצאות)", planfix: "טבלת סוגי ההוצאה ב־Planfix", planfix_unverified: "טבלת סוגי ההוצאה ב־Planfix" }[type.source];
    d.querySelector("#credit-box").hidden = !(total < 0);
    form.creditReason.required = total < 0;
    form.querySelector(".primary").disabled = type.vat === null;
    if (type.vat === null)
      box.textContent =
        type.source === "planfix"
          ? `החיוב "${type.name}" לא זמין: סוג החיוב עוד לא נוסף לטבלה "מגלארד — סוגי הוצאה ומע״מ" ב־Planfix. אחרי שיוסיפו אותו שם (כולל "חייבת במע״מ" ו"הגדרת מע״מ אומתה") הוא ייפתח כאן מעצמו.`
          : type.source === "planfix_unverified"
            ? `החיוב "${type.name}" לא זמין: הגדרת המע״מ שלו ב־Planfix עוד לא סומנה "הגדרת מע״מ אומתה".`
            : `ב${from} לא הוגדר אם יש מע״מ. יש להשלים את השדה בכרטיס הלקוח, ואז לפתוח את החיוב.`;
    else if (!total) box.textContent = `${type.vat ? `חייב במע״מ (${b.vatRate}%)` : "לא חייב במע״מ"} לפי ${from}`;
    else {
      const net = type.vat ? Math.round((total / (1 + b.vatRate / 100)) * 100) / 100 : total;
      box.textContent = `לפני מע״מ ${money(net)} · מע״מ ${money(Math.round((total - net) * 100) / 100)} (לפי ${from})`;
    }
  };
  form.addEventListener("input", showSplit);
  // The client's agreed fee fills the amount, until the user types their own.
  const c = b.client;
  let filled = "";
  // A new apartment is charged brokerage or setup, once: has the picked one been?
  const setupCharged = () => {
    const apt = b.apartments.find((a) => a.id === form.engagementId.value);
    return (
      !!apt &&
      [...b.unbilled, ...b.billed].some(
        (x) => x.charge_type === "דמי תיווך והקמה" && x.apartment_code === apt.apartment_code && Number(x.amount_total) > 0,
      )
    );
  };
  const prefill = () => {
    const type = b.chargeTypes.find((t) => t.name === form.chargeType.value);
    const fee =
      type.name === "דמי ניהול" && c.management_fee_basis === "per_apartment"
        ? c.management_fee
        : type.name === "דמי תיווך והקמה"
          ? c.setup_fee
          : null;
    d.querySelector("#fee-hint").textContent =
      type.name === "דמי ניהול" && c.management_fee != null
        ? `לפי כרטיס הלקוח: ${feeText(c.management_fee, c.management_fee_basis)} (לפני מע״מ)`
        : type.name === "דמי תיווך והקמה" && c.setup_fee != null
          ? `דמי הקמה לפי כרטיס הלקוח: ${money(c.setup_fee)} לדירה חדשה (לפני מע״מ). נגבים רק כשלא נגבו דמי תיווך על הדירה.${
              setupCharged() ? " ⚠️ לדירה הזו כבר נפתח חיוב דמי תיווך והקמה." : ""
            }`
          : "";
    if (form.amountTotal.value !== filled) return;
    filled = fee == null || type.vat === null ? "" : String(Math.round(Number(fee) * (type.vat ? 1 + b.vatRate / 100 : 1) * 100) / 100);
    form.amountTotal.value = filled;
  };
  d.querySelector("#split").insertAdjacentHTML("beforebegin", `<p class="full sub" id="fee-hint"></p>`);
  form.chargeType.addEventListener("change", () => {
    prefill();
    showSplit();
  });
  form.addEventListener("input", (e) => e.target !== form.amountTotal && prefill());
  prefill();
  showSplit();
  apartment.wire(d);
}

// An accumulated bill issued in Planfix over the charges picked here. Planfix
// sums them; submitting the bill to the client stays a step in Planfix.
function billDialog(clientId) {
  const b = billing;
  const key = crypto.randomUUID();
  const now = today();
  const end = new Date(Date.UTC(Number(now.slice(0, 4)), Number(now.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const list = b.unbilled.filter((c) => !c.refunded);
  const types = [...new Set(list.map((c) => c.charge_type || "אחר"))];
  const d = dialog(
    "הפקת חשבון מצטבר ב־Planfix",
    field("periodFrom", "תקופה מתאריך", `type="date" required value="${now.slice(0, 8)}01"`) +
      field("periodTo", "עד תאריך", `type="date" required value="${end}"`) +
      `<label>סוג חיוב<select name="type"><option value="">כל הסוגים</option>${options(types.map((t) => [t, t]))}</select></label>` +
      field("q", "חיפוש דירה", 'type="search" placeholder="קוד דירה"') +
      `<label>מוצגים<select name="within"><option value="">כל החיובים הפתוחים</option><option value="1">רק חיובים שבתוך התקופה</option></select></label>` +
      `<p class="actions" style="margin:0;align-self:end"><button type="button" class="btn" id="pick-shown">סימון כל המוצגים</button>
        <button type="button" class="btn" id="unpick-shown">ניקוי המוצגים</button></p>` +
      `<div class="full wrap"><table class="table"><thead><tr><th class="pick"></th><th>דירה</th><th>סוג</th><th>תקופה</th><th>סכום</th></tr></thead><tbody>${list
        .map(
          (c) => `<tr data-row data-type="${esc(c.charge_type || "אחר")}" data-code="${esc(c.apartment_code || "")}" data-from="${c.period_from || ""}" data-to="${c.period_to || ""}">
            <td class="pick"><input type="checkbox" data-charge="${c.planfix_task_id}" data-from="${c.period_from || ""}" data-total="${c.amount_total ?? 0}" aria-label="בחירת חיוב"></td>
            <td>${esc(c.apartment_code || "—")}</td><td>${esc(c.charge_type || c.name)}</td><td>${span(c.period_from, c.period_to)}</td><td>${money(c.amount_total)}</td></tr>`,
        )
        .join("")}</tbody></table></div>
      <p class="full sub" id="bill-total"></p>`,
    async (v) => {
      const charges = [...d.querySelectorAll("[data-charge]:checked")].map((x) => Number(x.dataset.charge));
      const r = await api("POST", `/clients/${clientId}/bills`, { periodFrom: v.periodFrom, periodTo: v.periodTo, charges, requestKey: key });
      toast("החשבון הופק ב־Planfix");
      location.hash = `#/clients/${clientId}/bills/${r.planfixTaskId}`;
    },
    "הפקת חשבון",
  );
  const form = d.querySelector("form");
  const boxes = [...d.querySelectorAll("[data-charge]")];
  const rows = [...d.querySelectorAll("tr[data-row]")];
  // Everything that starts by the end of the period is picked by default.
  const pick = () => boxes.forEach((x) => (x.checked = !x.dataset.from || x.dataset.from <= form.periodTo.value));
  const filter = () => {
    const q = form.q.value.trim();
    for (const tr of rows) {
      const inside = (!tr.dataset.from || tr.dataset.from >= form.periodFrom.value) && (!tr.dataset.to || tr.dataset.to <= form.periodTo.value);
      tr.hidden = (form.type.value && tr.dataset.type !== form.type.value) || (q && !tr.dataset.code.includes(q)) || (form.within.value && !inside);
    }
  };
  const total = () => {
    const picked = boxes.filter((x) => x.checked);
    const hidden = picked.filter((x) => x.closest("tr").hidden).length;
    d.querySelector("#bill-total").textContent = `נבחרו ${picked.length} חיובים · ${money(picked.reduce((t, x) => t + Number(x.dataset.total), 0))}${
      hidden ? ` (מתוכם ${hidden} מוסתרים בסינון)` : ""
    } · Planfix מחשב את הסכום הסופי`;
    d.querySelector(".primary").disabled = !picked.length;
  };
  const shown = () => boxes.filter((x) => !x.closest("tr").hidden);
  d.querySelector("#pick-shown").addEventListener("click", () => (shown().forEach((x) => (x.checked = true)), total()));
  d.querySelector("#unpick-shown").addEventListener("click", () => (shown().forEach((x) => (x.checked = false)), total()));
  form.periodTo.addEventListener("change", () => (pick(), filter(), total()));
  form.periodFrom.addEventListener("change", () => (filter(), total()));
  form.type.addEventListener("change", () => (filter(), total()));
  form.within.addEventListener("change", () => (filter(), total()));
  form.q.addEventListener("input", () => (filter(), total()));
  form.addEventListener("change", total);
  pick();
  filter();
  total();
}

// The monthly rent bill: last month's new apartments by days, this month in
// full, and the apartments that start or end this month by days. The pieces
// not charged yet are opened in Planfix, and one bill gathers them all.
const RENT_GROUPS = [
  ["new", "דירות חדשות שנכנסו בחודש הקודם (יחסי)"],
  ["full", "שכירות מלאה לחודש"],
  ["starting", "דירות שנכנסות החודש (יחסי)"],
  ["ending", "דירות שמסתיימות החודש (יחסי)"],
];
function rentBillDialog(clientId) {
  const key = crypto.randomUUID();
  let plan = null;
  const d = dialog(
    "חשבון שכירות לחודש",
    field("month", "חודש החשבון", `type="month" required value="${today().slice(0, 7)}"`) +
      `<label>סוג<select name="group"><option value="">הכל</option>${options(RENT_GROUPS)}</select></label>` +
      field("q", "חיפוש דירה", 'type="search" placeholder="קוד דירה"') +
      `<p class="full actions" style="margin:0"><button type="button" class="btn" id="pick-shown">סימון כל המוצגים</button>
        <button type="button" class="btn" id="unpick-shown">ניקוי המוצגים</button></p>` +
      `<div class="full" id="rent-bill-plan"></div><p class="full sub" id="rent-bill-sum"></p>`,
    async (v) => {
      const pieces = [...d.querySelectorAll("[data-piece]:checked")].map((x) => ({ contract: Number(x.dataset.contract), from: x.dataset.from }));
      const r = await api("POST", `/clients/${clientId}/rent-bill`, { month: v.month, pieces, requestKey: key });
      toast(`החשבון הופק ב־Planfix עם ${r.charges} חיובים${r.problems.length ? `, ${r.problems.length} חיובים צריכים השלמת סכום ב־Planfix` : ""}`);
      location.hash = `#/clients/${clientId}/bills/${r.planfixTaskId}`;
    },
    "פתיחת החיובים והפקת החשבון",
  );
  const form = d.querySelector("form");
  const box = d.querySelector("#rent-bill-plan");
  const btn = d.querySelector(".primary");
  // A piece can go on the bill unless its charge is on another bill already.
  const goes = (k) => !k.charged || k.open_charges.length;
  const boxes = () => [...d.querySelectorAll("[data-piece]")];
  const shown = () => boxes().filter((x) => !x.closest("tr").hidden && !x.disabled);
  const sum = () => {
    const picked = boxes().filter((x) => x.checked);
    const ks = picked.map((x) => plan.pieces[Number(x.dataset.piece)]);
    d.querySelector("#rent-bill-sum").textContent = plan
      ? `נבחרו ${ks.length} מתוך ${plan.pieces.filter(goes).length} · בערך ${money(ks.reduce((t, k) => t + Number(k.estimate), 0))}. ${ks.filter((k) => !k.charged).length} חיובים חדשים ייפתחו ב־Planfix, שמחשב כל אחד לפי ימים מתוך החוזה.`
      : "";
    btn.disabled = !ks.length;
  };
  const filter = () => {
    const q = form.q.value.trim();
    d.querySelectorAll("[data-group-row]").forEach((tr) => {
      const k = plan.pieces[Number(tr.dataset.groupRow)];
      tr.hidden = (form.group.value && k.group !== form.group.value) || (q && !String(k.apartment_code || "").includes(q));
    });
    d.querySelectorAll("[data-group]").forEach((sec) => (sec.hidden = ![...sec.querySelectorAll("tr[data-group-row]")].some((tr) => !tr.hidden)));
  };
  const load = async () => {
    box.textContent = "בודק…";
    btn.disabled = true;
    try {
      plan = await api("GET", `/clients/${clientId}/rent-bill?month=${form.month.value}`);
      const row = (k) => {
        const i = plan.pieces.indexOf(k);
        return `<tr data-group-row="${i}"${goes(k) ? "" : ' class="muted"'}><td class="pick"><input type="checkbox" data-piece="${i}" data-contract="${k.contract_task_id}" data-from="${k.period_from}"
            ${goes(k) ? "checked" : "disabled"} aria-label="בחירת ${esc(k.apartment_code || "")}"></td><td>${esc(k.apartment_code || "—")}</td><td>${span(k.period_from, k.period_to)}</td>
            <td>${k.days} מתוך ${k.month_days}</td><td>${money(k.monthly_price)}</td><td>${money(k.estimate)}</td>
            <td>${!k.charged ? pill(["ייפתח", "good"]) : k.open_charges.length ? pill(["כבר נפתח", ""]) : pill(["כבר בחשבון אחר", ""])}</td></tr>`;
      };
      box.innerHTML = plan.pieces.length
        ? RENT_GROUPS.map(([g, title]) => {
            const list = plan.pieces.filter((k) => k.group === g);
            return list.length
              ? `<section data-group="${g}"><h4 style="margin:12px 0 4px">${title} · ${list.length}</h4><div class="wrap"><table class="table"><thead><tr><th class="pick"></th><th>דירה</th><th>תקופה</th><th>ימים</th><th>מחיר חודשי</th><th>לפי ימים</th><th></th></tr></thead><tbody>${list
                  .map(row)
                  .join("")}</tbody></table></div></section>`
              : "";
          }).join("")
        : `<p class="sub">אין חוזים עם מחיר חודשי לחודש הזה</p>`;
      filter();
      sum();
    } catch (err) {
      box.textContent = err.message;
    }
  };
  form.month.addEventListener("change", load);
  form.group.addEventListener("change", filter);
  form.q.addEventListener("input", filter);
  box.addEventListener("change", sum);
  d.querySelector("#pick-shown").addEventListener("click", () => (shown().forEach((x) => (x.checked = true)), sum()));
  d.querySelector("#unpick-shown").addEventListener("click", () => (shown().forEach((x) => (x.checked = false)), sum()));
  load();
}

// Cancels a bill not submitted yet: its charges go back to the list of
// charges not on a bill, ready for a new bill over other dates.
function cancelBillDialog(clientId, billId) {
  const x = billing.bills.find((b) => b.planfix_task_id === billId);
  const key = crypto.randomUUID();
  dialog(
    "ביטול חשבון",
    `<p class="full">${esc(x.name)} · ${span(x.period_from, x.period_to)} · ${money(x.computed_total ?? x.amount)}</p>
     <p class="full sub">החשבון יסומן "בוטל" ב־Planfix (לא נמחק), והחיובים שבו יחזרו לרשימת החיובים שעוד לא נכללו בחשבון.
       אחר כך אפשר לפתוח חיובי שכירות לתאריכים אחרים ולהפיק חשבון חדש. חשבון שכבר הוגש ללקוח לא מבטלים.</p>` +
      field("reason", "למה מבטלים", 'required minlength="2" maxlength="200" placeholder="למשל: הפקה מחדש מ־7.10 עד 15.11"', true),
    async (v) => {
      const r = await api("POST", `/clients/${clientId}/bills/${billId}/cancel`, { reason: v.reason, requestKey: key });
      toast(`החשבון בוטל, ${r.charges} חיובים חזרו לרשימה`);
      view.querySelector("#billing").innerHTML = await billingSection(clientId);
      wireBilling(clientId);
    },
    "ביטול החשבון",
  );
}

// Rent from a date to a date, one charge per contract and month piece not yet
// charged. Planfix computes each piece by days from the contract.
function rentDialog(clientId) {
  const key = crypto.randomUUID();
  const d = dialog(
    "חיובי שכירות",
    field("month", "חודש שלם", `type="month" value="${today().slice(0, 7)}"`) +
      `<p class="sub" style="align-self:end">או תקופה בין תאריכים:</p>` +
      field("from", "מתאריך", `type="date" required value="${monthStart(today().slice(0, 7))}"`) +
      field("to", "עד תאריך (כולל)", `type="date" required value="${monthEnd(today().slice(0, 7))}"`) +
      `<div class="full" id="rent-plan"></div>`,
    async (v) => {
      const r = await api("POST", `/clients/${clientId}/rent-charges`, { from: v.from, to: v.to, requestKey: key });
      const problems = r.created.filter((c) => c.problem);
      toast(`נפתחו ${r.created.length} חיובי שכ״ד ב־Planfix${problems.length ? `, ${problems.length} צריכים השלמה ב־Planfix` : ""}`);
      view.querySelector("#billing").innerHTML = await billingSection(clientId);
      wireBilling(clientId);
    },
    "פתיחת חיובים",
  );
  const box = d.querySelector("#rent-plan");
  const load = async () => {
    box.textContent = "בודק…";
    try {
      const f = d.querySelector("form");
      const p = await api("GET", `/clients/${clientId}/rent-charges?from=${f.from.value}&to=${f.to.value}`);
      const todo = p.contracts.filter((k) => !k.charged);
      const sum = todo.reduce((t, k) => t + Number(k.estimate), 0);
      box.innerHTML = p.contracts.length
        ? `<div class="wrap"><table class="table"><thead><tr><th>דירה</th><th>תקופה</th><th>ימים</th><th>מחיר חודשי</th><th>לפי ימים</th><th></th></tr></thead><tbody>${p.contracts
            .map(
              (k) => `<tr${k.charged ? ' class="muted"' : ""}><td>${esc(k.apartment_code || "—")}</td><td>${span(k.period_from, k.period_to)}</td>
                <td>${k.days} מתוך ${k.month_days}</td><td>${money(k.monthly_price)}</td><td>${money(k.estimate)}</td>
                <td>${k.charged ? pill(["כבר חויב", ""]) : pill(["ייפתח", "good"])}</td></tr>`,
            )
            .join("")}</tbody></table></div>
            <p class="sub">${todo.length} חיובים ייפתחו, בערך ${money(sum)}. חודש חלקי מחושב לפי ימים: מחיר חודשי × ימים ÷ ימי החודש. הסכום הסופי של כל חיוב נקבע ב־Planfix מתוך החוזה.</p>`
        : `<p class="sub">אין חוזים עם מחיר חודשי שפעילים בתקופה הזו</p>`;
    } catch (err) {
      box.textContent = err.message;
    }
  };
  const f = d.querySelector("form");
  f.month.addEventListener("change", () => {
    if (!f.month.value) return;
    f.from.value = monthStart(f.month.value);
    f.to.value = monthEnd(f.month.value);
    load();
  });
  f.from.addEventListener("change", () => ((f.month.value = ""), load()));
  f.to.addEventListener("change", () => ((f.month.value = ""), load()));
  load();
}

// One bill as the client receives it, ready to print.
// The client's bill as they receive it: a summary page, then one part per
// section. The bill is cumulative: what is still open from earlier bills is
// carried into the amount due.
async function billView(clientId, billId) {
  const { client, bill, sections, earlier, summary } = await api("GET", `/clients/${clientId}/bills/${billId}`);
  const used = sections.filter((x) => x.rows.length);
  const line = (label, amount, strong = false) =>
    `<tr${strong ? ' class="total"' : ""}><td>${label}</td><td>${strong ? `<b>${money(amount)}</b>` : money(amount)}</td></tr>`;
  view.innerHTML = `
    <p class="no-print"><a href="#/clients/${clientId}">→ ${esc(client.name)}</a></p>
    <section class="bill-page">
      <div class="head"><div><h1>${esc(bill.name)}</h1>
        <p class="sub">${esc(client.name)}${client.id_number ? ` · ח.פ ${esc(client.id_number)}` : ""}${client.address ? ` · ${esc(client.address)}` : ""}${client.ledger_card ? ` · כרטיס ${esc(client.ledger_card)}` : ""}</p>
        <p class="sub">תקופה: ${span(bill.period_from, bill.period_to)}${bill.submitted_on ? ` · הוגש ${date(bill.submitted_on)}` : ""} · ${esc(bill.status || "")}</p></div>
        <button class="btn no-print" id="print">הדפסה</button></div>
      ${bill.missing_charges ? `<div class="missing no-print">ב־Planfix חסרים פרטים ב־${bill.missing_charges} חיובים בחשבון הזה</div>` : ""}
      <h2>דף ריכוז</h2>
      <div class="wrap"><table class="table summary"><tbody>
        ${earlier.length ? line(`יתרה פתוחה מחשבונות קודמים (חויב ${money(summary.previousCharged)}, שולם ${money(summary.previousPaid)})`, summary.previousOpen) : ""}
        ${sections.map((x) => line(esc(x.title), x.total)).join("")}
        ${summary.currentPaid ? line("שולם על חיובי החשבון הזה", -summary.currentPaid) : ""}
        ${line("סה״כ לתשלום", summary.due, true)}
      </tbody></table></div>
      <p class="sub">החשבון מצטבר: כל החיובים עד מועד הוצאת החשבון, פחות התשלומים שהתקבלו. הסכומים כוללים מע״מ.</p>
      ${
        earlier.length
          ? `<h3>חשבונות קודמים</h3><div class="wrap"><table class="table stack"><thead><tr><th>חשבון</th><th>תקופה</th><th>חויב</th><th>שולם</th><th>יתרה פתוחה</th></tr></thead><tbody>${earlier
              .map(
                (x) => `<tr><td data-label="חשבון">${esc(x.name)}</td><td data-label="תקופה">${span(x.period_from, x.period_to)}</td>
                <td data-label="חויב">${money(x.charged)}</td><td data-label="שולם">${money(x.paid)}</td><td data-label="יתרה פתוחה"><b>${money(x.open)}</b></td></tr>`,
              )
              .join("")}</tbody></table></div>`
          : ""
      }
    </section>
    ${
      used.length
        ? used
            .map(
              (x) => `<section class="bill-page"><h2>${esc(x.title)}</h2>
              <div class="wrap"><table class="table stack"><thead><tr><th>דירה</th><th>פירוט</th><th>תקופה</th><th>לפני מע״מ</th><th>מע״מ</th><th>סה״כ</th></tr></thead><tbody>${x.rows
                .map(
                  (c) => `<tr><td data-label="דירה">${esc(c.apartment_code || "—")}${c.new_apartment ? ` ${pill(["דירה חדשה", "good"])}` : ""}</td>
                  <td data-label="פירוט">${esc(c.charge_type || c.name)}${Number(c.amount_total) < 0 ? ` ${pill(["זיכוי", ""])}` : ""}</td>
                  <td data-label="תקופה">${span(c.period_from, c.period_to)}</td><td data-label="לפני מע״מ">${money(c.amount_net)}</td>
                  <td data-label="מע״מ">${money(c.amount_vat)}</td><td data-label="סה״כ">${money(c.amount_total)}</td></tr>`,
                )
                .join("")}
                <tr class="total"><td colspan="3">סה״כ ${esc(x.title)}</td><td data-label="לפני מע״מ">${money(x.net)}</td><td data-label="מע״מ">${money(x.vat)}</td><td data-label="סה״כ ${esc(x.title)}"><b>${money(x.total)}</b></td></tr>
              </tbody></table></div></section>`,
            )
            .join("")
        : `<div class="empty">אין חיובים בחשבון</div>`
    }`;
  view.querySelector("#print").addEventListener("click", () => window.print());
}

// Contracts that ended are hidden until asked for. A contract without a
// monthly price gets no rent charge, so its price can be filled in from here.
let showEndedContracts = false;
function contractsTable(b) {
  if (!b.contracts.length) return `<div class="empty">אין חוזים ב־Planfix</div>`;
  const ended = b.contracts.filter((k) => k.ended).length;
  const shown = b.contracts.filter((k) => showEndedContracts || !k.ended);
  const fill = allowed("billing.manage");
  const price = (k) =>
    k.monthly_price !== null
      ? money(k.monthly_price)
      : `${pill(["חסר", "warn"])}${fill ? ` <button class="btn" data-price="${k.planfix_task_id}">השלמה</button>` : ""}`;
  return `${
    shown.length
      ? `<div class="wrap"><table class="table"><thead><tr><th>דירה</th><th>חוזה</th><th>כניסה ויציאה</th><th>מחיר חודשי</th>
          <th>דמי תיווך והקמה</th><th>פיקדון</th><th>סטטוס</th></tr></thead><tbody>${shown
            .map(
              (k) => `<tr${k.ended ? ' class="muted"' : ""}><td>${k.property_id ? `<a href="#/properties/${k.property_id}">${esc(k.apartment_code || "—")}</a>` : esc(k.apartment_code || "—")}</td>
              <td>${esc(k.name)}</td><td>${span(k.move_in_on, k.move_out_on)}${k.ended ? " · הסתיים" : ""}</td><td>${price(k)}</td>
              <td>${money(k.setup_fee)}</td><td>${money(k.deposit)}</td><td>${esc(k.status || "")}</td></tr>`,
            )
            .join("")}</tbody></table></div>`
      : `<div class="empty">אין חוזים בתוקף</div>`
  }${ended ? `<p><button class="btn" id="toggle-ended">${showEndedContracts ? "הסתרת חוזים שהסתיימו" : ended === 1 ? "הצגת חוזה אחד שהסתיים" : `הצגת ${ended} חוזים שהסתיימו`}</button></p>` : ""}`;
}

function contractPriceDialog(clientId, k) {
  const suggested = k.engagement_rent !== null && k.engagement_rent !== undefined ? Number(k.engagement_rent) : null;
  dialog(
    `מחיר חודשי לחוזה ${k.apartment_code || ""}`,
    `<p class="full sub">${esc(k.name)} · ${span(k.move_in_on, k.move_out_on)}</p>` +
      `<p class="full sub">${
        suggested !== null ? `בהתקשרות של הדירה רשום שכ״ד ${money(suggested)}, והוא מוצע כאן.` : "בהתקשרות של הדירה לא רשום שכ״ד."
      } המחיר יירשם בשדה "מחיר חודשי" של החוזה ב־Planfix, וממנו יחושבו חיובי השכירות.</p>` +
      field("monthlyPrice", "מחיר חודשי (₪)", `type="number" required step="0.01" min="0.01" value="${suggested ?? ""}"`),
    async (v) => {
      await api("POST", `/clients/${clientId}/contracts/${k.planfix_task_id}/price`, { monthlyPrice: Number(v.monthlyPrice) });
      toast("המחיר נרשם בחוזה ב־Planfix");
      view.querySelector("#billing").innerHTML = await billingSection(clientId);
      wireBilling(clientId);
    },
    "רישום ב־Planfix",
  );
}

function wireContracts(clientId) {
  view.querySelector("#toggle-ended")?.addEventListener("click", () => {
    showEndedContracts = !showEndedContracts;
    view.querySelector("#contracts").innerHTML = contractsTable(billing);
    wireContracts(clientId);
  });
  view.querySelectorAll("#contracts [data-price]").forEach((btn) =>
    btn.addEventListener("click", () =>
      contractPriceDialog(clientId, billing.contracts.find((k) => String(k.planfix_task_id) === btn.dataset.price)),
    ),
  );
}

function wireBilling(clientId) {
  wireContracts(clientId);
  view.querySelector("#new-charge")?.addEventListener("click", () => chargeDialog(clientId));
  view.querySelector("#issue-bill")?.addEventListener("click", () => billDialog(clientId));
  view.querySelector("#rent-charges")?.addEventListener("click", () => rentDialog(clientId));
  view.querySelector("#rent-bill")?.addEventListener("click", () => rentBillDialog(clientId));
  view.querySelectorAll("[data-cancel-bill]").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      cancelBillDialog(clientId, Number(btn.dataset.cancelBill));
    }),
  );
  view.querySelectorAll("[data-cancel-bill]").forEach((btn) => btn.addEventListener("keydown", (e) => e.stopPropagation()));
  view.querySelectorAll("#billing [data-amount]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const c = billing.unbilled.find((x) => String(x.planfix_task_id) === btn.dataset.amount);
      dialog(
        `תיקון סכום: ${c.apartment_code || ""} ${c.charge_type || c.name}`,
        `<p class="full sub">סכום נוכחי: ${money(c.amount_total)} · ${span(c.period_from, c.period_to)}</p>` +
          field("amountTotal", "סכום חדש כולל מע״מ", `type="number" required step="0.01" value="${c.amount_total ?? ""}"`) +
          field("reason", "סיבת התיקון", "required", true),
        async (v) => {
          await api("POST", `/clients/${clientId}/charges/${c.planfix_task_id}/amount`, { amountTotal: Number(v.amountTotal), reason: v.reason });
          toast("הסכום תוקן ב־Planfix");
          view.querySelector("#billing").innerHTML = await billingSection(clientId);
          wireBilling(clientId);
        },
        "תיקון",
      );
    }),
  );
  view.querySelectorAll("#billing [data-refund]").forEach((btn) =>
    btn.addEventListener("click", () => refundDialog(clientId, billing.credits.find((x) => String(x.planfix_task_id) === btn.dataset.refund))),
  );
  view.querySelectorAll("#billing tr[data-href]").forEach((tr) => {
    const go = () => (location.hash = tr.dataset.href);
    tr.addEventListener("click", (e) => !e.target.closest("a, button, input, select") && go());
    tr.addEventListener("keydown", (e) => e.key === "Enter" && go());
  });
  const btn = view.querySelector("#billing-refresh");
  btn?.addEventListener("click", async () => {
    btn.disabled = true;
    btn.textContent = "קורא מ־Planfix…";
    try {
      await api("POST", "/billing/refresh");
    } catch (err) {
      toast(err.message);
    }
    view.querySelector("#billing").innerHTML = await billingSection(clientId);
    wireBilling(clientId);
  });
}

async function propertyView(id) {
  const p = await api("GET", `/properties/${id}`);
  const current = p.engagements.find((e) => e.active) || p.engagements[0];
  const gaps = current ? missingFor(current) : ["התקשרות"];
  view.innerHTML = `
    ${backLink("apartments", "כל הדירות")}
    <div class="head"><div><h1>${allowed("apartments.create") && !p.archived_at ? `<a href="#" id="edit-address" title="עריכת פרטים">${esc(p.address)}</a>` : esc(p.address)}</h1>
      <p class="sub">דירה ${p.base_number} · ${current ? activePill(current) : pill(["אין התקשרות", "warn"])}
      ${p.planfix_task_id ? ` · משימה ${p.planfix_task_id} ב-Planfix` : ""}</p></div>
    <div class="actions" style="margin:0">
      ${allowed("requests.manage") && current && !p.archived_at ? `<button class="btn primary" id="new-req">פתיחת קריאת שירות</button>` : ""}
      ${current && !p.archived_at ? `<button class="btn" id="new-task">משימה לדירה</button>` : ""}
      ${allowed("apartments.create") && !p.archived_at ? `<button class="btn" id="edit-property">עריכת פרטים</button>` : ""}
    </div></div>
    ${recordActions(p)}
    ${gaps.length && !p.archived_at ? `<div class="missing"><b>מה חסר:</b> ${esc(gaps.join(" · "))}</div>` : ""}
    <div class="facts">
      <div><span>בעל הדירה</span><b>${esc(p.owner_name)}</b></div>
      ${current ? `<div><span>לקוח</span><b><a href="#/clients/${current.client_id}">${esc(current.client_name)}</a></b></div>
      <div><span>תקופת התקשרות</span><b>${period(current)}</b></div>
      <div><span>כניסה</span><b>${current.move_in_on ? date(current.move_in_on) : "—"}</b></div>
      ${allowed("amounts.view") ? `<div><span>שכ״ד חודשי</span><b>${current.monthly_rent == null ? "—" : money(current.monthly_rent)}</b></div>` : ""}` : ""}
    </div>
    <h2>קריאות שירות</h2>${requestsTable(p.requests)}
    ${invoicesTable(p.invoices)}
    <h2>ספקים שעבדו בדירה</h2>
    ${p.suppliers.length ? `<ul>${p.suppliers.map((s) => `<li><a href="#/suppliers/${s.id}">${esc(s.name)}</a> · ${s.jobs} קריאות</li>`).join("")}</ul>` : `<div class="empty">עדיין לא</div>`}
    ${await filesSection("property", p.id, allowed("requests.manage") || allowed("apartments.create"))}
    ${
      p.engagements.length > 1
        ? `<h2>התקשרויות קודמות</h2><ul>${p.engagements
            .filter((e) => e !== current)
            .map((e) => `<li>${esc(e.client_name)} · ${period(e)}</li>`)
            .join("")}</ul>`
        : ""
    }`;
  wireFiles();
  wireRecordActions("property", p, "#/apartments");
  view.querySelector("#new-req")?.addEventListener("click", () => newRequestDialog(current.id));
  view.querySelector("#new-task")?.addEventListener("click", () => newTaskDialog({ engagementId: current.id }));
  view.querySelector("#edit-property")?.addEventListener("click", () => propertyEditDialog(p, current));
  view.querySelector("#edit-address")?.addEventListener("click", (ev) => (ev.preventDefault(), propertyEditDialog(p, current)));
}

// The apartment's details and its current engagement's dates and rent. Saved
// here at once, and written to the same tasks in Planfix by the sync queue.
function propertyEditDialog(p, e) {
  const d = dialog(
    "עריכת פרטי הדירה",
    field("baseNumber", "מספר דירה", `type="number" required min="1" value="${p.base_number}"`) +
      field("address", "כתובת", `required minlength="3" value="${esc(p.address)}"`, true) +
      (e
        ? `<p class="full sub">התקשרות נוכחית: ${esc(e.client_name)}</p>` +
          field("startsOn", "תחילת התקשרות", `type="date" required value="${e.starts_on?.slice(0, 10) || ""}"`) +
          field("endsOn", "סיום התקשרות", `type="date" required value="${e.ends_on?.slice(0, 10) || ""}"`) +
          field("moveInOn", "תאריך כניסה", `type="date" value="${e.move_in_on?.slice(0, 10) || ""}"`) +
          (allowed("amounts.view")
            ? field("monthlyRent", "שכ״ד חודשי (₪)", `type="number" step="0.01" min="0" value="${e.monthly_rent ?? ""}"`)
            : "")
        : "") +
      `<p class="full sub">השינויים נשמרים כאן מיד ונשלחים ל־Planfix לאותה משימה.</p>`,
    async (v) => {
      await api("POST", `/properties/${p.id}`, { baseNumber: Number(v.baseNumber), address: v.address.trim() });
      if (e) {
        await api("POST", `/engagements/${e.id}`, {
          startsOn: v.startsOn,
          endsOn: v.endsOn,
          moveInOn: v.moveInOn || null,
          ...(v.monthlyRent !== undefined ? { monthlyRent: v.monthlyRent === "" ? null : Number(v.monthlyRent) } : {}),
        });
      }
      toast(`הפרטים נשמרו. ${SAVED_NOT_SYNCED}`);
      route();
    },
  );
  return d;
}

// ---------- picking rows in a list ----------

// Checkboxes on a list's rows, and actions on the rows picked: export to a
// file for Excel, and the list's own actions (archive, delete). rows are the
// table's data in the order it shows them. Each action asks before it runs;
// the server still decides, row by row, what is allowed.
function selectable(wrap, rows, { file, name, actions = [] }) {
  const table = wrap?.querySelector("table");
  if (!table || !rows.length) return;
  table.tHead.rows[0].insertAdjacentHTML("afterbegin", `<th class="pick"><input type="checkbox" aria-label="בחירת כל השורות"></th>`);
  [...table.tBodies[0].rows].forEach((tr, i) =>
    tr.insertAdjacentHTML("afterbegin", `<td class="pick"><input type="checkbox" data-i="${i}" aria-label="בחירת ${esc(name(rows[i]))}"></td>`),
  );
  // Ticking a box does not open the row.
  table.querySelectorAll(".pick").forEach((td) => {
    td.addEventListener("click", (e) => e.stopPropagation());
    td.addEventListener("keydown", (e) => e.stopPropagation());
  });
  const all = table.querySelector("thead .pick input");
  const boxes = [...table.querySelectorAll("tbody .pick input")];
  const bar = document.createElement("div");
  bar.className = "bulk";
  bar.hidden = true;
  bar.setAttribute("role", "region");
  bar.setAttribute("aria-label", "פעולות על השורות שנבחרו");
  wrap.before(bar);
  const picked = () => boxes.filter((b) => b.checked).map((b) => rows[b.dataset.i]);
  const shown = actions.filter((a) => !a.allowed || allowed(a.allowed));
  const update = () => {
    const n = picked().length;
    bar.hidden = !n;
    all.checked = n === boxes.length;
    all.indeterminate = n > 0 && n < boxes.length;
    bar.innerHTML = `<b>${n === 1 ? "שורה אחת נבחרה" : `${n} נבחרו`}</b>
      ${n < boxes.length ? `<button class="btn" data-act="all">בחירת הכל (${boxes.length})</button>` : ""}
      <button class="btn" data-act="export">ייצוא ל־Excel</button>
      ${shown.map((a, i) => `<button class="btn${a.danger ? " danger" : ""}" data-act="${i}">${esc(a.label)}</button>`).join("")}
      <button class="btn" data-act="clear">ניקוי בחירה</button>`;
  };
  all.addEventListener("change", () => {
    boxes.forEach((b) => (b.checked = all.checked));
    update();
  });
  boxes.forEach((b) => b.addEventListener("change", update));
  bar.addEventListener("click", (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (!act) return;
    if (act === "clear" || act === "all") {
      boxes.forEach((b) => (b.checked = act === "all"));
      return update();
    }
    if (act === "export") return exportRows(table, boxes, file);
    runBulk(shown[act], picked(), name);
  });
}

// The picked rows as they are shown, in a CSV file Excel opens in Hebrew.
function exportRows(table, boxes, file) {
  const text = (cell) => cell.innerText.replace(/\s+/g, " ").trim();
  const cols = [...table.tHead.rows[0].cells].slice(1);
  const lines = [cols.map(text)];
  boxes.forEach((b) => b.checked && lines.push([...b.closest("tr").cells].slice(1).map(text)));
  const csv = lines.map((l) => l.map((v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(",")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
  a.download = `${file}-${today()}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast(`יוצאו ${lines.length - 1} שורות`);
}

// Asks, runs the action on every picked row, and says what could not be done.
function runBulk(action, picked, name) {
  const items = action.items ? action.items(picked) : picked;
  const skipped = picked.length - items.length;
  dialog(
    action.label,
    `<p class="full">${esc(action.ask(items.length))}</p>` +
      (skipped ? `<p class="full sub">${skipped} מהשורות שנבחרו לא מתאימות לפעולה הזו ולא ייכללו.</p>` : "") +
      `<ul class="full">${items.slice(0, 12).map((r) => `<li>${esc(name(r))}</li>`).join("")}${items.length > 12 ? `<li>ועוד ${items.length - 12}</li>` : ""}</ul>`,
    async () => {
      if (!items.length) throw new Error("אין שורות שהפעולה מתאימה להן");
      const { done, failed } = await action.run(items);
      if (failed.length) {
        const byId = new Map(items.map((r) => [action.id(r), r]));
        dialog(
          "חלק מהשורות לא עודכנו",
          `<p class="full">${done.length} בוצעו. ${failed.length} לא:</p><ul class="full">${failed
            .map((f) => `<li><b>${esc(byId.has(f.id) ? name(byId.get(f.id)) : f.id)}</b>: ${esc(f.error)}</li>`)
            .join("")}</ul>`,
          async () => {},
          "סגירה",
        );
      } else toast(`${done.length} בוצעו`);
      route();
    },
    action.label,
  );
}

// Archive or restore, and delete, for the client, owner and supplier lists.
const contactActions = (archived) => [
  {
    label: archived ? "החזרה מהארכיון" : "העברה לארכיון",
    allowed: "records.archive",
    id: (r) => r.id,
    ask: (n) => (archived ? `להחזיר ${n} כרטיסים מהארכיון?` : `להעביר ${n} כרטיסים לארכיון? הם יוסתרו מהרשימות ומהחיפוש, וההיסטוריה נשמרת.`),
    run: (items) => api("POST", "/bulk/archive", { type: "contact", archived: !archived, ids: items.map((r) => r.id) }),
  },
  {
    label: "מחיקה",
    allowed: "records.delete",
    danger: true,
    id: (r) => r.id,
    ask: (n) => `למחוק לצמיתות ${n} כרטיסים? אפשר למחוק רק כרטיס שנפתח בטעות: בלי קישורים ושלא נשלח ל־Planfix. השאר יישארו ויוצגו ברשימה.`,
    run: (items) => api("POST", "/bulk/delete", { type: "contact", ids: items.map((r) => r.id) }),
  },
];

function clickableRows() {
  view.querySelectorAll("tr[data-href]").forEach((tr) => {
    const go = () => (location.hash = tr.dataset.href);
    tr.onclick = (e) => {
      if (!e.target.closest("a, button, input, select")) go();
    };
    // Returning false would cancel every other key, Tab included.
    tr.onkeydown = (e) => {
      if (e.key === "Enter") go();
    };
  });
}

// ---------- global search ----------

const HIT_LINK = {
  client: (id) => `#/clients/${id}`,
  property: (id) => `#/properties/${id}`,
  request: (id) => `#/requests/${id}`,
  invoice: () => "#/invoices",
  supplier: (id) => `#/suppliers/${id}`,
  owner: (id) => `#/owners/${id}`,
};

function wireSearch() {
  const input = document.getElementById("search");
  const box = document.getElementById("hits");
  let timer;
  let seq = 0;
  const close = () => (box.hidden = true);
  input.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const mine = ++seq;
      const q = input.value.trim();
      if (q.length < 2) return close();
      const { hits } = await api("GET", `/search?q=${encodeURIComponent(q)}`).catch(() => ({ hits: [] }));
      if (mine !== seq) return; // a newer search is on its way
      box.innerHTML = hits.length
        ? hits
            .map((h) => {
              const href = HIT_LINK[h.type](h.id);
              return href
                ? `<a href="${href}"><span>${esc(h.title)}</span><small>${esc(h.detail)}</small></a>`
                : `<a aria-disabled="true"><span>${esc(h.title)}</span><small>${esc(h.detail)}</small></a>`;
            })
            .join("")
        : `<a aria-disabled="true"><small>לא נמצא דבר עבור "${esc(q)}"</small></a>`;
      box.hidden = false;
    }, 200);
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") close();
    if (e.key === "Enter") box.querySelector("a[href]")?.click();
  });
  box.addEventListener("click", () => {
    input.value = "";
    close();
  });
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".top")) close();
  });
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      input.focus();
    }
  });
}

// ---------- users and audit (admin) ----------

async function usersView() {
  const [{ users, roles }, settings] = await Promise.all([api("GET", "/users"), api("GET", "/settings")]);
  const roleOptions = (selected) =>
    Object.entries(roles)
      .map(([k, label]) => `<option value="${k}" ${k === selected ? "selected" : ""}>${esc(label)}</option>`)
      .join("");
  view.innerHTML = `
    <div class="head"><div><h1>משתמשים</h1><p class="sub">מי נכנס למערכת ובאיזה תפקיד. התפקיד קובע מה המשתמש רואה ומה מותר לו לעשות.</p></div>
    <button class="btn primary" id="add">משתמש חדש</button></div>
    <div class="wrap"><table class="table"><thead><tr><th>שם</th><th>אימייל</th><th>תפקיד</th><th>מצב</th><th></th></tr></thead><tbody>${users
      .map(
        (u) => `<tr><td>${esc(u.name)}</td><td>${esc(u.email)}</td>
        <td><select data-role="${u.id}" aria-label="תפקיד של ${esc(u.name)}" ${u.id === me.id ? "disabled" : ""}>${roleOptions(u.role)}</select></td>
        <td>${u.active ? pill(["פעיל", "good"]) : pill(["חסום", "bad"])}</td>
        <td>${
          u.id === me.id
            ? "<small>זה אתה</small>"
            : `<button class="btn" data-active="${u.id}" data-to="${!u.active}">${u.active ? "חסימה" : "הפעלה"}</button>
               <button class="btn" data-password="${u.id}">סיסמה חדשה</button>`
        }</td></tr>`,
      )
      .join("")}</tbody></table></div>
    <h2>הגדרות</h2>
    <form id="settings" class="card"><label class="grow">סף אישור לעלות קריאת שירות (₪, כולל מע״מ). מעליו נדרשים נימוק ואישור מנהל.
      <input name="approvalThreshold" type="number" min="0" step="1" required value="${settings.approvalThreshold}"></label>
      <label class="grow">שיעור מע״מ (%) לפיצול חיוב חדש, בסוגים שמוגדרים ב־Planfix כחייבים במע״מ.
      <input name="vatRate" type="number" min="0" max="100" step="0.01" required value="${settings.vatRate}"></label>
      <button class="btn">שמירה</button></form>`;
  view.querySelector("#settings").onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      await api("POST", "/settings", { approvalThreshold: Number(f.get("approvalThreshold")), vatRate: Number(f.get("vatRate")) });
      toast("ההגדרות עודכנו");
    } catch (err) {
      toast(err.message);
    }
  };
  const save = async (id, change, msg) => {
    try {
      await api("POST", `/users/${id}`, change);
      toast(msg);
    } catch (err) {
      toast(err.message);
    }
    route();
  };
  view.querySelectorAll("[data-role]").forEach((sel) => {
    sel.onchange = () => save(sel.dataset.role, { role: sel.value }, "התפקיד עודכן");
  });
  view.querySelectorAll("[data-active]").forEach((b) => {
    b.onclick = () =>
      save(b.dataset.active, { active: b.dataset.to === "true" }, b.dataset.to === "true" ? "המשתמש הופעל" : "המשתמש נחסם ונותק");
  });
  view.querySelectorAll("[data-password]").forEach((b) => {
    b.onclick = () =>
      dialog("סיסמה חדשה", field("password", "סיסמה חדשה (10 תווים לפחות)", 'type="password" required', true), async (v) => {
        await api("POST", `/users/${b.dataset.password}`, { password: v.password });
        toast("הסיסמה הוחלפה והמשתמש נותק");
      });
  });
  view.querySelector("#add").onclick = () =>
    dialog(
      "משתמש חדש",
      field("name", "שם", "required") +
        field("email", "אימייל", 'type="email" required') +
        `<label>תפקיד<select name="role" required>${roleOptions("operations")}</select></label>` +
        field("password", "סיסמה ראשונית (10 תווים לפחות)", 'type="password" required'),
      async (v) => {
        await api("POST", "/users", v);
        toast("המשתמש נוצר");
        route();
      },
      "יצירה",
    );
}

// ---------- access scopes (admin) ----------

const SCOPE_MODE = { all: ["כל החברה", ""], scoped: ["תחום מוגדר", "warn"] };
const SCOPE_EFFECT = {
  scoped: "לפי התחום",
  own: "שלו בלבד",
  company: "לא זמין בתחום",
  directory: "משותף",
};

// Who works on which clients and properties. Grants can be prepared and
// checked with "מה יראה" while the user still sees the whole company; the
// access changes only when the admin switches the user to a scope.
async function accessView() {
  const [{ users }, { departments, grants, matrix }, clients, engagements] = await Promise.all([
    api("GET", "/users"),
    api("GET", "/access"),
    api("GET", "/clients"),
    api("GET", "/engagements"),
  ]);
  const properties = [...new Map(engagements.map((e) => [e.property_id, e])).values()];
  const grantsOf = (u) => grants.filter((g) => g.user_id === u.id || (u.department_id && g.department_id === u.department_id));
  const depOptions = (selected) =>
    `<option value="">ללא מחלקה</option>` +
    departments.map((d) => `<option value="${d.id}" ${d.id === selected ? "selected" : ""}>${esc(d.name)}</option>`).join("");
  const roles = matrix.roles;
  view.innerHTML = `
    <div class="head"><div><h1>תחומי אחריות</h1>
      <p class="sub">התפקיד קובע מה מותר לעובד לעשות. תחום האחריות קובע על אילו לקוחות ונכסים. עובד ב"כל החברה" רואה הכול, כמו היום.
      שיוכים אפשר להכין ולבדוק ב"מה יראה" לפני שמפעילים תחימה. הגישה משתנה רק בלחיצה על "הפעלת תחימה".</p></div>
      <div class="actions"><button class="btn" id="add-dep">מחלקה חדשה</button><button class="btn primary" id="add-grant">שיוך חדש</button></div></div>
    <h2>עובדים</h2>
    <div class="wrap"><table class="table"><thead><tr><th>עובד</th><th>תפקיד</th><th>מחלקה</th><th>גישה</th><th>שיוכים</th><th></th></tr></thead><tbody>${users
      .map((u) => {
        const own = grantsOf(u);
        const canScope = matrix.scopable[u.role];
        return `<tr><td>${esc(u.name)}${u.active ? "" : ` ${pill(["חסום", "bad"])}`}</td><td>${esc(roles[u.role])}</td>
          <td><select data-dep="${u.id}" aria-label="מחלקה של ${esc(u.name)}">${depOptions(u.department_id)}</select></td>
          <td>${pill(SCOPE_MODE[u.scope_mode])}</td>
          <td>${own.length ? own.map((g) => esc(g.client_name || `${g.base_number} · ${g.property_address}`)).join("<br>") : "<small>אין</small>"}</td>
          <td><button class="btn" data-preview="${u.id}">מה יראה</button>
          ${
            !canScope
              ? `<small>תפקיד עם פעולות על כל החברה: נשאר בכל החברה</small>`
              : u.scope_mode === "scoped"
                ? `<button class="btn" data-mode="${u.id}" data-to="all">החזרה לכל החברה</button>`
                : `<button class="btn" data-mode="${u.id}" data-to="scoped">הפעלת תחימה</button>`
          }</td></tr>`;
      })
      .join("")}</tbody></table></div>
    <h2>מחלקות</h2>
    ${
      departments.length
        ? `<div class="wrap"><table class="table"><thead><tr><th>מחלקה</th><th>עובדים</th><th>שיוכים</th></tr></thead><tbody>${departments
            .map((d) => `<tr><td>${esc(d.name)}</td><td>${d.members}</td><td>${grants.filter((g) => g.department_id === d.id).length}</td></tr>`)
            .join("")}</tbody></table></div>`
        : `<div class="empty">אין עדיין מחלקות</div>`
    }
    <h2>שיוכים</h2>
    ${
      grants.length
        ? `<div class="wrap"><table class="table"><thead><tr><th>למי</th><th>על מה</th><th>הערה</th><th>נוסף</th><th></th></tr></thead><tbody>${grants
            .map(
              (g) => `<tr><td>${g.user_name ? esc(g.user_name) : `מחלקה: ${esc(g.department_name)}`}</td>
              <td>${g.client_id ? `לקוח: <a href="#/clients/${g.client_id}">${esc(g.client_name)}</a>` : `נכס: <a href="#/properties/${g.property_id}">${g.base_number} · ${esc(g.property_address)}</a>`}</td>
              <td>${esc(g.note || "")}</td><td><small>${esc(g.created_by_name || "")} · ${date(g.created_at)}</small></td>
              <td><button class="btn" data-remove="${g.id}">הסרה</button></td></tr>`,
            )
            .join("")}</tbody></table></div>`
        : `<div class="empty">אין עדיין שיוכים. בלי שיוכים, עובד שתחימה הופעלה לו לא יראה לקוחות ונכסים.</div>`
    }
    <h2>מטריצת הרשאות</h2>
    <p class="sub">מה כל תפקיד רשאי לעשות, ואיך ההרשאה מתנהגת לעובד עם תחום מוגדר.</p>
    <div class="wrap"><table class="table matrix"><thead><tr><th>הרשאה</th>${Object.values(roles)
      .map((r) => `<th>${esc(r)}</th>`)
      .join("")}<th>בתחום מוגדר</th></tr></thead><tbody>${matrix.permissions
      .map(
        (p) => `<tr><td>${esc(p.label)}</td>${Object.keys(roles)
          .map((r) => `<td>${p.roles.includes(r) ? `<span aria-label="כן">✓</span>` : `<span aria-label="לא" class="sub">—</span>`}</td>`)
          .join("")}<td><small>${esc(SCOPE_EFFECT[p.scope])}</small></td></tr>`,
      )
      .join("")}</tbody></table></div>`;

  view.querySelectorAll("[data-dep]").forEach((sel) => {
    sel.onchange = async () => {
      try {
        await api("POST", `/access/users/${sel.dataset.dep}`, { departmentId: sel.value || null });
        toast("המחלקה עודכנה");
      } catch (err) {
        toast(err.message);
      }
      route();
    };
  });
  const previewHtml = (p) => `
    <div class="full"><p>${esc(p.user.name)} · ${pill(SCOPE_MODE[p.user.scope_mode])}${p.user.department_name ? ` · ${esc(p.user.department_name)}` : ""}</p>
    <p class="sub">עם השיוכים הנוכחיים העובד יראה: ${p.counts.properties} נכסים, ${p.counts.engagements} התקשרויות, ${p.counts.clients} לקוחות
      (${p.counts.fullClients} מהם במלואם, עם חיובים), ${p.counts.owners} בעלי דירות. משימות ועומסים: ${p.counts.team} עובדים.</p>
    ${p.properties.length ? `<b>נכסים</b><ul>${p.properties.map((x) => `<li>${x.base_number} · ${esc(x.address)}</li>`).join("")}</ul>` : ""}
    ${p.clients.length ? `<b>לקוחות</b><ul>${p.clients.map((c) => `<li>${esc(c.name)}${c.full ? "" : " <small>(רק הדירות שבתחום)</small>"}</li>`).join("")}</ul>` : ""}</div>`;
  view.querySelectorAll("[data-preview]").forEach((b) => {
    b.onclick = async () => {
      try {
        const p = await api("GET", `/access/users/${b.dataset.preview}`);
        dialog("מה העובד יראה", previewHtml(p), async () => {}, "סגירה");
      } catch (err) {
        toast(err.message);
      }
    };
  });
  view.querySelectorAll("[data-mode]").forEach((b) => {
    b.onclick = async () => {
      const to = b.dataset.to;
      const p = await api("GET", `/access/users/${b.dataset.mode}`);
      dialog(
        to === "scoped" ? "הפעלת תחימה" : "החזרה לכל החברה",
        (to === "scoped"
          ? `<p class="full">מרגע ההפעלה העובד יראה רק את מה שמפורט כאן. מסכי סנכרון, משתמשים ויומן פעולות ייסגרו בפניו.
             יש לוודא שהשיוך אושר מול ההנהלה לפני ההפעלה.</p>`
          : `<p class="full">העובד יחזור לראות את כל החברה, לפי התפקיד שלו. השיוכים נשמרים.</p>`) + previewHtml(p),
        async () => {
          await api("POST", `/access/users/${b.dataset.mode}`, { scopeMode: to });
          toast(to === "scoped" ? "התחימה הופעלה" : "העובד חזר לכל החברה");
          route();
        },
        to === "scoped" ? "הפעלה" : "החזרה",
      );
    };
  });
  view.querySelectorAll("[data-remove]").forEach((b) => {
    b.onclick = () =>
      dialog("הסרת שיוך", `<p class="full">מי שהשיוך הזה נתן לו גישה יאבד אותה מיד, אם התחימה שלו מופעלת.</p>`, async () => {
        await api("POST", `/access/grants/${b.dataset.remove}/remove`);
        toast("השיוך הוסר");
        route();
      }, "הסרה");
  });
  view.querySelector("#add-dep").onclick = () =>
    dialog("מחלקה חדשה", field("name", "שם המחלקה", "required minlength=2", true), async (v) => {
      await api("POST", "/departments", v);
      toast("המחלקה נוספה");
      route();
    }, "הוספה");
  view.querySelector("#add-grant").onclick = () => {
    const subjects =
      users.filter((u) => u.active).map((u) => `<option value="user:${u.id}">${esc(u.name)} (${esc(roles[u.role])})</option>`).join("") +
      departments.map((d) => `<option value="department:${d.id}">מחלקה: ${esc(d.name)}</option>`).join("");
    const d = dialog(
      "שיוך חדש",
      `<label class="full">למי<select name="subject" required><option value="">בחירה</option>${subjects}</select></label>
       <fieldset class="full"><legend>על מה</legend>
         <label><span><input type="radio" name="kind" value="client" checked> לקוח, על כל הדירות שלו</span></label>
         <label><span><input type="radio" name="kind" value="property"> נכס, על כל ההתקשרויות בו</span></label></fieldset>
       <label class="full" data-for="client">לקוח<select name="clientId"><option value="">בחירה</option>${clients
         .map((c) => `<option value="${c.id}">${esc(c.name)}</option>`)
         .join("")}</select></label>
       <label class="full" data-for="property" hidden>נכס<select name="propertyId"><option value="">בחירה</option>${properties
         .map((e) => `<option value="${e.property_id}">${esc(e.apartment_code)} · ${esc(e.address)}</option>`)
         .join("")}</select></label>
       ${field("note", "הערה (למשל: אושר על ידי ההנהלה בתאריך)", "", true)}`,
      async (v) => {
        if (!v.subject) throw new Error("צריך לבחור למי השיוך");
        const [type, id] = v.subject.split(":");
        const target = v.kind === "client" ? { clientId: v.clientId } : { propertyId: v.propertyId };
        if (!Object.values(target)[0]) throw new Error(v.kind === "client" ? "צריך לבחור לקוח" : "צריך לבחור נכס");
        await api("POST", "/access/grants", { [type === "user" ? "userId" : "departmentId"]: id, ...target, ...(v.note ? { note: v.note } : {}) });
        toast("השיוך נוסף. אם התחימה של העובד לא מופעלת, הגישה שלו לא השתנתה.");
        route();
      },
      "הוספה",
    );
    d.querySelectorAll("input[name=kind]").forEach((r) =>
      r.addEventListener("change", () => {
        d.querySelectorAll("[data-for]").forEach((l) => (l.hidden = l.dataset.for !== r.value));
      }),
    );
  };
}

const AUDIT_ACTION = {
  login: "כניסה",
  "POST /auth/logout": "יציאה",
  "POST /intakes": "קליטת דירה",
  "POST /service-requests": "פתיחת קריאה",
  "POST /service-requests/:id/assign": "שיוך ספק",
  "POST /service-requests/:id/client-approval": "רישום אישור לקוח",
  "POST /service-requests/:id/invoice": "קליטת חשבונית לקריאה",
  "POST /service-requests/:id/close": "סגירת קריאה",
  "POST /service-requests/:id/invoice-review": "בדיקה מחדש של חשבונית מול האישורים",
  "POST /supplier-invoices": "קליטת חשבונית ספק",
  "POST /sync/:id/retry": "שליחה חוזרת ל-Planfix",
  "POST /sync/operations/:id/lookup": "חיפוש פעולה ב־Planfix",
  "POST /sync/operations/:id/decide": "החלטה על פעולה שתוצאתה לא ידועה",
  "POST /users": "יצירת משתמש",
  "POST /users/:id": "עדכון משתמש",
  "POST /access/users/:id": "שינוי מחלקה או תחימה של עובד",
  "POST /access/grants": "הוספת שיוך לתחום אחריות",
  "POST /access/grants/:id/remove": "הסרת שיוך מתחום אחריות",
  "POST /departments": "יצירת מחלקה",
  "POST /departments/:id": "שינוי שם מחלקה",
  "access.granted": "שיוך נוסף",
  "access.revoked": "שיוך הוסר",
  "access.user_scope": "תחימה של עובד שונתה",
  "department.created": "מחלקה נוצרה",
  "POST /import/planfix": "ייבוא מ-Planfix",
  "POST /import/engagements/:taskId": "השלמת התקשרות ב-Planfix",
  "POST /import/contacts/sheet": "ייבוא אנשי קשר מגיליון",
  "POST /tasks": "יצירת משימה",
  "POST /tasks/:id": "עדכון משימה",
  "POST /tasks/:id/notes": "הערה במשימה",
};

async function auditView() {
  const { entries } = await api("GET", "/audit");
  view.innerHTML = `
    <h1>יומן פעולות</h1><p class="sub">כל שינוי וכל ניסיון כניסה, כולל פעולות שנחסמו. 100 האחרונים.</p>
    ${
      entries.length
        ? `<div class="wrap"><table class="table"><thead><tr><th>מתי</th><th>מי</th><th>פעולה</th><th>תוצאה</th></tr></thead><tbody>${entries
            .map(
              (e) => `<tr><td>${new Date(e.created_at).toLocaleString("he-IL")}</td>
              <td>${esc(e.user_name || e.detail?.email || "—")}</td>
              <td>${esc(AUDIT_ACTION[e.action] || e.action)}</td>
              <td>${e.ok ? pill(["בוצע", "good"]) : pill([e.detail?.status === 403 ? "נחסם: אין הרשאה" : "נכשל", "bad"])}</td></tr>`,
            )
            .join("")}</tbody></table></div>`
        : `<div class="empty">היומן ריק</div>`
    }`;
}

function showUser() {
  // A scoped user's company-wide screens are closed on the server; the menu
  // leaves them out.
  const scoped = me.scopeMode === "scoped";
  document.querySelectorAll(".nav[data-perm]").forEach((a) => (a.hidden = !allowed(a.dataset.perm) || (scoped && a.hasAttribute("data-company"))));
  const box = document.createElement("div");
  box.className = "me";
  box.innerHTML = `${esc(me.name)}<small>${esc(me.roleLabel)}${scoped ? " · תחום מוגדר" : ""}</small><button type="button">יציאה</button>`;
  box.querySelector("button").onclick = async () => {
    await api("POST", "/auth/logout");
    location.reload();
  };
  document.querySelector(".rail").append(box);
}

// ---------- short guide ----------

// Each topic shows only to the roles that can do it: [id, title, permission, steps].
const GUIDE = [
  ["start", "מרכז עבודה", null, [
    "המסך הראשון אחרי הכניסה. למעלה: מה מחכה לך היום, המשימות שלך והקריאות הדחופות.",
    "כל כרטיס אומר מה הצעד הבא, והכפתור שלו מוביל ישר לפעולה.",
    "חיפוש מהיר: Ctrl+K או שורת החיפוש. אפשר לחפש לקוח, בעל דירה, ספק, כתובת, קוד דירה, קריאה או חשבונית.",
  ]],
  ["requests", "קריאת שירות מתחילתה ועד סופה", "requests.manage", [
    "פותחים מכרטיס הדירה, או מ\"קריאות שירות\" ובוחרים דירה בחיפוש לפי קוד, כתובת או לקוח.",
    "משייכים ספק, עלות משוערת כולל מע״מ ועל חשבון מי: הלקוח, בעל הדירה או מגלרד.",
    "על חשבון הלקוח: רושמים את אישור הלקוח (איך אישר ועד איזה סכום). העבודה לא מתחילה בלי אישור שמכסה את ההערכה, ואם ההערכה עולה צריך אישור חדש.",
    "עלות מעל סף האישור מחכה גם לאישור מנהל. אישור מנהל לא מחליף את אישור הלקוח.",
    "בסוף העבודה קולטים את חשבונית הספק מתוך הקריאה וסוגרים אותה.",
  ]],
  ["approvals", "אישור עלויות", "approvals.decide", [
    "ב\"אישורים\" מופיעות קריאות שהעלות שלהן מעל הסף.",
    "מאשרים או דוחים. בדחייה כותבים מה צריך לעשות, והפותח מקבל התראה.",
  ]],
  ["invoices", "קליטת חשבונית ספק", "invoices.create", [
    "\"קליטת חשבונית\" ב\"חשבוניות ספק\", או מתוך קריאת השירות.",
    "מספר החשבונית כמו שמופיע עליה. חשבונית שכבר נקלטה, כאן או ב־Planfix, תיחסם.",
    "המע״מ נרשם כסכום בשקלים, לא כאחוז. הסה״כ מחושב לבד ומוצג לבדיקה.",
    "אופן הטיפול קובע מי משלם: לחיוב הלקוח, על חשבון בעל הדירה או הוצאה של מגלרד.",
  ]],
  ["billing", "חיובים וחשבונות ללקוח", "billing.view", [
    "בכרטיס הלקוח, בחלק \"חיובים וחשבונות\": החוזים, החיובים שעוד לא נכנסו לחשבון והחשבונות שהופקו.",
    "חיוב חדש, חיוב שכר דירה לחודש והפקת חשבון נשמרים ב־Planfix, שמחשב את הסכומים.",
    "המע״מ נקבע לפי כרטיס הלקוח: מע״מ על שכירות ומע״מ על הוצאות. אם הם לא מולאו, החיוב נעצר עד שימלאו.",
    "חיוב שעוד לא נכלל בחשבון אפשר לתקן. על חיוב ששולם פותחים זיכוי (סכום במינוס).",
  ]],
  ["contacts", "כרטיסי לקוח, בעל דירה וספק", "contacts.manage", [
    "שדה שמסומן (חובה) נדרש כדי לפתוח את הכרטיס.",
    "שדה שמסומן * נדרש כדי שהכרטיס יהיה מלא. אפשר לשמור בלעדיו, והכרטיס יסומן \"לא מלא\" עד שישלימו.",
  ]],
  ["tasks", "משימות", "tasks.use", [
    "\"משימה חדשה\" במרכז העבודה או בכרטיס הדירה: מה לעשות, למי ועד מתי.",
    "משימה באיחור או דחופה מסומנת באדום ומופיעה ראשונה.",
  ]],
  ["sync", "סנכרון Planfix", "sync.view", [
    "כל שמירה כאן נשלחת ל־Planfix ברקע. \"ממתין לסנכרון\" הוא מצב רגיל לכמה שניות.",
    "פעולה שנכשלה מופיעה במרכז העבודה וב\"סנכרון Planfix\" עם הסיבה, ואפשר לנסות שוב.",
  ]],
  ["users", "משתמשים והרשאות", "users.manage", [
    "ב\"משתמשים\": הוספת עובד, תפקיד (שקובע מה הוא רואה ועושה), השבתה וקביעת סיסמה חדשה.",
    "עובד ששכח סיסמה פונה אליך, ואתה קובע לו סיסמה חדשה.",
    "ב\"תחומי אחריות\": משייכים עובד או מחלקה ללקוח או לנכס. \"מה יראה\" מראה את התוצאה לפני שמפעילים, ו\"הפעלת תחימה\" משנה את הגישה בפועל.",
  ]],
];

const guideFor = () => GUIDE.filter(([, , perm]) => !perm || allowed(perm));

function helpView(params) {
  view.innerHTML = `
    <div class="head"><div><h1>מדריך קצר</h1><p class="sub">מה אפשר לעשות במערכת לפי התפקיד שלך (${esc(me.roleLabel)}).</p></div></div>
    <nav class="toc" aria-label="נושאים">${guideFor()
      .map(([id, title]) => `<a href="#/help?t=${id}">${esc(title)}</a>`)
      .join("")}</nav>
    ${guideFor()
      .map(
        ([id, title, , steps]) => `<section class="card guide" id="guide-${id}" aria-labelledby="h-${id}"><div class="grow">
          <h2 id="h-${id}">${esc(title)}</h2><ol>${steps.map((x) => `<li>${esc(x)}</li>`).join("")}</ol></div></section>`,
      )
      .join("")}
    <p class="sub">שכחת סיסמה? פנה למנהל המערכת.</p>`;
  const target = params.get("t") && view.querySelector(`#guide-${CSS.escape(params.get("t"))}`);
  if (target) {
    target.scrollIntoView();
    target.querySelector("h2").setAttribute("tabindex", "-1");
    target.querySelector("h2").focus();
    return true;
  }
}

// A first visit gets a short welcome on the work center until it is dismissed.
const welcomeKey = () => `mos-welcome-${me.id}`;
function welcomeCard() {
  try {
    if (localStorage.getItem(welcomeKey())) return "";
  } catch {
    // no storage: show the card
  }
  const topics = guideFor().slice(0, 4);
  return `<section class="card welcome" aria-labelledby="welcome-h"><div class="grow">
    <h2 id="welcome-h" style="margin:0 0 6px">ברוך הבא ל־MAGLARD OS</h2>
    <p style="margin:0 0 8px">כאן מנהלים את הדירות, הקריאות, החשבוניות והחיובים. Planfix ממשיך לעבוד ברקע ומתעדכן לבד.</p>
    <p style="margin:0">להתחלה: ${topics.map(([id, title]) => `<a href="#/help?t=${id}">${esc(title)}</a>`).join(" · ")}</p></div>
    <button class="btn" id="welcome-ok">הבנתי</button></section>`;
}
function wireWelcome() {
  view.querySelector("#welcome-ok")?.addEventListener("click", (e) => {
    try {
      localStorage.setItem(welcomeKey(), "1");
    } catch {
      // the card comes back next time
    }
    e.target.closest(".welcome").remove();
  });
}

// ---------- routing ----------

async function refreshCounts() {
  try {
    const { counts } = await api("GET", "/work-center");
    document.getElementById("cnt-work").textContent = counts.my_urgent || "";
    document.getElementById("cnt-tasks").textContent = counts.my_open || "";
    document.getElementById("cnt-req").textContent = counts.open_requests || "";
    document.getElementById("cnt-sync").textContent = counts.sync_failed + (allowed("sync.view") ? counts.planfix_conflicts : 0) || "";
    document.getElementById("cnt-approvals").textContent = counts.pending_approvals || "";
    document.getElementById("cnt-notif").textContent = counts.unread || "";
  } catch {
    // counts are a convenience; the page still works without them
  }
}

async function route() {
  const [path, query] = (location.hash.replace(/^#/, "") || "/").split("?");
  const params = new URLSearchParams(query || "");
  const [, section, id, sub, subId] = path.split("/");
  document.querySelectorAll(".nav").forEach((a) => {
    const target = a.getAttribute("href").replace(/^#/, "").split("?")[0].split("/")[1];
    const current = section === "properties" ? "apartments" : section || "";
    a.toggleAttribute("aria-current", target === current);
    if (target === current) {
      a.setAttribute("aria-current", "page");
      if (menuLabel) menuLabel.textContent = a.firstChild.textContent.trim();
    }
  });
  closeMenu();
  // Show that the page is loading only when it takes long enough to notice.
  const slow = setTimeout(() => {
    view.setAttribute("aria-busy", "true");
    document.body.classList.add("loading");
  }, 150);
  let placed = false;
  try {
    if (!section) await workCenterView();
    else if (section === "apartments") await apartmentsView(params);
    else if (section === "tasks" && id) await taskView(id);
    else if (section === "tasks") await tasksView(params);
    else if (section === "clients" && id && sub === "bills" && subId) await billView(id, subId);
    else if (section === "clients" && id) await clientView(id);
    else if (section === "clients") await clientsView(params);
    else if (section === "properties" && id) await propertyView(id);
    else if (section === "requests" && id && sub === "file") await serviceFileView(id);
    else if (section === "requests" && id) await requestView(id);
    else if (section === "requests") await requestsView();
    else if (section === "invoices") await invoicesView();
    else if (section === "suppliers" && id) await supplierView(id, params);
    else if (section === "owners" && id) await ownerView(id);
    else if (section === "owners") await ownersView(params);
    else if (section === "suppliers") await suppliersView(params);
    else if (section === "approvals") await approvalsView(params);
    else if (section === "notifications") await notificationsView();
    else if (section === "sync") await syncView();
    else if (section === "users") await usersView();
    else if (section === "access") await accessView();
    else if (section === "audit") await auditView();
    else if (section === "help") placed = helpView(params);
    else view.innerHTML = `<div class="empty">הדף לא נמצא</div>`;
  } catch (err) {
    view.innerHTML = `<div class="empty">לא הצלחתי לטעון: ${esc(err.message)}</div>`;
  } finally {
    clearTimeout(slow);
    view.removeAttribute("aria-busy");
    document.body.classList.remove("loading");
  }
  // Name the screen in the tab and move focus to it, so a screen reader
  // announces the new page; the first load keeps focus where the browser put it.
  const h1 = view.querySelector("h1");
  document.title = h1 ? `${h1.textContent} · MAGLARD OS` : "MAGLARD OS";
  if (h1) noteTrail(location.hash || "#/", section ? h1.textContent.trim() : "מרכז העבודה");
  if (routed && !placed && h1) {
    h1.setAttribute("tabindex", "-1");
    h1.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  routed = true;
  refreshCounts();
}
let routed = false;

// On a phone the menu folds into one button that names the current screen.
const menuBtn = document.getElementById("menu-btn");
const menuLabel = document.getElementById("menu-label");
function closeMenu() {
  document.querySelector(".rail")?.classList.remove("open");
  menuBtn?.setAttribute("aria-expanded", "false");
}
// The skip link moves focus without touching the hash, which drives routing.
document.getElementById("skip")?.addEventListener("click", (e) => {
  e.preventDefault();
  view.focus();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && document.querySelector(".rail.open")) {
    closeMenu();
    menuBtn.focus();
  }
});
menuBtn?.addEventListener("click", () => {
  const open = document.querySelector(".rail").classList.toggle("open");
  menuBtn.setAttribute("aria-expanded", String(open));
});

async function start() {
  try {
    me = await api("GET", "/auth/me");
  } catch {
    return; // not signed in: api() has shown the login form
  }
  if (new URLSearchParams(location.search).get("open") === "dashboard") {
    location.replace("/dashboard/");
    return;
  }
  showUser();
  wireSearch();
  window.addEventListener("hashchange", route);
  route();
}

start();
