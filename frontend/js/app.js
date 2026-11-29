/* KostHub frontend — vanilla JS, tanpa build step.
   Semua komunikasi ke backend memakai fetch() + JSON melalui HTTP. */

const API = "";
const state = {
  token: localStorage.getItem("kosthub_token") || "",
  user: null,
  route: "dashboard",
  kamar: [],
  penghuni: [],
  pembayaran: [],
  dashboard: null,
};

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const esc = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[ch]));

const rupiah = (n) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency", currency: "IDR", maximumFractionDigits: 0,
  }).format(Number(n) || 0);

const tanggal = (iso) => {
  if (!iso) return "—";
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit", month: "short", year: "numeric",
  }).format(d);
};

const bulanLabel = (ym) => {
  if (!ym) return "—";
  const d = new Date(`${ym}-01T00:00:00`);
  return new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric" }).format(d);
};

const icon = (name, cls = "icon") =>
  `<svg class="${cls}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;

/* ------------------------------- HTTP ---------------------------------- */
async function api(path, { method = "GET", body, auth = true } = {}) {
  const headers = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (auth && state.token) headers.Authorization = `Bearer ${state.token}`;

  const res = await fetch(`${API}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  let data = null;
  try { data = await res.json(); } catch { /* respons tanpa body */ }

  if (!res.ok) {
    if (res.status === 401 && auth) {
      clearSession();
      showAuth();
    }
    throw new Error(data?.error || `Permintaan gagal (HTTP ${res.status}).`);
  }
  return data;
}

/* ------------------------------- session -------------------------------- */
function saveSession(token, user) {
  state.token = token;
  state.user = user;
  localStorage.setItem("kosthub_token", token);
}

function clearSession() {
  state.token = "";
  state.user = null;
  localStorage.removeItem("kosthub_token");
}

function showAuth() {
  $("#appShell").hidden = true;
  $("#authPage").hidden = false;
  $("#loginBlock").hidden = false;
  $("#registerBlock").hidden = true;
  closeModal();
  setTimeout(() => $("#loginForm input[name=email]")?.focus(), 30);
}

function showApp() {
  $("#authPage").hidden = true;
  $("#appShell").hidden = false;
  $("#userName").textContent = state.user?.nama || "Pengelola";
  $("#userEmail").textContent = state.user?.email || "";
  $("#userInitial").textContent = (state.user?.nama || "P")[0].toUpperCase();
  if (!location.hash) history.replaceState(null, "", "#dashboard");
  handleRoute();
}

$("#loginForm")?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = $("button[type=submit]", form);
  const errorBox = $("#loginError");
  errorBox.textContent = "";
  button.disabled = true;
  button.textContent = "Memproses…";
  try {
    const payload = Object.fromEntries(new FormData(form));
    const data = await api("/api/auth/login", { method: "POST", body: payload, auth: false });
    saveSession(data.token, data.user);
    showApp();
  } catch (error) {
    errorBox.textContent = error.message;
  } finally {
    button.disabled = false;
    button.textContent = "Masuk";
  }
});

$("#registerForm")?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = $("button[type=submit]", form);
  const errorBox = $("#registerError");
  errorBox.textContent = "";
  button.disabled = true;
  button.textContent = "Memproses…";
  try {
    const payload = Object.fromEntries(new FormData(form));
    await api("/api/auth/register", { method: "POST", body: payload, auth: false });
    const login = await api("/api/auth/login", {
      method: "POST",
      body: { email: payload.email, password: payload.password },
      auth: false,
    });
    saveSession(login.token, login.user);
    showApp();
    toast("Akun berhasil dibuat. Selamat datang di KostHub.");
  } catch (error) {
    errorBox.textContent = error.message;
  } finally {
    button.disabled = false;
    button.textContent = "Daftar";
  }
});

$("#showRegister")?.addEventListener("click", () => {
  $("#loginBlock").hidden = true;
  $("#registerBlock").hidden = false;
  $("#registerForm input[name=nama]")?.focus();
});
$("#showLogin")?.addEventListener("click", () => {
  $("#registerBlock").hidden = true;
  $("#loginBlock").hidden = false;
  $("#loginForm input[name=email]")?.focus();
});

$("#logoutBtn")?.addEventListener("click", async () => {
  try { await api("/api/auth/logout", { method: "POST" }); } catch { /* tetap keluar */ }
  clearSession();
  showAuth();
  toast("Anda keluar dari KostHub.");
});

