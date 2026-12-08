/* profile-supabase-admin.js (v3)
 * Connects edit-profile-admin.html to Supabase.
 *
 *   tbl_user   : login account + personal details (first/last name, username, email, phone,
 *                age, sex, address, birthdate, height, weight, profile photo)
 *   tbl_admin  : Position (tbl_admin.role), found via tbl_user.userid -> tbl_employee.userid
 *                -> tbl_admin.employeeid
 *
 * Page bottom, in this order:
 *   supabase-js CDN, supabase-client.js, auth.js, profile-supabase-admin.js
 * The page's inline editor must dispatch a "gtg:field-saved" event.
 * Nothing is read from or kept in localStorage.
 */
(function () {
  "use strict";

  const BUCKET = "profile-images";
  const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
  const ACCOUNT_COLUMNS =
    "userid,username,firstname,lastname,email,phonenumber,age,sex,address,birthdate," +
    "height_feet,height_inches,weight_kg,profile_image_url";

  // ---------- DOM ----------
  const rows = {};
  document.querySelectorAll(".info-row").forEach(r => { rows[r.dataset.key] = r; });
  const editButtons = document.querySelectorAll(".info-row__edit");
  const avatar = document.getElementById("avatar-preview");
  const uploadInput = document.getElementById("avatar-upload");
  const removeBtn = document.querySelector(".edit-profile-photo__actions .btn-outline-plain");
  const toast = document.getElementById("info-toast");
  const settingsImg = document.querySelector(".settings-panel__profile img");
  const settingsName = document.querySelector(".settings-panel__profile-name");
  const settingsSub = document.querySelector(".settings-panel__profile-sub");   // shows the Position

  // The positions an admin can pick: Owner / Admin, Front Desk Admin, Operations Manager
  const POSITIONS = String((rows.position && rows.position.dataset.options) ||
    "Owner / Admin|Front Desk Admin|Operations Manager").split("|").filter(Boolean);

  const PLACEHOLDER = "data:image/svg+xml;utf8," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#dcdcd8"/>' +
    '<circle cx="100" cy="78" r="36" fill="#a9a9a4"/><path d="M28 200c4-44 36-68 72-68s68 24 72 68z" fill="#a9a9a4"/></svg>');

  let sb = null;         // Supabase client
  let authUser = null;   // logged-in Supabase Auth user
  let account = null;    // row from tbl_user
  let employee = null;   // row from tbl_employee (links the account to tbl_admin)
  let adminRow = null;   // row from tbl_admin

  // ---------- UI helpers ----------
  let toastTimer;
  function notify(msg, isError, sticky) {
    if (!toast) { if (isError) console.error(msg); return; }
    toast.textContent = msg;
    toast.style.background = isError ? "#fdecea" : "";
    toast.style.color = isError ? "#b3261e" : "";
    toast.classList.add("is-visible");
    clearTimeout(toastTimer);
    if (!sticky) toastTimer = setTimeout(() => toast.classList.remove("is-visible"), 4000);
  }

  function setPhoto(url) {
    [avatar, settingsImg].forEach(img => { if (img) img.src = url || PLACEHOLDER; });
  }

  function setEditing(enabled) {
    editButtons.forEach(b => { b.disabled = !enabled; });
  }

  function setRowText(key, text, empty) {
    const row = rows[key];
    if (!row) return;
    const out = row.querySelector(".info-row__value");
    out.textContent = text;
    out.classList.toggle("is-empty", !!empty);
  }

  // Hide the demo values in the HTML and block editing until real data is loaded
  function showLoading() {
    setEditing(false);
    Object.keys(rows).forEach(k => { if (k !== "password") setRowText(k, "Loading…", true); });
    setPhoto(null);
    if (settingsName) settingsName.textContent = "";
    if (settingsSub) settingsSub.textContent = "";
  }

  function failLoading(msg) {
    Object.keys(rows).forEach(k => { if (k !== "password") setRowText(k, "Unavailable", true); });
    notify(msg, true, true);
  }

  // ---------- Value helpers ----------
  function formatHeight(a) {
    if (a.height_feet === null || a.height_feet === undefined) return "";
    return a.height_feet + "'" + (a.height_inches === null || a.height_inches === undefined ? 0 : a.height_inches) + '"';
  }

  function formatDate(iso) {
    const d = new Date(iso + "T00:00:00");
    if (isNaN(d)) return iso;
    return d.toLocaleDateString("en-PH", { year: "numeric", month: "long", day: "numeric" });
  }

  function normalizeGender(v) {
    if (!v) return "";
    const s = String(v).trim().toLowerCase();
    if (s === "f" || s === "female") return "Female";
    if (s === "m" || s === "male") return "Male";
    if (s === "prefer not to say") return "Prefer not to say";
    return String(v);
  }

  function parseHeight(text) {
    const s = String(text || "").trim();
    if (!s) return { height_feet: null, height_inches: null };
    if (/cm/i.test(s)) {
      const cm = parseFloat(s);
      if (!isFinite(cm)) return null;
      const totalIn = Math.round(cm / 2.54);
      return { height_feet: Math.floor(totalIn / 12), height_inches: totalIn % 12 };
    }
    const m = s.match(/(\d+)(?:\D+(\d+))?/);
    if (!m) return null;
    return { height_feet: parseInt(m[1], 10), height_inches: m[2] ? parseInt(m[2], 10) : 0 };
  }

  function parseWeightKg(text) {
    const s = String(text || "").trim();
    if (!s) return null;
    const n = parseFloat(s);
    if (!isFinite(n)) return undefined;
    const kg = /lb/i.test(s) ? n * 0.45359237 : n;
    return Math.round(kg * 10) / 10;
  }

  // ---------- Position (tbl_admin.role) ----------
  // "owner/admin", "OWNER / ADMIN " and "Owner / Admin" are all the same position
  function squash(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9]/g, ""); }

  function canonicalPosition(role) {
    if (!role) return "";
    const hit = POSITIONS.find(p => squash(p) === squash(role));
    return hit || String(role).trim();
  }

  // The page builds its drop-down from data-options each time Edit is clicked. Make sure the
  // saved position is always one of the choices, so opening the editor never changes it by accident:
  //  - a saved value that is not in the list is added as the first choice
  //  - no saved position gives a blank first choice instead of silently picking "Owner / Admin"
  function refreshPositionOptions(current) {
    if (!rows.position) return;
    let opts = POSITIONS.slice();
    if (!current) opts = [""].concat(opts);
    else if (opts.indexOf(current) === -1) opts = [current].concat(opts);
    rows.position.dataset.options = opts.join("|");
  }

  // ---------- What the page shows (always built from the saved database values) ----------
  function nameParts() {
    const parts = String(account.username || "").trim().split(/\s+/).filter(Boolean);
    return {
      first: account.firstname || parts[0] || "",
      last: account.lastname || parts.slice(1).join(" ")
    };
  }

  function pageValues() {
    const n = nameParts();
    return {
      name: n,
      email: authUser.email || account.email || "",
      phone: account.phonenumber || "",
      age: account.age === null || account.age === undefined ? "" : String(account.age),
      height: formatHeight(account),
      weight: account.weight_kg === null || account.weight_kg === undefined ? "" : account.weight_kg + " kg",
      gender: normalizeGender(account.sex),
      birthdate: account.birthdate || "",
      position: canonicalPosition(adminRow && adminRow.role),
      address: account.address || ""
    };
  }

  // Fills the text AND data-default (the page's editor prefills its boxes from it)
  function fill(key, raw, shown) {
    const row = rows[key];
    if (!row) return;
    const v = (raw === null || raw === undefined) ? "" : String(raw);
    row.dataset.default = v;
    const text = v === "" ? "" : (shown !== undefined ? shown : v);
    setRowText(key, text || "Not set", !text);
  }

  function paintAll() {
    const v = pageValues();
    if (rows.name) {
      rows.name.dataset.first = v.name.first;
      rows.name.dataset.last = v.name.last;
      const full = (v.name.first + " " + v.name.last).trim();
      setRowText("name", full || "Not set", !full);
    }
    ["email", "phone", "age", "height", "weight", "gender", "position", "address"]
      .forEach(k => fill(k, v[k]));
    fill("birthdate", v.birthdate, v.birthdate ? formatDate(v.birthdate) : "");
    refreshPositionOptions(v.position);
    setRowText("password", "••••••••", false);
    if (settingsName) {
      settingsName.textContent = (v.name.first && v.name.last)
        ? v.name.last + ", " + v.name.first
        : (v.name.first || v.name.last || "Admin");
    }
    if (settingsSub) settingsSub.textContent = v.position || "Admin";
    return v;
  }

  // Re-draws the page from the database values and resets the page editor's own copy,
  // so a failed save never leaves an unsaved value on screen.
  function syncPage(data) {
    const v = paintAll();
    if (data) Object.assign(data, v);
  }

  // ---------- Connect + load ----------
  async function getClient() {
    // auth.js may finish after this file, so wait briefly for it instead of giving up
    for (let i = 0; i < 50 && !window.GTG_AUTH_READY && !window.sb; i++) {
      await new Promise(r => setTimeout(r, 100));
    }
    let auth = null;
    if (window.GTG_AUTH_READY) auth = await window.GTG_AUTH_READY;
    if (auth && auth.client) return auth.client;
    if (window.sb) return window.sb;
    throw (auth && auth.error) ||
      new Error("Cannot connect to the database. Check that the Supabase script comes before supabase-client.js and auth.js.");
  }

  async function init() {
    sb = await getClient();

    const { data: { session } } = await sb.auth.getSession();
    if (!session) { window.location.href = "index.html"; return false; }
    authUser = session.user;
    sb.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") window.location.href = "index.html";
    });

    // Login account + personal details live in tbl_user
    const { data: acc, error: accErr } = await sb
      .from("tbl_user").select(ACCOUNT_COLUMNS).eq("authid", authUser.id).maybeSingle();
    if (accErr || !acc) {
      console.error("tbl_user lookup failed:", accErr);
      failLoading("Could not load your account" + (accErr ? ": " + accErr.message : "."));
      return false;
    }
    account = acc;

    // keep the email copy on tbl_user in step with the login email (best effort)
    if (authUser.email && account.email !== authUser.email) {
      const { data: synced, error: syncErr } = await sb.from("tbl_user")
        .update({ email: authUser.email }).eq("userid", account.userid).select("userid").maybeSingle();
      if (syncErr || !synced) console.warn("tbl_user email copy not synced:", syncErr);
      else account.email = authUser.email;
    }

    // Position: tbl_user.userid -> tbl_employee.userid -> tbl_admin.employeeid
    const { data: empRows, error: empErr } = await sb
      .from("tbl_employee").select("employeeid").eq("userid", account.userid)
      .order("employeeid").limit(1);
    if (empErr) console.error("tbl_employee load failed:", empErr);
    employee = (empRows && empRows[0]) || null;

    if (employee) {
      const { data: adminRows, error: adErr } = await sb
        .from("tbl_admin").select("adminid, role")
        .eq("employeeid", employee.employeeid).order("adminid").limit(1);
      if (adErr) console.error("tbl_admin load failed:", adErr);
      adminRow = (adminRows && adminRows[0]) || null;
    }

    paintAll();
    setPhoto(account.profile_image_url);
    setEditing(true);

    if (!employee) {
      notify("No admin record is linked to your account yet, so Position can’t be saved. " +
        "Everything else works.", true, true);
    }
    return true;
  }

  // ---------- Saving ----------
  async function updateAccount(fields) {
    const { data, error } = await sb.from("tbl_user")
      .update(fields).eq("userid", account.userid).select("userid");
    if (error) {
      console.error("Save failed:", error);
      notify("Could not save: " + error.message, true);
      return false;
    }
    if (!data || !data.length) {
      // RLS blocks updates silently, so confirm a row really changed
      notify("Could not save. You may not have permission to update this profile.", true);
      return false;
    }
    Object.assign(account, fields);
    return true;
  }

  async function savePosition(value) {
    const position = canonicalPosition(value);
    const current = canonicalPosition(adminRow && adminRow.role);

    if (!position) { notify("Please choose a position.", true); return; }
    if (POSITIONS.indexOf(position) === -1 && position !== current) {
      notify("That position isn’t available.", true);
      return;
    }
    if (!employee) {
      notify("Could not save position: no admin record is linked to this account.", true);
      return;
    }
    if (adminRow && adminRow.role === position) return;          // nothing to change

    if (adminRow) {
      const { data, error } = await sb.from("tbl_admin")
        .update({ role: position }).eq("adminid", adminRow.adminid).select("adminid");
      if (error) { console.error(error); notify("Could not save position: " + error.message, true); return; }
      if (!data || !data.length) { notify("Could not save position. You may not have permission.", true); return; }
      adminRow.role = position;
    } else {
      const { data, error } = await sb.from("tbl_admin")
        .insert({ employeeid: employee.employeeid, role: position }).select("adminid, role");
      if (error) { console.error(error); notify("Could not save position: " + error.message, true); return; }
      adminRow = (data && data[0]) || { adminid: null, role: position };
    }
  }

  async function handleSaved(detail) {
    const { key, data, password } = detail || {};
    if (!key || !data) return;

    try {
      switch (key) {
        case "name": {
          const n = data.name || {};
          const full = ((n.first || "") + " " + (n.last || "")).trim();
          // tbl_user holds first name, last name and the full name ("First Last") in username
          if (await updateAccount({ firstname: n.first || null, lastname: n.last || null, username: full || null })) {
            // keep the first/last copy on the employee row in step (best effort)
            if (employee) {
              const { error } = await sb.from("tbl_employee")
                .update({ firstname: n.first || null, lastname: n.last || null })
                .eq("employeeid", employee.employeeid);
              if (error) console.warn("Employee name copy not updated:", error);
            }
          }
          break;
        }
        case "email": {
          const email = String(data.email || "").trim();
          if (!email || email.toLowerCase() === String(authUser.email || "").toLowerCase()) break;
          const { data: res, error } = await sb.auth.updateUser({ email });
          if (error) { console.error(error); notify("Could not update email: " + error.message, true); break; }
          const verified = res && res.user && res.user.email;
          if (verified && verified.toLowerCase() === email.toLowerCase()) {
            authUser.email = verified;                       // changed straight away
            await updateAccount({ email: verified });
          } else {
            notify("Check your new email address to confirm the change.");
          }
          break;
        }
        case "password": {
          if (!password) break;
          const { error } = await sb.auth.updateUser({ password });
          if (error) { console.error(error); notify("Could not update password: " + error.message, true); }
          break;
        }
        case "phone":
          await updateAccount({ phonenumber: data.phone || null });
          break;
        case "age": {
          const age = parseInt(data.age, 10);
          await updateAccount({ age: isFinite(age) ? age : null });
          break;
        }
        case "height": {
          const h = parseHeight(data.height);
          if (!h) { notify("Could not read that height.", true); break; }
          await updateAccount(h);
          break;
        }
        case "weight": {
          const kg = parseWeightKg(data.weight);
          if (kg === undefined) { notify("Could not read that weight.", true); break; }
          await updateAccount({ weight_kg: kg });
          break;
        }
        case "gender":
          await updateAccount({ sex: data.gender || null });
          break;
        case "birthdate":
          await updateAccount({ birthdate: data.birthdate || null });
          break;
        case "position":
          await savePosition(data.position);
          break;
        case "address":
          await updateAccount({ address: data.address || null });
          break;
      }
    } finally {
      syncPage(data);
    }
  }

  // ---------- Start ----------
  showLoading();
  const ready = init().catch(err => {
    console.error("Profile init failed:", err);
    failLoading((err && err.message) || "Something went wrong loading your profile.");
    return false;
  });

  // Registered immediately; saves wait for loading to finish and run one at a time
  let queue = Promise.resolve();
  document.addEventListener("gtg:field-saved", (e) => {
    queue = queue
      .then(async () => { if (await ready) await handleSaved(e.detail); })
      .catch(err => console.error(err));
  });

  // ---------- Photo ----------
  if (uploadInput) {
    uploadInput.addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;                                       // the page rejected it and already shows why
      if (!(await ready)) return;
      if (!/^image\/(jpeg|png)$/.test(file.type)) return;
      if (file.size > MAX_PHOTO_BYTES) return;

      const previous = account.profile_image_url;
      const ext = file.type === "image/png" ? "png" : "jpg";
      const path = authUser.id + "/profile." + ext;
      const { error: upErr } = await sb.storage.from(BUCKET)
        .upload(path, file, { upsert: true, contentType: file.type, cacheControl: "3600" });
      if (upErr) {
        console.error("Upload failed:", upErr);
        notify("Could not upload photo: " + upErr.message, true);
        setPhoto(previous);                                    // the page already previewed the new file
        return;
      }
      const { data } = sb.storage.from(BUCKET).getPublicUrl(path);
      const url = data.publicUrl + "?v=" + Date.now();
      if (await updateAccount({ profile_image_url: url })) setPhoto(url);
      else setPhoto(previous);
    });
  }

  if (removeBtn) {
    removeBtn.addEventListener("click", async () => {
      if (!(await ready)) return;
      const previous = account.profile_image_url;
      const { error: rmErr } = await sb.storage.from(BUCKET)
        .remove([authUser.id + "/profile.jpg", authUser.id + "/profile.png"]);
      if (rmErr) console.error("Could not delete file:", rmErr);
      if (await updateAccount({ profile_image_url: null })) setPhoto(null);
      else setPhoto(previous);
    });
  }
})();