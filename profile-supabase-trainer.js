/* profile-supabase-trainer.js  (v2)
 * Connects edit-profile-trainer.html to Supabase.
 * Chain: auth.uid() -> tbl_user.authid -> tbl_user.userid -> tbl_employee.userid
 * Specialties come from tbl_trainer (by employeeid).
 *
 * Requires (before logout.js): supabase-js CDN, supabase-client.js, this file.
 * The page's inline editor must dispatch a "gtg:field-saved" event.
 */
(function () {
  "use strict";

  const BUCKET = "profile-images";
  const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

  const sb = window.sb;
  if (!sb) { console.error("Supabase client (window.sb) not found. Check script order."); return; }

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
  const tagList = document.querySelector(".tag-list");

  const PLACEHOLDER = "data:image/svg+xml;utf8," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#dcdcd8"/>' +
    '<circle cx="100" cy="78" r="36" fill="#a9a9a4"/><path d="M28 200c4-44 36-68 72-68s68 24 72 68z" fill="#a9a9a4"/></svg>');

  let employee = null;
  let authUser = null;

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

  // Hide the demo data from the HTML and block editing until real data is loaded
  function showLoading() {
    setEditing(false);
    Object.keys(rows).forEach(k => { if (k !== "password") setRowText(k, "Loading…", true); });
    setPhoto(null);
    if (settingsName) settingsName.textContent = "";
    if (tagList) tagList.textContent = "";
  }

  function failLoading(msg) {
    Object.keys(rows).forEach(k => { if (k !== "password") setRowText(k, "Unavailable", true); });
    notify(msg, true, true);
  }

  // ---------- Parsing helpers ----------
  function formatHeight(e) {
    if (e.height_feet === null || e.height_feet === undefined) return "";
    return `${e.height_feet}'${e.height_inches ?? 0}"`;
  }

  function formatDate(iso) {
    const d = new Date(iso + "T00:00:00");
    if (isNaN(d)) return iso;
    return d.toLocaleDateString("en-PH", { year: "numeric", month: "long", day: "numeric" });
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

  // ---------- Load ----------
  // Fills the text AND data-default (the page's editor prefills boxes from it)
  function fill(key, raw, shown) {
    const row = rows[key];
    if (!row) return;
    const v = (raw === null || raw === undefined) ? "" : String(raw);
    row.dataset.default = v;
    const text = v === "" ? "" : (shown !== undefined ? shown : v);
    setRowText(key, text || "Not set", !text);
  }

  async function init() {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) { window.location.href = "index.html"; return false; }
    authUser = session.user;

    sb.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") window.location.href = "index.html";
    });

    const { data: userRow, error: userErr } = await sb
      .from("tbl_user").select("userid").eq("authid", authUser.id).maybeSingle();
    if (userErr || !userRow) {
      console.error("tbl_user lookup failed:", userErr);
      failLoading("Could not load your account.");
      return false;
    }

    const { data: emp, error: empErr } = await sb
      .from("tbl_employee").select("*").eq("userid", userRow.userid).maybeSingle();
    if (empErr) {
      console.error("tbl_employee load failed:", empErr);
      failLoading("Could not load your profile: " + empErr.message);
      return false;
    }
    if (!emp) {
      failLoading("No trainer profile found for your account. Please ask an admin to set it up.");
      return false;
    }
    employee = emp;

    // Specialties (a trainer can have one row or several)
    const { data: trainerRows, error: trErr } = await sb
      .from("tbl_trainer").select("specialty").eq("employeeid", employee.employeeid);
    if (trErr) console.error("tbl_trainer load failed:", trErr);

    if (tagList) {
      const specs = (trainerRows || [])
        .flatMap(r => String(r.specialty || "").split(/[,/|]/))
        .map(s => s.trim())
        .filter(Boolean);
      tagList.textContent = "";
      if (!specs.length) {
        const li = document.createElement("li");
        li.textContent = "No specialization assigned yet.";
        li.style.color = "#6b6b68";
        tagList.appendChild(li);
      } else {
        specs.forEach(s => {
          const li = document.createElement("li");
          li.className = "tag tag--" + s.toLowerCase().replace(/[^a-z0-9]+/g, "-");
          li.textContent = s;
          tagList.appendChild(li);
        });
      }
    }

    const first = employee.firstname || "";
    const last = employee.lastname || "";
    if (rows.name) {
      rows.name.dataset.first = first;
      rows.name.dataset.last = last;
      const full = `${first} ${last}`.trim();
      setRowText("name", full || "Not set", !full);
    }
    fill("email", authUser.email);
    fill("phone", employee.phonenumber);
    fill("age", employee.age);
    fill("height", formatHeight(employee));
    fill("weight", employee.weight_kg !== null && employee.weight_kg !== undefined ? `${employee.weight_kg} kg` : "");
    fill("gender", employee.sex);
    fill("birthdate", employee.birthdate, employee.birthdate ? formatDate(employee.birthdate) : "");
    fill("address", employee.address);
    setRowText("password", "••••••••", false);

    setPhoto(employee.profile_image_url);
    if (settingsName) {
      settingsName.textContent = (first && last) ? `${last}, ${first}` : (first || last || "Trainer");
    }

    setEditing(true);
    return true;
  }

  // ---------- Save ----------
  async function updateEmployee(fields) {
    const { data, error } = await sb.from("tbl_employee")
      .update(fields).eq("employeeid", employee.employeeid).select("employeeid");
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
    Object.assign(employee, fields);
    return true;
  }

  async function handleSaved(detail) {
    const { key, data, password } = detail || {};
    if (!key || !data) return;

    switch (key) {
      case "name": {
        const n = data.name || {};
        if (await updateEmployee({ firstname: n.first || null, lastname: n.last || null })) {
          if (settingsName) settingsName.textContent = `${n.last}, ${n.first}`;
        }
        break;
      }
      case "email": {
        const email = String(data.email || "").trim();
        if (!email || email === authUser.email) break;
        const { error } = await sb.auth.updateUser({ email });
        if (error) { console.error(error); notify("Could not update email: " + error.message, true); }
        else notify("Check your new email address to confirm the change.");
        break;
      }
      case "password": {
        if (!password) break;
        const { error } = await sb.auth.updateUser({ password });
        if (error) { console.error(error); notify("Could not update password: " + error.message, true); }
        break;
      }
      case "phone":
        await updateEmployee({ phonenumber: data.phone || null });
        break;
      case "age": {
        const age = parseInt(data.age, 10);
        await updateEmployee({ age: isFinite(age) ? age : null });
        break;
      }
      case "height": {
        const h = parseHeight(data.height);
        if (!h) { notify("Could not read that height.", true); break; }
        await updateEmployee(h);
        break;
      }
      case "weight": {
        const kg = parseWeightKg(data.weight);
        if (kg === undefined) { notify("Could not read that weight.", true); break; }
        await updateEmployee({ weight_kg: kg });
        break;
      }
      case "gender":
        await updateEmployee({ sex: data.gender || null });
        break;
      case "birthdate":
        await updateEmployee({ birthdate: data.birthdate || null });
        break;
      case "address":
        await updateEmployee({ address: data.address || null });
        break;
    }
  }

  // ---------- Start ----------
  showLoading();
  const ready = init().catch(err => {
    console.error("Profile init failed:", err);
    failLoading("Something went wrong loading your profile.");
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

      const path = `${authUser.id}/profile.jpg`;
      const { error: upErr } = await sb.storage.from(BUCKET)
        .upload(path, file, { upsert: true, contentType: file.type });
      if (upErr) {
        console.error("Upload failed:", upErr);
        notify("Could not upload photo: " + upErr.message, true);
        return;
      }
      const { data } = sb.storage.from(BUCKET).getPublicUrl(path);
      const url = `${data.publicUrl}?v=${Date.now()}`;
      if (await updateEmployee({ profile_image_url: url })) setPhoto(url);
    });
  }

  if (removeBtn) {
    removeBtn.addEventListener("click", async () => {
      if (!(await ready)) return;
      const { error: rmErr } = await sb.storage.from(BUCKET).remove([`${authUser.id}/profile.jpg`]);
      if (rmErr) console.error("Could not delete file:", rmErr);
      if (await updateEmployee({ profile_image_url: null })) setPhoto(null);
    });
  }
})();