/* ------------------------------- routing -------------------------------- */
const ROUTES = {
  dashboard: { title: "Dashboard", crumb: "Dashboard" },
  kamar: { title: "Data Kamar", crumb: "Kamar" },
  penghuni: { title: "Data Penghuni", crumb: "Penghuni" },
  pembayaran: { title: "Pembayaran", crumb: "Pembayaran" },
};

function currentRoute() {
  const raw = location.hash.replace("#", "") || "dashboard";
  return ROUTES[raw] ? raw : "dashboard";
}

function handleRoute() {
  state.route = currentRoute();
  const meta = ROUTES[state.route];
  $("#pageTitle").textContent = meta.title;
  $("#crumb").textContent = meta.crumb;
  document.title = `${meta.title} — KostHub`;
  $$(".nav-item").forEach((el) => {
    const active = el.dataset.route === state.route;
    el.classList.toggle("active", active);
    if (active) el.setAttribute("aria-current", "page"); else el.removeAttribute("aria-current");
  });
  $("#globalSearch").value = "";
  loadRoute();
}

window.addEventListener("hashchange", () => {
  if (!state.token) return;
  handleRoute();
});

/* ------------------------------- data ----------------------------------- */
async function refreshData() {
  const [kamar, penghuni, pembayaran, dashboard] = await Promise.all([
    api("/api/kamar"),
    api("/api/penghuni"),
    api("/api/pembayaran"),
    api("/api/dashboard"),
  ]);
  Object.assign(state, { kamar, penghuni, pembayaran, dashboard });
}

const penghuniById = (id) => state.penghuni.find((p) => p.id === Number(id));
const kamarById = (id) => state.kamar.find((k) => k.id === Number(id));

async function loadRoute() {
  const root = $("#viewRoot");
  root.innerHTML = `<div class="card"><div class="skeleton"><span></span><span></span><span></span></div></div>`;
  try {
    await refreshData();
    renderRoute();
  } catch (error) {
    if (state.token) {
      root.innerHTML = `<div class="card"><div class="empty">
        ${icon("alert")}<strong>Data gagal dimuat</strong>
        <p>${esc(error.message)}</p>
        <button class="btn btn-secondary" id="retryLoad">${icon("refresh")} Coba lagi</button>
      </div></div>`;
      $("#retryLoad")?.addEventListener("click", loadRoute);
    }
  }
}

function renderRoute() {
  setPrimaryAction();
  const renderers = {
    dashboard: renderDashboard,
    kamar: renderKamar,
    penghuni: renderPenghuni,
    pembayaran: renderPembayaran,
  };
  renderers[state.route]();
  bindTableSearch();
}

