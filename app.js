"use strict";
const DESIMAL_RAPOR = 0; // jumlah desimal nilai akhir di RAPOR
const sb = supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY);
const S = { profil: null, dasar: {}, sekolah: {}, kelasList: [], kelas: null, mapel: [], siswa: [], tp: {}, nilai: {}, view: { t: "" }, rapor: null };
const app = document.getElementById("app");
const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") e.className = v; else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const c of kids.flat()) e.append(c instanceof Node ? c : document.createTextNode(c ?? ""));
  return e;
};
const fmt = (v, d = 2) => v == null ? "-" : (Math.round(v * 10 ** d) / 10 ** d).toString().replace(".", ",");
// penuh = operator, atau wali kelas dari kelas yang sedang dibuka
const walas = () => S.profil && (S.profil.role === "admin" || (S.profil.role === "walas" && (S.profil.kelas_ids || []).includes(S.kelas)));
const mapelBoleh = () => walas() ? S.mapel : S.mapel.filter(m => (S.profil.mapel_ids || []).includes(m.id));
const nv = (sid, mid) => (S.nilai[sid + "_" + mid] ||= { f: {}, fa: {}, s: [], sas: null });

/* ---------- simpan ---------- */
const timers = {};
function status(t, err) { const e = document.getElementById("status"); if (e) { e.textContent = t; e.className = err ? "err" : ""; } }
function debounce(key, fn) { clearTimeout(timers[key]); status("Menyimpan…"); timers[key] = setTimeout(async () => { try { const { error } = await fn(); status(error ? "Gagal simpan: " + error.message : "Tersimpan ✓", !!error); } catch (err) { status("Gagal simpan: " + err.message, true); } }, 500); }
const saveNilai = (sid, mid) => debounce("n" + sid + "_" + mid, () => sb.from("nilai").upsert({ siswa_id: sid, mapel_id: mid, data: S.nilai[sid + "_" + mid] }));
const saveSiswa = s => debounce("s" + s.id, () => sb.from("siswa").upsert({ id: s.id, no: s.no, nis: s.nis, nisn: s.nisn, nama: s.nama, panggilan: s.panggilan, jk: s.jk, absen: s.absen, catatan: s.catatan }));

