const TARGETS = [
  { symbol: "MSFT",    stooq: "msft.us", name: "Microsoft Corporation",        scope: "Global", sector: "Cloud & AI",     highlight: true },
  { symbol: "NVDA",    stooq: "nvda.us", name: "NVIDIA Corporation",           scope: "Global", sector: "Semikonduktor",  highlight: false },
  { symbol: "AAPL",    stooq: "aapl.us", name: "Apple Inc.",                   scope: "Global", sector: "Teknologi",      highlight: false },
  { symbol: "BBCA.JK", stooq: "",        name: "PT Bank Central Asia Tbk",     scope: "IDX",    sector: "Perbankan",      highlight: false },
  { symbol: "BBRI.JK", stooq: "",        name: "PT Bank Rakyat Indonesia Tbk", scope: "IDX",    sector: "Perbankan",      highlight: false },
  { symbol: "TLKM.JK", stooq: "",        name: "PT Telkom Indonesia Tbk",      scope: "IDX",    sector: "Telekomunikasi", highlight: false },
  { symbol: "BMRI.JK", stooq: "",        name: "PT Bank Mandiri Tbk",          scope: "IDX",    sector: "Perbankan",      highlight: false },
  { symbol: "ASII.JK", stooq: "",        name: "PT Astra International Tbk",   scope: "IDX",    sector: "Otomotif & Ind", highlight: false }
];

async function fetchText(url, ms = 4200) {
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "Accept": "application/json,text/csv,*/*"
      },
      signal: ctrl.signal
    });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return await r.text();
  } finally { clearTimeout(id); }
}

async function getFx() {
  try {
    const d = JSON.parse(await fetchText("https://open.er-api.com/v6/latest/USD", 4200));
    const r = d.rates || {};
    return { updated_utc: d.time_last_update_utc, idrPerUsd: Number(r.IDR || 0), rates: r };
  } catch {
    return { updated_utc: null, idrPerUsd: 0, rates: {} };
  }
}

async function fetchYahoo(symbol) {
  const hosts = ["query1.finance.yahoo.com", "query2.finance.yahoo.com"];
  for (const h of hosts) {
    try {
      const txt = await fetchText("https://" + h + "/v8/finance/chart/" + encodeURIComponent(symbol) + "?interval=1d&range=5d", 3800);
      const d = JSON.parse(txt);
      const m = d && d.chart && d.chart.result && d.chart.result[0] && d.chart.result[0].meta;
      if (m && m.regularMarketPrice !== undefined && m.regularMarketPrice !== null) {
        const p = Number(m.regularMarketPrice);
        const prev = Number(m.chartPreviousClose || m.previousClose || p);
        const pct = prev > 0 ? ((p - prev) / prev) * 100 : 0;
        return {
          live: true,
          dataSource: "Yahoo Finance (" + h.split(".")[0] + ")",
          exchange: m.fullExchangeName || m.exchangeName || "-",
          currency: m.currency || (symbol.endsWith(".JK") ? "IDR" : "USD"),
          price: Number(p.toFixed(2)),
          changePct: Number(pct.toFixed(2)),
          volume: Number(m.regularMarketVolume || 0)
        };
      }
    } catch {}
  }
  return null;
}

async function fetchStooq(stooqSym) {
  if (!stooqSym) return null;
  try {
    const csv = await fetchText("https://stooq.com/q/l/?s=" + encodeURIComponent(stooqSym) + "&f=sd2t2ohlcv&h&e=csv", 3800);
    const lines = csv.trim().split(/\r?\n/);
    if (lines.length < 2) return null;
    const cols = lines[1].split(",");
    const open = Number(cols[3]);
    const close = Number(cols[6]);
    const vol = Number(cols[7] || 0);
    if (!close || isNaN(close)) return null;
    const pct = open > 0 ? ((close - open) / open) * 100 : 0;
    return {
      live: true,
      dataSource: "Stooq Open CSV Feed",
      exchange: "NASDAQ/NYSE",
      currency: "USD",
      price: Number(close.toFixed(2)),
      changePct: Number(pct.toFixed(2)),
      volume: isNaN(vol) ? 0 : vol
    };
  } catch { return null; }
}

module.exports = async (req, res) => {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "s-maxage=180, stale-while-revalidate=300");

  try {
    const [fx, settled] = await Promise.all([
      getFx(),
      Promise.all(TARGETS.map(async (t) => {
        let q = await fetchYahoo(t.symbol);
        if (!q && t.stooq) q = await fetchStooq(t.stooq);
        if (!q) {
          return Object.assign({}, t, {
            live: false, dataSource: "N/A (Upstream Dibatasi — Zero-Hallucination)",
            exchange: "-", currency: t.symbol.endsWith(".JK") ? "IDR" : "USD",
            price: null, priceIdr: null, changePct: null, volume: 0
          });
        }
        const priceIdr = q.currency === "IDR"
          ? Math.round(q.price)
          : (fx.idrPerUsd > 0 && q.currency === "USD" ? Math.round(q.price * fx.idrPerUsd) : null);
        return Object.assign({}, t, q, { priceIdr });
      }))
    ]);

    const spotlight = settled.find(x => x.symbol === "MSFT") || settled[0];
    const liveCount = settled.filter(x => x.live).length;

    return res.status(200).json({
      status: "success",
      relay: process.env.VERCEL_REGION || "VERCEL-EDGE",
      fetched_at: new Date().toISOString(),
      fx_idr_per_usd: fx.idrPerUsd || null,
      fx_updated_utc: fx.updated_utc,
      live_count: liveCount,
      total_count: settled.length,
      spotlight,
      companies: settled
    });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
};