/* ------------------------------ dashboard ------------------------------- */
function renderDashboard() {
  const d = state.dashboard;
  const total = d.total_kamar || 1;
  const persen = Math.round((d.kamar_terisi / total) * 100);
  const latest = [...d.tagihan_belum].sort((a, b) => (a.bulan < b.bulan ? 1 : -1)).slice(0, 5);

  $("#viewRoot").innerHTML = `
    <div class="page-head">
      <div>
        <h1>Selamat datang, ${esc((state.user?.nama || "Pengelola").split(" ")[0])}</h1>
        <p>Ringkasan okupansi dan tagihan kos per ${esc(bulanLabel(d.bulan))}.</p>
      </div>
      <div class="page-head-actions">
        <button class="btn btn-secondary" id="quickRekap">${icon("receipt")} Rekap tagihan</button>
      </div>
    </div>

    <div class="grid-stats">
      ${statCard("door", "Total kamar", d.total_kamar, `${d.kamar_terisi} terisi · ${d.kamar_kosong} kosong`)}
      ${statCard("users", "Penghuni aktif", d.penghuni_aktif, "Dari data penghuni berstatus aktif", "amber")}
      ${statCard("wallet", "Pendapatan bulan ini", rupiah(d.pendapatan_bulan), "Tagihan berstatus lunas", "dark")}
      ${statCard("alert", "Tagihan belum lunas", d.tagihan_belum.length, "Perlu ditindaklanjuti", "amber")}
    </div>

    <div class="grid-2">
      <section class="card">
        <div class="card-head">
          <div><h3>Okupansi per tipe kamar</h3><p>Perbandingan kamar terisi dan total kamar.</p></div>
          <span class="badge teal">${persen}% terisi</span>
        </div>
        <div class="card-body">
          <div class="occupancy">
            ${d.per_tipe.map((row) => {
              const pct = row.total ? Math.round((row.terisi / row.total) * 100) : 0;
              return `<div>
                <div class="occ-row-head">
                  <strong>${esc(row.tipe)}</strong>
                  <span>${row.terisi} / ${row.total} kamar · ${pct}%</span>
                </div>
                <div class="bar ${row.tipe === "Premium" ? "amber" : ""}"><span style="width:${pct}%"></span></div>
              </div>`;
            }).join("")}
          </div>
          <div class="occ-foot">
            <div><span>Kamar siap disewa</span><strong>${d.kamar_kosong} kamar</strong></div>
            <div><span>Rata-rata okupansi</span><strong>${persen}%</strong></div>
            <a class="btn btn-secondary btn-sm" href="#kamar">Kelola kamar ${icon("arrow")}</a>
          </div>
        </div>
      </section>

      <section class="card">
        <div class="card-head">
          <div><h3>Tagihan belum lunas</h3><p>Tagihan aktif yang menunggu pembayaran.</p></div>
          <a href="#pembayaran" class="link">Lihat semua</a>
        </div>
        <div class="table-wrap">
          ${latest.length ? `
          <table class="data">
            <thead><tr><th>Penghuni</th><th>Tagihan</th><th></th></tr></thead>
            <tbody>
              ${latest.map((b) => `<tr>
                <td><div class="cell-main">${esc(b.nama)}</div><div class="cell-sub">${esc(bulanLabel(b.bulan))}</div></td>
                <td class="money">${rupiah(b.jumlah)}</td>
                <td><div class="row-actions"><button class="btn btn-sm btn-secondary" data-action="bayar" data-id="${b.id}">${icon("check")} Tandai lunas</button></div></td>
              </tr>`).join("")}
            </tbody>
          </table>` : `<div class="empty">${icon("check")}<strong>Semua tagihan lunas</strong><p>Tidak ada tagihan yang tertunggak.</p></div>`}
        </div>
      </section>
    </div>`;

  $("#quickRekap")?.addEventListener("click", openRekapModal);
}

function statCard(ic, label, value, meta, tone = "") {
  return `<article class="stat-card">
    <div class="stat-top"><span class="stat-label">${esc(label)}</span>
      <span class="stat-icon ${tone}">${icon(ic)}</span></div>
    <p class="stat-value">${esc(value)}</p>
    <p class="stat-meta">${meta}</p>
  </article>`;
}

/* -------------------------------- kamar --------------------------------- */
function renderKamar() {
  $("#viewRoot").innerHTML = `
    <div class="page-head">
      <div><h1>Data kamar</h1><p>Kelola unit kamar, harga sewa, fasilitas, dan status okupansi.</p></div>
    </div>
    <section class="card">
      <div class="toolbar">
        <label class="search-box">${icon("search")}
          <input type="search" id="tableSearch" placeholder="Cari nomor atau tipe kamar…">
        </label>
        <select class="select" id="statusFilter" aria-label="Filter status">
          <option value="">Semua status</option>
          <option value="kosong">Kosong</option>
          <option value="terisi">Terisi</option>
        </select>
        <span class="toolbar-meta">${state.kamar.length} kamar</span>
      </div>
      <div class="table-wrap">
        <table class="data" id="dataTable">
          <thead><tr>
            <th>Kamar</th><th>Tipe</th><th>Harga / bulan</th><th>Fasilitas</th><th>Status</th><th style="text-align:right">Aksi</th>
          </tr></thead>
          <tbody>
            ${state.kamar.length ? state.kamar.map((k) => `
              <tr data-search="${esc((k.nomor + " " + k.tipe).toLowerCase())}" data-status="${esc(k.status)}">
                <td><div class="cell-main">${esc(k.nomor)}</div><div class="cell-sub">ID kamar #${k.id}</div></td>
                <td>${esc(k.tipe)}</td>
                <td class="money">${rupiah(k.harga_bulanan)}</td>
                <td><div class="cell-sub" style="max-width:260px">${esc(k.fasilitas || "—")}</div></td>
                <td><span class="badge ${k.status === "terisi" ? "success" : "neutral"}">${k.status === "terisi" ? "Terisi" : "Kosong"}</span></td>
                <td><div class="row-actions">
                  <button class="icon-btn" data-action="edit-kamar" data-id="${k.id}" title="Ubah kamar" aria-label="Ubah kamar ${esc(k.nomor)}">${icon("edit")}</button>
                  <button class="icon-btn danger" data-action="hapus-kamar" data-id="${k.id}" title="Hapus kamar" aria-label="Hapus kamar ${esc(k.nomor)}">${icon("trash")}</button>
                </div></td>
              </tr>`).join("") : `<tr><td colspan="6"><div class="empty">${icon("door")}<strong>Belum ada kamar</strong><p>Tambahkan kamar pertama untuk mulai mengelola kos.</p></div></td></tr>`}
          </tbody>
        </table>
      </div>
    </section>`;
}