/* ---------- login & muat data ---------- */
function showLogin(msg) {
  const u = h("input", { placeholder: "Username", autocomplete: "username" }), p = h("input", { placeholder: "PIN", type: "password", autocomplete: "current-password" });
  const go = async () => {
    if (!u.value.trim() || !p.value) return showLogin("Username dan PIN wajib diisi.");
    try {
      const { error } = await sb.auth.signInWithPassword({ email: u.value.trim().toLowerCase() + "@rapor.local", password: p.value });
      if (error) { console.error("LOGIN ERROR:", error); showLogin("Login gagal: " + error.message); }
      else await start();
    } catch (err) {
      console.error("LOGIN SYSTEM ERROR:", err);
      showLogin("Kesalahan sistem: " + err.message);
    }
  };
  p.addEventListener("keydown", e => e.key === "Enter" && go());
  app.replaceChildren(h("div", { class: "login" }, h("h2", {}, "RAPOR ONLINE"), u, p, h("button", { onclick: go }, "Masuk"), h("div", { class: "err" }, msg || "")));
}
async function start() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return showLogin();
  const { data: pr } = await sb.from("profil").select("*").eq("user_id", session.user.id).maybeSingle();
  if (!pr) { await sb.auth.signOut(); return showLogin("Akun belum didaftarkan oleh wali kelas"); }
  S.profil = pr;
  const [a, k, m] = await Promise.all([sb.from("sekolah").select("data").eq("id", 1).single(), sb.from("kelas").select("*").order("id"), sb.from("mapel").select("id,kelas_id")]);
  if (a.error || k.error || m.error) return showLogin("Gagal memuat data: " + (a.error || k.error || m.error).message);
  S.dasar = a.data.data;
  const ada = new Set(m.data.map(x => x.kelas_id)); (pr.kelas_ids || []).forEach(x => ada.add(x));
  S.kelasList = pr.role === "admin" ? k.data : k.data.filter(x => ada.has(x.id));
  if (!S.kelasList.length) return showLogin("Akun ini belum punya kelas/mapel");
  let awal = S.kelasList.find(x => ada.has(x.id)) || S.kelasList[0], simpan = 0; try { simpan = +localStorage.getItem("kelas"); } catch (e) {}
  await bukaKelas(S.kelasList.some(x => x.id === simpan) ? simpan : awal.id);
}
async function bukaKelas(id) {
  status("Memuat kelas…"); S.kelas = id; S.rapor = null;
  const kr = S.kelasList.find(x => x.id === id);
  S.sekolah = Object.assign({}, S.dasar, { kelas: kr.nama, fase: kr.fase, walas: kr.walas, ktam_walas: kr.ktam_walas });
  const [m, s] = await Promise.all([sb.from("mapel").select("*").eq("kelas_id", id).order("id"), sb.from("siswa").select("*").eq("kelas_id", id).order("no")]);
  if (m.error || s.error) return showLogin("Gagal memuat data: " + (m.error || s.error).message);
  S.mapel = m.data; S.siswa = s.data; S.tp = {}; S.nilai = {};
  const ids = S.mapel.map(x => x.id);
  if (ids.length) {
    const [t, n] = await Promise.all([sb.from("tp").select("*").in("mapel_id", ids).order("slot"), sb.from("nilai").select("*").in("mapel_id", ids)]);
    if (t.error || n.error) return showLogin("Gagal memuat data: " + (t.error || n.error).message);
    t.data.forEach(r => (S.tp[r.mapel_id] ||= {})[r.slot] = { lm: r.lm, teks: r.teks });
    n.data.forEach(r => S.nilai[r.siswa_id + "_" + r.mapel_id] = Object.assign({ f: {}, fa: {}, s: [], sas: null }, r.data));
  }
  try { localStorage.setItem("kelas", id); } catch (e) {}
  S.view = { t: "dashboard" };
  render();
}

/* ---------- kerangka ---------- */
function render() {
  const same = v => v.t === S.view.t && v.id === S.view.id;
  const body = h("main", { class: "main" });
  const routes = [];
  routes.push({ label: "Home", icon: "⌂", view: { t: "dashboard" }, group: "MENU UTAMA" });
  if (walas()) routes.push({ label: "Data Siswa", icon: "▦", view: { t: "siswa" }, group: "DATA MASTER" });
  mapelBoleh().forEach(m => routes.push({ label: m.nama.trim(), icon: "▤", view: { t: "mapel", id: m.id, sub: S.view.t === "mapel" && S.view.id === m.id ? S.view.sub : "f" }, group: "INTRAKURIKULER" }));
  if (walas()) {
    routes.push({ label: "Rekap Nilai Akhir", icon: "▥", view: { t: "na" }, group: "PENILAIAN" });
    routes.push({ label: "Rapor Peserta Didik", icon: "▧", view: { t: "rapor" }, group: "PENILAIAN" });
  }
  const renderer = { dashboard: viewDashboard, siswa: viewSiswa, mapel: viewMapel, na: viewNA, rapor: viewRapor }[S.view.t];
  if (renderer) renderer(body);
  else viewDashboard(body);

  const navChildren = [];
  let lastGroup = "";
  routes.forEach(r => {
    if (r.group !== lastGroup) {
      navChildren.push(h("div", { class: "nav-group-label" }, r.group));
      lastGroup = r.group;
    }
    navChildren.push(h("button", {
      class: "nav-item" + (same(r.view) ? " active" : ""),
      onclick: () => { S.view = r.view; render(); }
    }, h("span", { class: "nav-icon", "aria-hidden": "true" }, r.icon), h("span", {}, r.label)));
  });

  const nav = h("aside", { class: "sheetbar" },
    h("div", { class: "nav-brand" },
      h("div", { class: "brand-mark" }, "M6"),
      h("div", {}, h("strong", {}, "Rapor Online"), h("small", {}, "SD Muhammadiyah 6"))
    ),
    ...navChildren,
    h("div", { class: "nav-footer" }, "Sistem Informasi Akademik")
  );

  const top = h("header", { class: "top" },
    h("div", { class: "top-school" }, S.sekolah.nama || "SD Muhammadiyah 6 Samarinda"),
    h("div", { class: "top-context" },
      h("span", { class: "context-label" }, "KELAS AKTIF"),
      h("select", { class: "kls", onchange: e => bukaKelas(+e.target.value) },
        S.kelasList.map(x => h("option", { value: x.id, selected: x.id === S.kelas }, "Kelas " + x.nama))
      ),
      h("span", { class: "semester-label" }, `Semester ${S.sekolah.semester || "-"} · ${S.sekolah.tahun || ""}`)
    ),
    h("span", { class: "top-spacer" }),
    h("span", { id: "status", class: "save-status" }, "Siap"),
    h("div", { class: "user-chip" }, h("span", { class: "user-avatar" }, (S.profil.nama || "U").trim().charAt(0).toUpperCase()), h("span", {}, S.profil.nama || "Pengguna")),
    h("button", { class: "logout-btn", onclick: async () => { await sb.auth.signOut(); location.reload(); } }, "Keluar")
  );
  app.replaceChildren(top, h("div", { class: "workspace" }, nav, body));
}

