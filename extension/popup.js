const API = "https://clearcheck.jingqi-horror-site.workers.dev";
const out = document.getElementById("out");
const input = document.getElementById("mint");

async function runCheck(mint) {
  out.textContent = "Checking Solana mainnet & Coingecko API...";
  try {
    const res = await fetch(`${API}/api/check/${encodeURIComponent(mint.trim())}`);
    const d = await res.json();
    if (!res.ok) throw new Error(d.error || "Check failed");
    const liq = d.totalLiquidityUsd >= 1e6
      ? `$${(d.totalLiquidityUsd / 1e6).toFixed(2)}M`
      : `$${(d.totalLiquidityUsd / 1e3).toFixed(1)}K`;
    out.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:6px">
        <strong>${d.name} (${d.symbol})</strong>
        <span class="${d.verdict}">${d.score}/100</span>
      </div>
      <div class="${d.verdict}" style="margin-bottom:6px">${d.verdictTitle}</div>
      <div class="row"><span>Mint authority</span><strong>${d.mintAuthority.revoked ? "Revoked" : "Active"}</strong></div>
      <div class="row"><span>Freeze authority</span><strong>${d.freezeAuthority.revoked ? "Revoked" : "Active"}</strong></div>
      <div class="row"><span>Pool liquidity</span><strong>${liq}</strong></div>
      <div class="row"><span>Coingecko GT Score</span><strong>${d.gtScore ? Math.round(d.gtScore) + "/100" : "N/A"}</strong></div>
      <div style="margin-top:8px">
        <a href="${API}/?token=${encodeURIComponent(d.address)}" target="_blank">Open full safety sheet &amp; Jupiter quote ↗</a>
      </div>
    `;
  } catch (e) {
    out.textContent = e.message;
  }
}

document.getElementById("f").addEventListener("submit", (e) => {
  e.preventDefault();
  runCheck(input.value);
});

runCheck(input.value);