/* ------------------------------- penghuni -------------------------------- */
function renderPenghuni() {
  $("#viewRoot").innerHTML = `
    <div class="page-head">
      <div><h1>Data penghuni</h1><p>Catat penghuni, kamar yang ditempati, dan status sewa.</p></div>
    </div>
    <section class="card">
      <div class="toolbar">
        <label class="search-box">${icon("search")}
          <input type="search" id="tableSearch" placeholder="Cari nama, NIM, atau nomor HP…">
        </label>
        <select class="select" id="statusFilter" aria-label="Filter status">
          <option value="">Semua status</option>
          <option value="aktif">Aktif</option>
          <option value="non-aktif">Non-aktif</option>
        </select>
        <span class="toolbar-meta">${state.penghuni.length} penghuni</span>
      </div>
      <div class="table-wrap">
        <table class="data" id="dataTable">
          <thead><tr>
            <th>Penghuni</th><th>Kontak</th><th>Kamar</th><th>Masuk</th><th>Status</th><th style="text-align:right">Aksi</th>
          </tr></thead>
          <tbody>
            ${state.penghuni.length ? state.penghuni.map((p) => {
              const room = p.kamar_id ? kamarById(p.kamar_id) : null;
              return `<tr data-search="${esc((p.nama + " " + p.nim + " " + p.no_hp).toLowerCase())}" data-status="${esc(p.status)}">
                <td><div class="cell-main">${esc(p.nama)}</div><div class="cell-sub">${esc(p.nim || "NIM belum diisi")}</div></td>
                <td>${esc(p.no_hp || "—")}</td>
                <td>${room ? `<div class="cell-main">${esc(room.nomor)}</div><div class="cell-sub">${esc(room.tipe)}</div>` : `<span class="badge neutral">Belum check-in</span>`}</td>
                <td>${esc(tanggal(p.tanggal_masuk))}</td>
                <td><span class="badge ${p.status === "aktif" ? "success" : "neutral"}">${p.status === "aktif" ? "Aktif" : "Non-aktif"}</span></td>
                <td><div class="row-actions">
                  ${p.status === "aktif" ? `<button class="icon-btn" data-action="checkout" data-id="${p.id}" title="Check-out" aria-label="Check-out ${esc(p.nama)}">${icon("logout")}</button>` : ""}
                  <button class="icon-btn" data-action="edit-penghuni" data-id="${p.id}" title="Ubah penghuni" aria-label="Ubah penghuni ${esc(p.nama)}">${icon("edit")}</button>
                  <button class="icon-btn danger" data-action="hapus-penghuni" data-id="${p.id}" title="Hapus penghuni" aria-label="Hapus penghuni ${esc(p.nama)}">${icon("trash")}</button>
                </div></td>
              </tr>`;
            }).join("") : `<tr><td colspan="6"><div class="empty">${icon("users")}<strong>Belum ada penghuni</strong><p>Tambahkan penghuni untuk mencatat hunian dan tagihan.</p></div></td></tr>`}
          </tbody>
        </table>
      </div>
    </section>`;
}