function viewDashboard(root) {
  const siswaCount = S.siswa.length;
  const accessibleMapel = mapelBoleh();
  const mapelCount = accessibleMapel.length;
  const totalEntries = S.siswa.reduce((sum, s) => sum + accessibleMapel.reduce((n, m) => {
    const d = nv(s.id, m.id);
    return n + Object.values(d.f || {}).filter(Calc.isn).length + Object.values(d.fa || {}).filter(Calc.isn).length + (d.s || []).filter(Calc.isn).length + (Calc.isn(d.sas) ? 1 : 0);
  }, 0), 0);
  const allPossible = S.siswa.length * accessibleMapel.reduce((n, m) => n + Object.keys(S.tp[m.id] || {}).length * 2 + 1, 0);
  const percent = allPossible ? Math.min(100, Math.round(totalEntries / allPossible * 100)) : 0;
  const openView = view => { S.view = view; render(); };
  const cards = [];
  if (walas()) cards.push({ title: "Data Peserta Didik", desc: "Kelola identitas, panggilan, kehadiran, dan catatan wali kelas.", icon: "▦", tag: "DATA MASTER", view: { t: "siswa" } });
  if (accessibleMapel.length) cards.push({ title: "Input Penilaian", desc: "Isi nilai formatif, asesmen sumatif, dan pantau capaian TP.", icon: "✎", tag: "PENILAIAN", view: { t: "mapel", id: accessibleMapel[0].id, sub: "f" } });
  if (walas()) {
    cards.push({ title: "Rekap Nilai Akhir", desc: "Tinjau nilai akhir setiap mata pelajaran dan peringkat kelas.", icon: "▤", tag: "REKAPITULASI", view: { t: "na" } });
    cards.push({ title: "Rapor Peserta Didik", desc: "Periksa hasil belajar dan siapkan rapor untuk dicetak.", icon: "▧", tag: "DOKUMEN", view: { t: "rapor" } });
  }
  root.append(
    h("section", { class: "home-hero" },
      h("div", { class: "home-hero-copy" },
        h("div", { class: "home-kicker" }, "SISTEM INFORMASI AKADEMIK · SD MUTIF 6"),
        h("h1", {}, "Selamat datang, ", S.profil.nama || "Bapak/Ibu Guru", "!"),
        h("p", {}, "Semua kebutuhan pengelolaan rapor dalam satu tempat. Pilih pekerjaan yang ingin dilanjutkan hari ini."),
        h("div", { class: "home-meta" },
          h("span", {}, "◷  Semester ", S.sekolah.semester || "-"),
          h("span", {}, "▣  Tahun Pelajaran ", S.sekolah.tahun || "-")
        )
      ),
      h("div", { class: "home-hero-mark" }, h("span", {}, "M6"), h("small", {}, "RAPOR ONLINE"))
    ),
    h("section", { class: "home-stats" },
      h("article", { class: "home-stat" }, h("span", { class: "home-stat-icon" }, "♧"), h("div", {}, h("small", {}, "Peserta Didik"), h("strong", {}, siswaCount), h("em", {}, "Kelas aktif"))),
      h("article", { class: "home-stat" }, h("span", { class: "home-stat-icon gold" }, "▤"), h("div", {}, h("small", {}, "Mata Pelajaran"), h("strong", {}, mapelCount), h("em", {}, "Sesuai hak akses"))),
      h("article", { class: "home-stat" }, h("span", { class: "home-stat-icon blue" }, "✓"), h("div", {}, h("small", {}, "Entri Penilaian"), h("strong", {}, totalEntries), h("em", {}, "Data nilai tersimpan")))
    ),
    h("section", { class: "home-section" },
      h("div", { class: "home-section-head" }, h("div", {}, h("div", { class: "home-eyebrow" }, "MULAI DARI SINI"), h("h2", {}, "Menu pekerjaan"), h("p", {}, "Pilih salah satu menu untuk membuka lembar kerja."))),
      h("div", { class: "home-menu-grid" }, cards.map(c => h("button", { class: "home-menu-card", onclick: () => openView(c.view) },
        h("span", { class: "home-menu-tag" }, c.tag),
        h("span", { class: "home-menu-icon" }, c.icon),
        h("strong", {}, c.title),
        h("span", { class: "home-menu-desc" }, c.desc),
        h("span", { class: "home-menu-link" }, "Buka menu  →")
      )))
    ),
    h("section", { class: "home-lower-grid" },
      h("article", { class: "home-progress-card" },
        h("div", { class: "home-section-head compact" }, h("div", {}, h("div", { class: "home-eyebrow" }, "PEMANTAUAN"), h("h2", {}, "Aktivitas penilaian"))),
        h("div", { class: "home-progress-row" }, h("span", {}, "Jumlah entri yang sudah diisi"), h("strong", {}, totalEntries.toLocaleString("id-ID"))),
        h("div", { class: "home-progress-track" }, h("span", { style: `width:${percent}%` })),
        h("div", { class: "home-progress-foot" }, h("span", {}, "Progres indikatif berdasarkan entri nilai"), h("strong", {}, percent + "%"))
      ),
      h("article", { class: "home-help-card" },
        h("span", { class: "home-help-icon" }, "i"),
        h("div", {}, h("strong", {}, "Perubahan tersimpan otomatis"), h("p", {}, "Nilai dan perubahan data dikirim ke database. Perhatikan status penyimpanan di bagian atas sebelum menutup halaman."))
      )
    )
  );
}
// Enter = pindah ke baris bawah (seperti Excel)
function enterNav(tbl) {
  tbl.addEventListener("keydown", e => {
    if (e.key !== "Enter" || e.target.tagName !== "INPUT") return;
    const td = e.target.closest("td"), tr = td.parentElement, idx = [...tr.children].indexOf(td);
    const nxt = tr.nextElementSibling?.children[idx]?.querySelector("input:not(:disabled)");
    e.target.dispatchEvent(new Event("change")); if (nxt) { nxt.focus(); nxt.select(); }
  });
}
function numInput(val, onSet, off) {
  const i = h("input", { class: "c", inputmode: "decimal", value: val ?? "" }); if (off) i.disabled = true;
  i.addEventListener("change", () => {
    const t = i.value.trim().replace(",", "."); let n = t === "" || t === "-" ? null : parseFloat(t);
    if (n != null) n = isFinite(n) ? Math.min(100, Math.max(0, n)) : null;
    i.value = n ?? ""; onSet(n);
  });
  return i;
}

