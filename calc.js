// Rumus sama persis dengan Excel (ASESMEN n, D n, NA). Dipakai browser & test node.
(function (root) {
  const isn = x => typeof x === "number" && isFinite(x);
  const avg = a => { a = a.filter(isn); return a.length ? a.reduce((p, c) => p + c, 0) / a.length : null; };
  const nafBlok = (fa, b) => avg([0, 1, 2, 3, 4].map(k => (fa || {})[b * 5 + k]));
  const naf = d => avg([0, 1, 2, 3, 4, 5].map(b => nafBlok(d.fa, b)));
  const naSumatif = d => avg(d.s || []);
  const nilaiRapor = d => avg([naf(d), naSumatif(d), d.sas]);
  const kategori = (v, kktp) => { for (const k of kktp) if (v >= k.min) return k.teks; return kktp[kktp.length - 1].teks; };
  // tps: {slot: teks}; hanya slot 0-19 (kolom D..W di sheet D n)
  function deskripsi(d, tps, kktp, sebut) {
    const ent = Object.entries(d.f || {}).filter(([s, v]) => isn(v) && tps[s]);
    if (!ent.length) return { maxV: null, minV: null, max: "-", min: "-", text: "-" };
    let mx = ent[0], mn = ent[0];
    for (const e of ent) { if (e[1] > mx[1]) mx = e; if (e[1] < mn[1]) mn = e; }
    const line = e => "Ananda " + sebut + " " + kategori(e[1], kktp) + " " + tps[e[0]];
    return { maxV: mx[1], minV: mn[1], max: line(mx), min: line(mn), text: line(mx) + "\n" + line(mn) };
  }
  const rank = (vals) => vals.map(v => isn(v) ? 1 + vals.filter(x => isn(x) && x > v).length : null);
  const api = { avg, nafBlok, naf, naSumatif, nilaiRapor, kategori, deskripsi, rank, isn };
  if (typeof module !== "undefined") module.exports = api; else root.Calc = api;
})(this);
