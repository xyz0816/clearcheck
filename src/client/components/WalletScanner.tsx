import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, ShieldAlert, Wallet } from "lucide-react";
import type { WalletScanReport } from "../../shared/types";
import { formatPrice, formatUsdCompact, shortAddr } from "../format";

interface WalletScannerProps {
  connectedWallet: string | null;
  onConnectWallet: () => void;
  onInspectToken: (address: string) => void;
}

const DEMO_WALLETS = [
  {
    label: "xStocks RWA wallet",
    address: "4gtnFprfzM2CRtRZeh8BuscNFTKvkvF4Cfzb1uneuAJs",
  },
  {
    label: "Stocks and stablecoins wallet",
    address: "E9LBy87u7jQ4nP2w9Q7Q2R3j5s8L1q9k2vW1pA8DA8E",
  },
];

export function WalletScanner({
  connectedWallet,
  onConnectWallet,
  onInspectToken,
}: WalletScannerProps) {
  const [address, setAddress] = useState(
    connectedWallet || "4gtnFprfzM2CRtRZeh8BuscNFTKvkvF4Cfzb1uneuAJs"
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<WalletScanReport | null>(null);

  const fetchBrowserSolanaHoldings = async (
    wallet: string
  ): Promise<{ solBalance: number; holdings: Array<{ mint: string; uiAmount: number }> } | null> => {
    const programs = [
      "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
      "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
    ];
    for (const rpc of [
      "https://api.mainnet.solana.com",
      "https://api.mainnet-beta.solana.com",
    ]) {
      try {
        const call = async (method: string, params: unknown[]) => {
          const r = await fetch(rpc, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
          });
          if (!r.ok) return null;
          const j = await r.json();
          return j.result ?? null;
        };
        const bal = await call("getBalance", [wallet]);
        const spl1 = await call("getTokenAccountsByOwner", [
          wallet,
          { programId: programs[0] },
          { encoding: "jsonParsed" },
        ]);
        const spl2 = await call("getTokenAccountsByOwner", [
          wallet,
          { programId: programs[1] },
          { encoding: "jsonParsed" },
        ]);
        if (!spl1 && !spl2) continue;

        const map = new Map<string, number>();
        for (const group of [spl1, spl2]) {
          for (const row of group?.value ?? []) {
            const info = row?.account?.data?.parsed?.info;
            const mint = info?.mint;
            const amt = Number(info?.tokenAmount?.uiAmount ?? 0);
            if (mint && amt > 0) map.set(mint, (map.get(mint) ?? 0) + amt);
          }
        }
        return {
          solBalance: Number(bal?.value ?? 0) / 1_000_000_000,
          holdings: Array.from(map.entries()).map(([mint, uiAmount]) => ({
            mint,
            uiAmount,
          })),
        };
      } catch {
        continue;
      }
    }
    return null;
  };

  const scanWallet = async (target: string) => {
    const clean = target.trim();
    if (!clean) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/wallet/${encodeURIComponent(clean)}`);
      const data: WalletScanReport & { error?: string } = await res.json();
      if (!res.ok) throw new Error(data.error || "Wallet scan failed");

      // If server-side public RPC was blocked by WAF, read SPL/Token-2022 directly from browser
      if (data.tokens.length === 0) {
        const direct = await fetchBrowserSolanaHoldings(clean);
        if (direct && direct.holdings.length > 0) {
          const classifyRes = await fetch("/api/wallet/classify", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              walletAddress: clean,
              solBalance: direct.solBalance || data.solBalance,
              holdings: direct.holdings,
            }),
          });
          if (classifyRes.ok) {
            setReport(await classifyRes.json());
            return;
          }
        }
      }
      setReport(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not scan wallet");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (connectedWallet) {
      setAddress(connectedWallet);
      scanWallet(connectedWallet);
    } else {
      scanWallet(address);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connectedWallet]);

  return (
    <section aria-label="Solana wallet airdrop safety scanner">
      <div className="intro-bar">
        <h1>Spot suspicious airdrops in any Solana wallet</h1>
        <p>
          Connect Phantom or paste a Solana address to separate verified liquid tokens from thin or unindexed spam airdrops.
        </p>
      </div>

      <div className="search-shell">
        <form
          className="search-form"
          onSubmit={(e) => {
            e.preventDefault();
            scanWallet(address);
          }}
        >
          <Wallet size={18} className="search-icon" />
          <input
            className="search-input mono"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Paste any Solana wallet address"
            aria-label="Solana wallet address"
          />
          <button type="submit" className="primary-btn" disabled={loading}>
            {loading ? <Loader2 size={15} className="spin" /> : null}
            Scan wallet
          </button>
        </form>
      </div>

      <div className="quick-strip">
        <span>Try a real wallet:</span>
        <button
          type="button"
          className="quick-link"
          onClick={() => {
            setAddress(DEMO_WALLETS[0].address);
            scanWallet(DEMO_WALLETS[0].address);
          }}
        >
          {DEMO_WALLETS[0].label}
        </button>
        {!connectedWallet && (
          <button type="button" className="quick-link" onClick={onConnectWallet}>
            Connect your Phantom wallet
          </button>
        )}
      </div>

      {error && <div className="notice-box">{error}</div>}

      {loading && (
        <div className="skeleton-sheet">
          <Loader2 size={18} className="spin" />
          Reading SPL and Token-2022 accounts from Solana mainnet and checking Coingecko liquidity...
        </div>
      )}

      {!loading && report && (
        <div className="sheet">
          <div className="wallet-summary-bar tabular">
            <div className="metric-cell">
              <div className="metric-label">Tracked liquid value</div>
              <div className="metric-value">
                {formatUsdCompact(report.totalTrackedValueUsd)}
              </div>
            </div>
            <div className="metric-cell">
              <div className="metric-label">Native SOL balance</div>
              <div className="metric-value">
                {report.solBalance.toFixed(3)} SOL
                {report.solValueUsd !== null
                  ? ` (${formatUsdCompact(report.solValueUsd)})`
                  : ""}
              </div>
            </div>
            <div className="metric-cell">
              <div className="metric-label">Verified liquid tokens</div>
              <div className="metric-value" style={{ color: "var(--safe-ink)" }}>
                {report.verifiedCount}
              </div>
            </div>
            <div className="metric-cell">
              <div className="metric-label">Suspicious / unpriced</div>
              <div
                className="metric-value"
                style={{
                  color:
                    report.spamRiskCount > 0 ? "var(--danger-ink)" : "var(--ink)",
                }}
              >
                {report.spamRiskCount}
              </div>
            </div>
          </div>

          <div className="pool-table-wrap" style={{ border: 0, borderRadius: 0 }}>
            <table className="pool-table">
              <thead>
                <tr>
                  <th>Token</th>
                  <th>Safety class</th>
                  <th className="num-col">Balance</th>
                  <th className="num-col">Est. value</th>
                  <th className="num-col">Pool liquidity</th>
                  <th>Guidance</th>
                </tr>
              </thead>
              <tbody>
                {report.tokens.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ color: "var(--muted)", padding: "1.5rem" }}>
                      No non-zero SPL or Token-2022 token balances found in {shortAddr(report.walletAddress)}.
                    </td>
                  </tr>
                ) : (
                  report.tokens.map((tok) => (
                    <tr
                      key={tok.address}
                      onClick={() => onInspectToken(tok.address)}
                    >
                      <td>
                        <div className="search-hit-left">
                          {tok.imageUrl ? (
                            <img
                              src={tok.imageUrl}
                              alt={tok.symbol}
                              className="token-avatar"
                            />
                          ) : (
                            <span className="token-avatar-fallback">
                              {tok.symbol.slice(0, 2).toUpperCase()}
                            </span>
                          )}
                          <div>
                            <strong>{tok.symbol}</strong>
                            <div style={{ color: "var(--muted)" }}>{tok.name}</div>
                          </div>
                        </div>
                      </td>
                      <td>
                        {tok.category === "verified" && (
                          <span className="status-cell is-pass">
                            <CheckCircle2 size={13} />
                            Liquid
                          </span>
                        )}
                        {tok.category === "caution" && (
                          <span className="status-cell is-warn">
                            <AlertTriangle size={13} />
                            Thin pool
                          </span>
                        )}
                        {tok.category === "spam_risk" && (
                          <span className="status-cell is-fail">
                            <ShieldAlert size={13} />
                            Spam risk
                          </span>
                        )}
                      </td>
                      <td className="num-col">
                        {tok.balance.toLocaleString("en-US", {
                          maximumFractionDigits: 4,
                        })}
                      </td>
                      <td className="num-col">
                        {tok.valueUsd !== null ? formatUsdCompact(tok.valueUsd) : "Unpriced"}
                      </td>
                      <td className="num-col">
                        {tok.liquidityUsd !== null
                          ? formatUsdCompact(tok.liquidityUsd)
                          : "None"}
                      </td>
                      <td style={{ color: "var(--muted)", maxWidth: "30ch" }}>
                        {tok.reason}
                        {tok.priceUsd !== null && (
                          <span style={{ display: "block", color: "var(--ink)", fontWeight: 500 }}>
                            Spot {formatPrice(tok.priceUsd)}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