/* ------------------------------ pembayaran ------------------------------ */
function renderPembayaran() {
  const sorted = [...state.pembayaran].sort((a, b) =>
    a.bulan === b.bulan ? b.id - a.id : (a.bulan < b.bulan ? 1 : -1));

  $("#viewRoot").innerHTML = `
    <div class="page-head">
      <div><h1>Pembayaran</h1><p>Tagihan bulanan, status pelunasan, dan rekap otomatis penghuni aktif.</p></div>
      <div class="page-head-actions">
        <button class="btn btn-secondary" id="rekapBtn">${icon("receipt")} Buat tagihan bulan ini</button>
      </div>
    </div>
    <section class="card">
      <div class="toolbar">
        <label class="search-box">${icon("search")}
          <input type="search" id="tableSearch" placeholder="Cari nama penghuni atau bulan…">
        </label>
        <select class="select" id="statusFilter" aria-label="Filter status">
          <option value="">Semua status</option>
          <option value="lunas">Lunas</option>
          <option value="belum">Belum lunas</option>
        </select>
        <span class="toolbar-meta">${state.pembayaran.length} tagihan</span>
      </div>
      <div class="table-wrap">
        <table class="data" id="dataTable">
          <thead><tr>
            <th>Penghuni</th><th>Bulan</th><th>Jumlah</th><th>Tanggal bayar</th><th>Status</th><th style="text-align:right">Aksi</th>
          </tr></thead>
          <tbody>
            ${sorted.length ? sorted.map((b) => {
              const p = penghuniById(b.penghuni_id);
              return `<tr data-search="${esc(((p?.nama || "") + " " + b.bulan).toLowerCase())}" data-status="${esc(b.status)}">
                <td><div class="cell-main">${esc(p?.nama || "Penghuni dihapus")}</div><div class="cell-sub">${esc(p?.nim || "—")}</div></td>
                <td>${esc(bulanLabel(b.bulan))}</td>
                <td class="money">${rupiah(b.jumlah)}</td>
                <td>${esc(tanggal(b.tanggal_bayar))}</td>
                <td><span class="badge ${b.status === "lunas" ? "success" : "warn"}">${b.status === "lunas" ? "Lunas" : "Belum lunas"}</span></td>
                <td><div class="row-actions">
                  ${b.status === "belum" ? `<button class="icon-btn" data-action="bayar" data-id="${b.id}" title="Tandai lunas" aria-label="Tandai lunas">${icon("check")}</button>` : ""}
                  <button class="icon-btn" data-action="edit-pembayaran" data-id="${b.id}" title="Ubah tagihan" aria-label="Ubah tagihan">${icon("edit")}</button>
                  <button class="icon-btn danger" data-action="hapus-pembayaran" data-id="${b.id}" title="Hapus tagihan" aria-label="Hapus tagihan">${icon("trash")}</button>
                </div></td>
              </tr>`;
            }).join("") : `<tr><td colspan="6"><div class="empty">${icon("wallet")}<strong>Belum ada tagihan</strong><p>Gunakan tombol rekap untuk membuat tagihan penghuni aktif.</p></div></td></tr>`}
          </tbody>
        </table>
      </div>
    </section>`;

  $("#rekapBtn")?.addEventListener("click", openRekapModal);
}

/* ----------------------------- topbar action ---------------------------- */
function setPrimaryAction() {
  const btn = $("#primaryAction");
  const labels = {
    kamar: "Tambah kamar",
    penghuni: "Tambah penghuni",
    pembayaran: "Tambah tagihan",
  };
  if (!labels[state.route]) {
    btn.hidden = true;
    btn.onclick = null;
    return;
  }
  btn.hidden = false;
  $("span", btn).textContent = labels[state.route];
  btn.onclick = () => {
    if (state.route === "kamar") openKamarModal();
    if (state.route === "penghuni") openPenghuniModal();
    if (state.route === "pembayaran") openPembayaranModal();
  };
}

/* ------------------------------- filters -------------------------------- */
function bindTableSearch() {
  const input = $("#tableSearch");
  const global = $("#globalSearch");
  const select = $("#statusFilter");
  const rows = $$("#dataTable tbody tr[data-search]");

  const apply = () => {
    const q = (input?.value || global?.value || "").trim().toLowerCase();
    const status = select?.value || "";
    rows.forEach((row) => {
      const matchQ = !q || row.dataset.search.includes(q);
      const matchS = !status || row.dataset.status === status;
      row.classList.toggle("filtered-out", !matchQ || !matchS);
    });
  };

  input?.addEventListener("input", apply);
  global?.addEventListener("input", apply);
  select?.addEventListener("change", apply);
}

/* ------------------------------- modals --------------------------------- */
let lastFocused = null;