/* ---------- DATA SISWA (wali kelas) ---------- */
function viewSiswa(root) {
  const cols = [["nis", "NIS", s => s.nis, (s, v) => s.nis = v], ["nisn", "NISN", s => s.nisn, (s, v) => s.nisn = v], ["jk", "L/P", s => s.jk, (s, v) => s.jk = v], ["panggilan", "PANGGILAN (untuk deskripsi)", s => s.panggilan, (s, v) => s.panggilan = v],
    ["S", "S", s => s.absen?.s, (s, v) => (s.absen ||= {}).s = v], ["I", "I", s => s.absen?.i, (s, v) => (s.absen ||= {}).i = v], ["A", "A", s => s.absen?.a, (s, v) => (s.absen ||= {}).a = v], ["cat", "CATATAN WALI KELAS", s => s.catatan, (s, v) => s.catatan = v]];
  const tb = h("table", { class: "g" }, h("tr", {}, h("th", {}, "NO"), h("th", { class: "n" }, "NAMA PESERTA DIDIK"), cols.map(c => h("th", {}, c[1]))),
    S.siswa.map(s => h("tr", {}, h("td", {}, s.no), h("td", { class: "n" }, h("input", { class: "t", value: s.nama, onchange: e => { s.nama = e.target.value; saveSiswa(s); } })),
      cols.map(([k, , get, set]) => h("td", {}, h("input", { class: "t", style: k === "cat" ? "min-width:420px" : k.length === 1 ? "min-width:40px;width:40px" : "", value: get(s) ?? "", onchange: e => { set(s, e.target.value); saveSiswa(s); } }))))));
  enterNav(tb);
  root.append(h("h2", {}, "DATA SISWA"), h("div", { class: "wrap" }, tb));
}

