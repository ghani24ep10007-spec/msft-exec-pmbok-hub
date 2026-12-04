function num(v) {
  if (v === null || v === undefined || v === "") return 0;
  const n = Number(String(v).replace(/[^0-9.,\-]/g, "").replace(",", "."));
  return isNaN(n) ? 0 : n;
}

module.exports = async (req, res) => {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "GET") {
    return res.status(200).json({ status: "success", service: "pmbok-evm-engine", formula: "CPI=EV/AC, SPI=EV/PV, EAC=BAC/CPI" });
  }

  try {
    let body = req.body;
    if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
    const raw = Array.isArray(body && body.items) ? body.items : [];
    if (!raw.length) return res.status(400).json({ status: "error", message: "Daftar paket kerja WBS kosong." });

    const items = raw.map((r, i) => {
      const id = String(r.WBS_ID || r.id || ("WBS-0" + (i + 1))).trim();
      const name = String(r.Paket_Kerja || r.name || "Paket Kerja").trim();
      const owner = String(r.Owner || r.owner || "Tim Proyek").trim();
      const bac = num(r.BAC_RpJt !== undefined ? r.BAC_RpJt : r.bac);
      const pv  = num(r.PV_RpJt !== undefined ? r.PV_RpJt : r.pv);
      const ev  = num(r.EV_RpJt !== undefined ? r.EV_RpJt : r.ev);
      const ac  = num(r.AC_RpJt !== undefined ? r.AC_RpJt : r.ac);

      const cv  = Number((ev - ac).toFixed(2));
      const sv  = Number((ev - pv).toFixed(2));
      const cpi = ac > 0 ? Number((ev / ac).toFixed(2)) : 1;
      const spi = pv > 0 ? Number((ev / pv).toFixed(2)) : 1;
      const eac = cpi > 0 ? Number((bac / cpi).toFixed(2)) : bac;
      const vac = Number((bac - eac).toFixed(2));

      let status = "ON TRACK";
      if (cpi < 1.0 && spi < 1.0) status = "KRITIS (OVER-BUDGET & TELAT)";
      else if (cpi < 1.0) status = "OVER-BUDGET (CPI < 1)";
      else if (spi < 1.0) status = "TERLAMBAT (SPI < 1)";
      else if (cpi >= 1.05 && spi >= 1.0) status = "EFISIEN";

      return { id, name, owner, bac, pv, ev, ac, cv, sv, cpi, spi, eac, vac, status };
    }).sort((a, b) => a.cpi - b.cpi);

    const totBac = Number(items.reduce((s, x) => s + x.bac, 0).toFixed(2));
    const totPv  = Number(items.reduce((s, x) => s + x.pv, 0).toFixed(2));
    const totEv  = Number(items.reduce((s, x) => s + x.ev, 0).toFixed(2));
    const totAc  = Number(items.reduce((s, x) => s + x.ac, 0).toFixed(2));
    const portCpi = totAc > 0 ? Number((totEv / totAc).toFixed(2)) : 1;
    const portSpi = totPv > 0 ? Number((totEv / totPv).toFixed(2)) : 1;
    const portEac = portCpi > 0 ? Number((totBac / portCpi).toFixed(2)) : totBac;
    const portVac = Number((totBac - portEac).toFixed(2));
    const alerts  = items.filter(x => x.cpi < 1.0 || x.spi < 1.0).length;

    return res.status(200).json({
      status: "success",
      calculated_at: new Date().toISOString(),
      portfolio: {
        bac_rpjt: totBac, pv_rpjt: totPv, ev_rpjt: totEv, ac_rpjt: totAc,
        cpi: portCpi, spi: portSpi, eac_rpjt: portEac, vac_rpjt: portVac,
        alerts_count: alerts
      },
      items
    });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
};