function openModal({ kicker = "FORM", title, body, submitLabel = "Simpan", danger = false, onSubmit }) {
  lastFocused = document.activeElement;
  const root = $("#modalRoot");
  $("#modalKicker").textContent = kicker;
  $("#modalTitle").textContent = title;
  $("#modalBody").innerHTML = `<form id="modalForm" novalidate>${body}</form>`;
  $("#modalFoot").innerHTML = `
    <button type="button" class="btn btn-secondary" data-close-modal>Batal</button>
    <button type="submit" form="modalForm" class="btn ${danger ? "btn-danger" : "btn-primary"}">${esc(submitLabel)}</button>`;
  root.hidden = false;
  document.body.style.overflow = "hidden";

  const form = $("#modalForm");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = $("button[type=submit]", $("#modalFoot"));
    submit.disabled = true;
    const original = submit.textContent;
    submit.textContent = "Menyimpan…";
    try {
      await onSubmit(Object.fromEntries(new FormData(form)));
      closeModal();
    } catch (error) {
      toast(error.message, "error");
    } finally {
      submit.disabled = false;
      submit.textContent = original;
    }
  });
  setTimeout(() => $("input, select, textarea", form)?.focus(), 30);
}

function closeModal() {
  const root = $("#modalRoot");
  if (!root || root.hidden) return;
  root.hidden = true;
  document.body.style.overflow = "";
  $("#modalBody").innerHTML = "";
  $("#modalFoot").innerHTML = "";
  lastFocused?.focus?.();
}

$("#modalRoot")?.addEventListener("click", (event) => {
  if (event.target.closest("[data-close-modal]")) closeModal();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !$("#modalRoot").hidden) closeModal();
});

/* ------------------------------ CRUD forms ------------------------------- */
function openKamarModal(kamar = null) {
  const editing = Boolean(kamar);
  openModal({
    kicker: editing ? "UBAH DATA" : "DATA BARU",
    title: editing ? `Ubah kamar ${kamar.nomor}` : "Tambah kamar",
    submitLabel: editing ? "Simpan perubahan" : "Tambah kamar",
    body: `
      <div class="form-grid">
        <label class="field"><span>Nomor kamar</span>
          <input name="nomor" value="${esc(kamar?.nomor || "")}" placeholder="Contoh: A-103" required>
        </label>
        <label class="field"><span>Tipe kamar</span>
          <select name="tipe" required>
            ${["Standard", "Deluxe", "Premium"].map((t) => `<option ${kamar?.tipe === t ? "selected" : ""}>${t}</option>`).join("")}
          </select>
        </label>
        <label class="field"><span>Harga sewa / bulan (Rp)</span>
          <input type="number" name="harga_bulanan" min="100000" step="50000" value="${kamar?.harga_bulanan || 750000}" required>
        </label>
        <label class="field"><span>Status</span>
          <select name="status" ${editing ? "" : "disabled"}>
            <option value="kosong" ${kamar?.status !== "terisi" ? "selected" : ""}>Kosong</option>
            <option value="terisi" ${kamar?.status === "terisi" ? "selected" : ""}>Terisi</option>
          </select>
          ${editing ? "" : `<span class="field-hint">Kamar baru otomatis kosong; status berubah saat check-in.</span>`}
        </label>
        <label class="field span-2"><span>Fasilitas</span>
          <textarea name="fasilitas" placeholder="Kasur, lemari, wifi…">${esc(kamar?.fasilitas || "")}</textarea>
        </label>
      </div>`,
    onSubmit: async (values) => {
      const payload = {
        ...values,
        harga_bulanan: Number(values.harga_bulanan),
        status: editing ? values.status : "kosong",
      };
      if (editing) await api(`/api/kamar/${kamar.id}`, { method: "PUT", body: payload });
      else await api("/api/kamar", { method: "POST", body: payload });
      toast(editing ? "Data kamar diperbarui." : "Kamar baru ditambahkan.");
      await loadRoute();
    },
  });
}