/* ---------- Mapel: Formatif (sheet D) & Asesmen ---------- */
function viewMapel(root) {
  const m = S.mapel.find(x => x.id === S.view.id); if (!m) return root.append("Tidak ada mapel untuk akun ini.");
  const tps = S.tp[m.id] || {}, sub = S.view.sub || "f";
  root.append(h("h2", {}, m.nama), h("div", { class: "sub" },
    h("button", { class: sub === "f" ? "on" : "", onclick: () => { S.view.sub = "f"; render(); } }, "Formatif (Deskripsi Rapor)"),
    h("button", { class: sub === "a" ? "on" : "", onclick: () => { S.view.sub = "a"; render(); } }, "Asesmen (Nilai Rapor)")));
  const byLM = {}; Object.entries(tps).forEach(([s, t]) => (byLM[t.lm] ||= []).push([+s, t.teks]));
  root.append(h("details", {}, h("summary", {}, "Daftar Tujuan Pembelajaran"), h("ul", {}, Object.entries(byLM).map(([lm, l]) => h("li", {}, h("b", {}, lm + ": "), l.map(([s, t]) => `TP${s + 1} ${t}`).join(" · "))))));
  sub === "f" ? gridFormatif(root, m, tps) : gridAsesmen(root, m, tps);
}
function gridFormatif(root, m, tps) {
  const slots = Object.keys(tps).map(Number).filter(s => s < 20).sort((a, b) => a - b), kktp = S.sekolah.kktp || [];
  const tpt = {}; slots.forEach(s => tpt[s] = tps[s].teks);
  const rows = S.siswa.map(s => {
    const d = nv(s.id, m.id), mx = h("td", { class: "hs" }), mn = h("td", { class: "hs" }), dm = h("td", { class: "d" }), dn = h("td", { class: "d" });
    const calc = () => { const r = Calc.deskripsi(d, tpt, kktp, s.panggilan || s.nama); mx.textContent = fmt(r.maxV, 1); mn.textContent = fmt(r.minV, 1); dm.textContent = r.max; dn.textContent = r.min; };
    calc();
    return h("tr", {}, h("td", {}, s.no), h("td", { class: "n" }, s.nama),
      slots.map(sl => h("td", {}, numInput(d.f[sl], v => { v == null ? delete d.f[sl] : d.f[sl] = v; calc(); saveNilai(s.id, m.id); }))), mx, mn, dm, dn);
  });
  const tb = h("table", { class: "g" }, h("tr", {}, h("th", {}, "NO"), h("th", { class: "n" }, "NAMA SISWA"), slots.map(s => h("th", { title: tps[s].teks }, "TP " + (s + 1))), h("th", {}, "MAX"), h("th", {}, "MIN"), h("th", {}, "DESKRIPSI (TP tertinggi)"), h("th", {}, "DESKRIPSI (TP terendah)")), rows);
  enterNav(tb); root.append(h("div", { class: "wrap" }, tb));
}
function gridAsesmen(root, m, tps) {
  const blok = [0, 1, 2, 3, 4, 5].map(b => [0, 1, 2, 3, 4].map(k => b * 5 + k).filter(s => tps[s])).map((l, b) => ({ b, l })).filter(x => x.l.length);
  const labels = (m.labels || []); const sumCols = [0, 1, 2, 3, 4, 5, 6].filter(i => labels[i] || S.siswa.some(s => nv(s.id, m.id).s[i] != null));
  const head1 = h("tr", {}, h("th", { rowspan: 2 }, "NO"), h("th", { class: "n", rowspan: 2 }, "NAMA"),
    blok.map(x => h("th", { colspan: x.l.length + 1 }, tps[x.l[0]].lm || "Lingkup Materi " + (x.b + 1))),
    h("th", { colspan: sumCols.length }, "SUMATIF"), h("th", { rowspan: 2 }, "NA SUMATIF"), h("th", { rowspan: 2 }, "SAS"), h("th", { rowspan: 2 }, "NILAI RAPOR"));
  const head2 = h("tr", {}, blok.map(x => [x.l.map(s => h("th", { title: tps[s].teks }, "TP " + (s + 1))), h("th", {}, "NAF")]), sumCols.map(i => h("th", { title: labels[i] || "" }, (labels[i] || "Sumatif " + (i + 1)).slice(0, 22))));
  const rows = S.siswa.map(s => {
    const d = nv(s.id, m.id), nafC = blok.map(() => h("td", { class: "h" })), nas = h("td", { class: "h" }), nr = h("td", { class: "hs" });
    const calc = () => { blok.forEach((x, i) => nafC[i].textContent = fmt(Calc.nafBlok(d.fa, x.b))); nas.textContent = fmt(Calc.naSumatif(d)); nr.textContent = fmt(Calc.nilaiRapor(d), 3); };
    calc(); const chg = () => { calc(); saveNilai(s.id, m.id); };
    return h("tr", {}, h("td", {}, s.no), h("td", { class: "n" }, s.nama),
      blok.map((x, i) => [x.l.map(sl => h("td", {}, numInput(d.fa[sl], v => { v == null ? delete d.fa[sl] : d.fa[sl] = v; chg(); }))), nafC[i]]),
      sumCols.map(i => h("td", {}, numInput(d.s[i], v => { d.s[i] = v; chg(); }))), nas,
      h("td", {}, numInput(d.sas, v => { d.sas = v; chg(); })), nr);
  });
  const tb = h("table", { class: "g" }, head1, head2, rows); enterNav(tb); root.append(h("div", { class: "wrap" }, tb));
}

