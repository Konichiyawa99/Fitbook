/* profile-supabase.js
 * Connects edit-profile.html to Supabase.
 * Chain: auth.uid() -> tbl_user.authid -> tbl_user.userid -> tbl_member.userid
 *
 * Load order in edit-profile.html (all before logout.js):
 *   supabase-js CDN -> supabase-client.js -> profile-supabase.js
 */
(async function () {
  "use strict";

  const BUCKET = "profile-images";
  const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
  const SAVE_DELAY_MS = 500;
  const FIELD_KEYS = ["name", "email", "phone", "age", "height", "weight", "gender", "birthdate", "address"];

  // Reuse the client from supabase-client.js (or auth.js) if it exists
  const sb = window.sb;
  if (!sb) { console.error("Supabase client (window.sb) not found. Check script order."); return; }

  // ---------- DOM helpers ----------
  const rows = {};
  document.querySelectorAll(".info-row").forEach(r => { rows[r.dataset.key] = r; });
  const cell = k => rows[k] ? rows[k].querySelector(".info-row__value") : null;
  const avatar = document.getElementById("avatar-preview");
  const toast = document.getElementById("info-toast");
  const settingsImg = document.querySelector(".settings-panel__profile img");
  const settingsName = document.querySelector(".settings-panel__profile-name");

  let toastTimer;
  function notify(msg) {
    if (!toast) return;
    toast.textContent = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.textContent = ""; }, 3500);
  }

  function setPhoto(url) {
    [avatar, settingsImg].forEach(img => {
      if (!img) return;
      if (url) img.src = url; else img.removeAttribute("src");
    });
  }

  // ---------- Session ----------
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { window.location.href = "index.html"; return; }
  const authUser = session.user;

  sb.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT") window.location.href = "index.html";
  });

  // ---------- Load user + member (create the member row if missing) ----------
  const { data: userRow, error: userErr } = await sb
    .from("tbl_user").select("userid").eq("authid", authUser.id).maybeSingle();
  if (userErr || !userRow) {
    console.error("tbl_user lookup failed:", userErr);
    notify("Could not load your account.");
    return;
  }

  let { data: member, error: memberErr } = await sb
    .from("tbl_member").select("*").eq("userid", userRow.userid).maybeSingle();
  if (memberErr) {
    console.error("tbl_member load failed:", memberErr);
    notify("Could not load your profile.");
    return;
  }
  if (!member) {
    const { data: created, error: createErr } = await sb
      .from("tbl_member").insert({ userid: userRow.userid }).select().single();
    if (createErr) {
      console.error("Could not create member row:", createErr);
      notify("Could not create your profile.");
      return;
    }
    member = created;
  }

  // ---------- Observer (declared early so our own writes can be discarded) ----------
  let saveTimer;
  const observer = new MutationObserver(() => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, SAVE_DELAY_MS);
  });

  // ---------- DB -> page ----------
  function formatHeight(m) {
    if (m.height_feet === null || m.height_feet === undefined) return "";
    return `${m.height_feet}'${m.height_inches ?? 0}"`;
  }

  function render(m) {
    const fullName = [m.firstname, m.lastname].filter(Boolean).join(" ");
    const display = {
      name: fullName,
      email: authUser.email,
      phone: m.phonenumber,
      age: m.age,
      height: formatHeight(m),
      weight: m.weight_kg !== null && m.weight_kg !== undefined ? `${m.weight_kg} kg` : "",
      gender: m.sex,
      birthdate: m.birthdate,
      address: m.address
    };

    FIELD_KEYS.forEach(k => {
      const el = cell(k);
      if (!el) return;
      const v = display[k];
      el.textContent = (v === null || v === undefined || v === "") ? "Not set" : String(v);
    });
    const pw = cell("password");
    if (pw) pw.textContent = "••••••••";

    setPhoto(m.profile_image_url);
    if (settingsName) settingsName.textContent = fullName;

    // Our own writes must not trigger a save
    observer.takeRecords();
  }

  render(member);

  // Start watching only after the first render
  FIELD_KEYS.forEach(k => {
    const el = cell(k);
    if (el) observer.observe(el, { childList: true, characterData: true, subtree: true });
  });

  // ---------- page -> DB ----------
  function val(k) {
    const el = cell(k);
    const t = el ? el.textContent.trim() : "";
    return (!t || t === "Not set") ? null : t;
  }

  function parseBirthdate(s) {
    if (!s) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const d = new Date(s);
    if (isNaN(d)) return null;
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `${d.getFullYear()}-${mm}-${dd}`;
  }

  function buildUpdate() {
    const out = {};

    const name = val("name");
    if (name) {
      const i = name.lastIndexOf(" ");
      out.firstname = i > 0 ? name.slice(0, i).trim() : name;
      out.lastname = i > 0 ? name.slice(i + 1).trim() : "";
    }

    out.phonenumber = val("phone");
    out.address = val("address");
    out.sex = val("gender");

    const age = parseInt(val("age"), 10);
    out.age = Number.isFinite(age) ? age : null;

    const weight = parseFloat(val("weight"));
    out.weight_kg = Number.isFinite(weight) ? weight : null;

    // Accepts 5'5", 5 ft 5 in, 5'5, 5
    const h = (val("height") || "").match(/(\d+)(?:\D+(\d+))?/);
    out.height_feet = h ? parseInt(h[1], 10) : null;
    out.height_inches = h && h[2] ? parseInt(h[2], 10) : 0;

    out.birthdate = parseBirthdate(val("birthdate"));
    return out;
  }

  let lastEmail = authUser.email;
  let saving = false;
  let pendingSave = false;

  async function save() {
    if (saving) { pendingSave = true; return; }
    saving = true;
    try {
      const { error } = await sb.from("tbl_member")
        .update(buildUpdate()).eq("memberid", member.memberid);
      if (error) {
        console.error("Save failed:", error);
        notify("Could not save changes.");
      } else {
        notify("Saved.");
        const n = val("name");
        if (settingsName && n) settingsName.textContent = n;
      }

      const email = val("email");
      if (email && email !== lastEmail) {
        const { error: emailErr } = await sb.auth.updateUser({ email });
        if (emailErr) {
          console.error("Email update failed:", emailErr);
          notify("Could not update email: " + emailErr.message);
        } else {
          lastEmail = email;
          notify("Check your new email address to confirm the change.");
        }
      }
    } finally {
      saving = false;
      if (pendingSave) { pendingSave = false; save(); }
    }
  }

  // ---------- Password ----------
  // Never read the password from the page (it only shows dots).
  // Call this from your password edit handler with the value typed by the user:
  //   const err = await window.updateMemberPassword(newPassword);
  window.updateMemberPassword = async function (newPassword) {
    if (!newPassword || newPassword.length < 6) {
      notify("Password must be at least 6 characters.");
      return new Error("Password too short");
    }
    const { error } = await sb.auth.updateUser({ password: newPassword });
    if (error) {
      console.error("Password update failed:", error);
      notify("Could not update password: " + error.message);
      return error;
    }
    notify("Password updated.");
    return null;
  };

  // ---------- Photo upload ----------
  const photoPath = `${authUser.id}/profile.jpg`;

  const uploadInput = document.getElementById("avatar-upload");
  if (uploadInput) {
    uploadInput.addEventListener("change", async (e) => {
      const file = e.target.files[0];
      e.target.value = "";
      if (!file) return;
      if (!file.type.startsWith("image/")) { notify("Please choose an image file."); return; }
      if (file.size > MAX_PHOTO_BYTES) { notify("Max photo size is 5MB."); return; }

      const { error: upErr } = await sb.storage.from(BUCKET)
        .upload(photoPath, file, { upsert: true, contentType: file.type });
      if (upErr) {
        console.error("Upload failed:", upErr);
        notify("Could not upload photo.");
        return;
      }

      const { data } = sb.storage.from(BUCKET).getPublicUrl(photoPath);
      const url = `${data.publicUrl}?v=${Date.now()}`;
      const { error: dbErr } = await sb.from("tbl_member")
        .update({ profile_image_url: url }).eq("memberid", member.memberid);
      if (dbErr) {
        console.error("Saving photo URL failed:", dbErr);
        notify("Photo uploaded but could not be saved.");
        return;
      }
      member.profile_image_url = url;
      setPhoto(url);
      notify("Photo updated.");
    });
  }

  // ---------- Photo remove ----------
  const removeBtn = document.querySelector(".edit-profile-photo__actions .btn-outline-plain");
  if (removeBtn) {
    removeBtn.addEventListener("click", async () => {
      const { error: rmErr } = await sb.storage.from(BUCKET).remove([photoPath]);
      if (rmErr) console.error("Could not delete file:", rmErr);

      const { error: dbErr } = await sb.from("tbl_member")
        .update({ profile_image_url: null }).eq("memberid", member.memberid);
      if (dbErr) {
        console.error("Clearing photo URL failed:", dbErr);
        notify("Could not remove photo.");
        return;
      }
      member.profile_image_url = null;
      setPhoto(null);
      notify("Photo removed.");
    });
  }
})();