function openPenghuniModal(penghuni = null) {
  const editing = Boolean(penghuni);
  const rooms = state.kamar.filter((k) => k.status === "kosong" || k.id === penghuni?.kamar_id);
  openModal({
    kicker: editing ? "UBAH DATA" : "CHECK-IN",
    title: editing ? `Ubah penghuni ${penghuni.nama}` : "Tambah penghuni",
    submitLabel: editing ? "Simpan perubahan" : "Tambah penghuni",
    body: `
      <div class="form-grid">
        <label class="field span-2"><span>Nama lengkap</span>
          <input name="nama" value="${esc(penghuni?.nama || "")}" placeholder="Nama penghuni" required>
        </label>
        <label class="field"><span>NIM</span>
          <input name="nim" value="${esc(penghuni?.nim || "")}" placeholder="1030125xxxxx">
        </label>
        <label class="field"><span>Nomor HP</span>
          <input name="no_hp" value="${esc(penghuni?.no_hp || "")}" placeholder="08xxxxxxxxxx">
        </label>
        <label class="field"><span>Kamar</span>
          <select name="kamar_id">
            <option value="">Tanpa kamar (belum check-in)</option>
            ${rooms.map((k) => `<option value="${k.id}" ${penghuni?.kamar_id === k.id ? "selected" : ""}>${esc(k.nomor)} — ${esc(k.tipe)} — ${rupiah(k.harga_bulanan)}</option>`).join("")}
          </select>
        </label>
        <label class="field"><span>Tanggal masuk</span>
          <input type="date" name="tanggal_masuk" value="${esc(penghuni?.tanggal_masuk || new Date().toISOString().slice(0, 10))}">
        </label>
        ${editing ? `<label class="field"><span>Status</span>
          <select name="status">
            <option value="aktif" ${penghuni.status === "aktif" ? "selected" : ""}>Aktif</option>
            <option value="non-aktif" ${penghuni.status === "non-aktif" ? "selected" : ""}>Non-aktif</option>
          </select>
        </label>` : ""}
      </div>
      <p class="modal-note">Memilih kamar akan otomatis mengubah status kamar menjadi <strong>terisi</strong> pada backend. Penghuni non-aktif tetap dapat diubah menjadi aktif kembali.</p>`,
    onSubmit: async (values) => {
      const payload = {
        ...values,
        kamar_id: values.kamar_id ? Number(values.kamar_id) : null,
        status: values.status || (editing ? penghuni.status : "aktif"),
      };
      if (editing) await api(`/api/penghuni/${penghuni.id}`, { method: "PUT", body: payload });
      else await api("/api/penghuni", { method: "POST", body: payload });
      toast(editing ? "Data penghuni diperbarui." : "Penghuni berhasil ditambahkan.");
      await loadRoute();
    },
  });
}

function openPembayaranModal(pembayaran = null) {
  const editing = Boolean(pembayaran);
  openModal({
    kicker: editing ? "UBAH TAGIHAN" : "TAGIHAN BARU",
    title: editing ? "Ubah tagihan" : "Tambah tagihan",
    submitLabel: editing ? "Simpan perubahan" : "Tambah tagihan",
    body: `
      <div class="form-grid">
        <label class="field span-2"><span>Penghuni</span>
          <select name="penghuni_id" required>
            ${state.penghuni.map((p) => `<option value="${p.id}" ${pembayaran?.penghuni_id === p.id ? "selected" : ""}>${esc(p.nama)}${p.status === "non-aktif" ? " (non-aktif)" : ""}</option>`).join("")}
          </select>
        </label>
        <label class="field"><span>Bulan tagihan</span>
          <input type="month" name="bulan" value="${esc(pembayaran?.bulan || new Date().toISOString().slice(0, 7))}" required>
        </label>
        <label class="field"><span>Jumlah (Rp)</span>
          <input type="number" name="jumlah" min="1" step="50000" value="${pembayaran?.jumlah || 750000}" required>
        </label>
        <label class="field"><span>Status</span>
          <select name="status">
            <option value="belum" ${pembayaran?.status !== "lunas" ? "selected" : ""}>Belum lunas</option>
            <option value="lunas" ${pembayaran?.status === "lunas" ? "selected" : ""}>Lunas</option>
          </select>
        </label>
        <label class="field"><span>Tanggal bayar</span>
          <input type="date" name="tanggal_bayar" value="${esc(pembayaran?.tanggal_bayar || "")}">
          <span class="field-hint">Kosongkan jika belum dibayar.</span>
        </label>
      </div>`,
    onSubmit: async (values) => {
      const payload = {
        ...values,
        penghuni_id: Number(values.penghuni_id),
        jumlah: Number(values.jumlah),
      };
      if (editing) await api(`/api/pembayaran/${pembayaran.id}`, { method: "PUT", body: payload });
      else await api("/api/pembayaran", { method: "POST", body: payload });
      toast(editing ? "Tagihan diperbarui." : "Tagihan ditambahkan.");
      await loadRoute();
    },
  });
}