/* ---------- NA (wali kelas) ---------- */
function rekapNA() {
  const jml = S.siswa.map(s => S.mapel.reduce((t, m) => t + (Calc.nilaiRapor(nv(s.id, m.id)) ?? 0), 0));
  return { jml, rank: Calc.rank(jml) };
}
function viewNA(root) {
  const { jml, rank } = rekapNA();
  const tb = h("table", { class: "g" }, h("tr", {}, h("th", {}, "NO"), h("th", { class: "n" }, "NAMA"), S.mapel.map(m => h("th", {}, m.nama.trim())), h("th", {}, "JUMLAH"), h("th", {}, "RANKING")),
    S.siswa.map((s, i) => h("tr", {}, h("td", {}, s.no), h("td", { class: "n" }, s.nama), S.mapel.map(m => h("td", { class: "h" }, fmt(Calc.nilaiRapor(nv(s.id, m.id))))), h("td", { class: "hs" }, fmt(jml[i])), h("td", { class: "hs" }, rank[i]))));
  const unduh = () => {
    const aoa = [["NO", "NAMA", ...S.mapel.map(m => m.nama.trim()), "JUMLAH", "RANKING"], ...S.siswa.map((s, i) => [s.no, s.nama, ...S.mapel.map(m => Calc.nilaiRapor(nv(s.id, m.id))), jml[i], rank[i]])];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), "NA"); XLSX.writeFile(wb, "NA_Kelas_" + (S.sekolah.kelas || "").split(" ")[0] + ".xlsx");
  };
  root.append(h("h2", {}, "NILAI AKHIR ASESMEN SUMATIF"), h("div", { class: "bar" }, h("button", { onclick: unduh }, "⬇ Unduh Excel")), h("div", { class: "wrap" }, tb));
}