function openRekapModal() {
  const bulan = state.dashboard?.bulan || new Date().toISOString().slice(0, 7);
  openModal({
    kicker: "REKAP OTOMATIS",
    title: "Buat tagihan bulanan",
    submitLabel: "Buat tagihan",
    body: `
      <label class="field"><span>Bulan tagihan</span>
        <input type="month" name="bulan" value="${esc(bulan)}" required>
      </label>
      <p class="modal-note">Backend mengambil semua penghuni <strong>aktif</strong>, menghitung tagihan dari harga kamar masing-masing, lalu menyimpannya sebagai data pembayaran. Tagihan yang sudah ada pada bulan tersebut dilewati.</p>`,
    onSubmit: async (values) => {
      const result = await api("/api/tagihan/rekap", { method: "POST", body: values });
      toast(result.dibuat ? `${result.dibuat} tagihan berhasil dibuat.` : "Semua tagihan bulan itu sudah ada.");
      await loadRoute();
    },
  });
}

function confirmAction({ title, message, confirmLabel = "Hapus", onConfirm }) {
  openModal({
    kicker: "KONFIRMASI",
    title,
    submitLabel: confirmLabel,
    danger: true,
    body: `<p class="modal-note danger">${message}</p>`,
    onSubmit: async () => {
      await onConfirm();
      await loadRoute();
    },
  });
}

/* ------------------------------ row actions ----------------------------- */
$("#viewRoot")?.addEventListener("click", async (event) => {
  const trigger = event.target.closest("[data-action]");
  if (!trigger) return;
  const id = Number(trigger.dataset.id);
  const action = trigger.dataset.action;

  try {
    if (action === "bayar") {
      await api(`/api/pembayaran/${id}/bayar`, { method: "POST" });
      toast("Tagihan ditandai lunas.");
      await loadRoute();
    }

    if (action === "edit-kamar") openKamarModal(kamarById(id));
    if (action === "edit-penghuni") openPenghuniModal(penghuniById(id));
    if (action === "edit-pembayaran") openPembayaranModal(state.pembayaran.find((b) => b.id === id));

    if (action === "checkout") {
      const p = penghuniById(id);
      confirmAction({
        title: `Check-out ${p.nama}?`,
        message: `Kamar ${kamarById(p.kamar_id)?.nomor || "—"} akan dikosongkan dan penghuni ditandai non-aktif. Riwayat pembayaran tetap disimpan.`,
        confirmLabel: "Check-out",
        onConfirm: async () => {
          await api(`/api/penghuni/${id}/checkout`, { method: "POST" });
          toast("Penghuni berhasil check-out.");
        },
      });
    }

    if (action === "hapus-kamar") {
      const k = kamarById(id);
      confirmAction({
        title: `Hapus kamar ${k.nomor}?`,
        message: "Kamar hanya bisa dihapus bila tidak ditempati penghuni aktif. Tindakan ini tidak dapat dibatalkan.",
        onConfirm: async () => {
          await api(`/api/kamar/${id}`, { method: "DELETE" });
          toast("Kamar dihapus.");
        },
      });
    }

    if (action === "hapus-penghuni") {
      const p = penghuniById(id);
      confirmAction({
        title: `Hapus data ${p.nama}?`,
        message: "Penghuni harus non-aktif. Seluruh riwayat pembayaran penghuni ini juga akan dihapus.",
        onConfirm: async () => {
          await api(`/api/penghuni/${id}`, { method: "DELETE" });
          toast("Penghuni dan riwayat pembayarannya dihapus.");
        },
      });
    }

    if (action === "hapus-pembayaran") {
      confirmAction({
        title: "Hapus tagihan ini?",
        message: "Tagihan akan dihapus permanen dari daftar pembayaran.",
        onConfirm: async () => {
          await api(`/api/pembayaran/${id}`, { method: "DELETE" });
          toast("Tagihan dihapus.");
        },
      });
    }
  } catch (error) {
    toast(error.message, "error");
  }
});

/* -------------------------------- toast --------------------------------- */
function toast(message, type = "success") {
  const stack = $("#toastStack");
  const el = document.createElement("div");
  el.className = `toast ${type === "error" ? "error" : ""}`;
  el.innerHTML = `${icon(type === "error" ? "alert" : "check")}<span>${esc(message)}</span>`;
  stack.append(el);
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transform = "translateY(6px)";
    el.style.transition = "opacity .2s, transform .2s";
    setTimeout(() => el.remove(), 220);
  }, 4200);
}

/* --------------------------------- boot --------------------------------- */
$("#sidebarRekap")?.addEventListener("click", openRekapModal);

(async function boot() {
  if (!state.token) {
    showAuth();
    return;
  }
  try {
    state.user = await api("/api/auth/me");
    showApp();
  } catch {
    clearSession();
    showAuth();
  }
})();