/* ---------- RAPOR (wali kelas) ---------- */
function viewRapor(root) {
  S.rapor ||= S.siswa[0]?.id; const s = S.siswa.find(x => x.id === S.rapor), k = S.sekolah;
  const sel = h("select", { onchange: e => { S.rapor = +e.target.value; render(); } }, S.siswa.map(x => h("option", { value: x.id, selected: x.id === S.rapor }, x.no + ". " + x.nama)));
  root.append(h("div", { class: "bar" }, sel, h("button", { onclick: () => window.print() }, "🖨 Cetak / Simpan PDF")));
  if (!s) return;
  const row = (a, b) => h("tr", {}, h("td", {}, a), h("td", {}, ": " + b));
  const nil = S.mapel.map((m, i) => {
    const d = nv(s.id, m.id), tpt = {}; Object.entries(S.tp[m.id] || {}).forEach(([sl, t]) => +sl < 20 && (tpt[sl] = t.teks));
    const ds = Calc.deskripsi(d, tpt, k.kktp || [], s.panggilan || s.nama);
    return h("tr", {}, h("td", { class: "tgh" }, i + 1), h("td", {}, m.nama.trim()), h("td", { class: "tgh" }, fmt(Calc.nilaiRapor(d), DESIMAL_RAPOR)), h("td", { style: "white-space:pre-line" }, ds.text));
  });
  const a = s.absen || {};
  root.append(h("div", { class: "rapor" },
    h("h3", {}, "LAPORAN HASIL BELAJAR (RAPOR)"),
    h("table", { class: "idn" }, h("tr", {}, h("td", {}, h("table", {}, row("Nama Peserta Didik", s.nama), row("NIS/NISN", s.nis + " / " + s.nisn), row("Sekolah", k.nama), row("Alamat", k.alamat))),
      h("td", {}, h("table", {}, row("Kelas", k.kelas), row("Fase", k.fase), row("Semester", k.semester), row("Tahun Pelajaran", k.tahun))))),
    h("table", { class: "nil", style: "margin-top:8px" }, h("tr", {}, h("th", { style: "width:30px" }, "No"), h("th", { style: "width:130px" }, "Muatan Pelajaran"), h("th", { style: "width:60px" }, "Nilai Akhir"), h("th", {}, "Capaian Kompetensi")), nil),
    h("p", {}, h("b", {}, "Ketidakhadiran")), h("div", {}, `Sakit: ${a.s || "-"} hari   Izin: ${a.i || "-"} hari   Tanpa Keterangan: ${a.a || "-"} hari`),
    h("p", {}, h("b", {}, "Catatan Wali Kelas")), h("div", { style: "border:1px solid #000;padding:6px;min-height:50px" }, s.catatan || ""),
    h("div", { class: "ttd" }, h("div", {}, h("br"), "Orang Tua,", h("div", { class: "sp" }), "……………………………"), h("div", {}, k.tempat_tgl || "", h("br"), "Wali Kelas " + (k.kelas || ""), h("div", { class: "sp" }), h("b", {}, k.walas || ""), h("br"), "KTAM. " + (k.ktam_walas || ""))),
    h("div", { style: "text-align:center;margin-top:10px" }, "Mengetahui,", h("br"), "Kepala Sekolah", h("div", { class: "sp" }), h("b", {}, k.kepsek || ""), h("br"), "KTAM. " + (k.ktam_kepsek || ""))));
}
start();
