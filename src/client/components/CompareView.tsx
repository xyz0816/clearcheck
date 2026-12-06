import { useEffect, useState } from "react";
import { ArrowRight, Loader2 } from "lucide-react";
import type { TokenSafetyReport } from "../../shared/types";
import { formatAgeHours, formatPrice, formatUsdCompact } from "../format";

interface CompareViewProps {
  initialLeft: string;
  initialRight: string;
  onInspectToken: (address: string) => void;
}

const COMPARE_PAIRS = [
  {
    label: "JUP vs BONK",
    left: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    right: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
  },
  {
    label: "NVDAx vs TSLAx (Tokenized stocks)",
    left: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
    right: "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB",
  },
  {
    label: "USDC vs JUP",
    left: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    right: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
  },
];

export function CompareView({
  initialLeft,
  initialRight,
  onInspectToken,
}: CompareViewProps) {
  const [leftAddr, setLeftAddr] = useState(initialLeft);
  const [rightAddr, setRightAddr] = useState(initialRight);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    left: TokenSafetyReport;
    right: TokenSafetyReport;
  } | null>(null);

  const runCompare = async (a: string, b: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/compare?a=${encodeURIComponent(a.trim())}&b=${encodeURIComponent(b.trim())}`
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Compare failed");
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not compare tokens");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLeftAddr(initialLeft);
    setRightAddr(initialRight);
    runCompare(initialLeft, initialRight);
  }, [initialLeft, initialRight]);

  const renderColumn = (report: TokenSafetyReport) => (
    <div className="compare-col">
      <div
        className={`verdict-band is-${report.verdict}`}
        style={{ gridTemplateColumns: "1fr auto", padding: "1.25rem 1.4rem" }}
      >
        <div>
          <div className="verdict-identity" style={{ marginBottom: "0.2rem" }}>
            {report.imageUrl ? (
              <img src={report.imageUrl} alt={report.symbol} className="token-avatar" />
            ) : (
              <span className="token-avatar-fallback">
                {report.symbol.slice(0, 2).toUpperCase()}
              </span>
            )}
            <h2 className="verdict-token-title" style={{ fontSize: "1.2rem" }}>
              {report.name} ({report.symbol})
            </h2>
          </div>
          <p className={`verdict-title-line is-${report.verdict}`}>
            {report.verdictTitle}
          </p>
        </div>
        <div className="tabular" style={{ textAlign: "right" }}>
          <div style={{ fontSize: "1.5rem", fontWeight: 800 }}>
            {report.score}
            <span style={{ fontSize: "var(--text-sm)", color: "var(--muted)", fontWeight: 500 }}>
              /100
            </span>
          </div>
          <div style={{ fontSize: "var(--text-sm)", color: "var(--muted)" }}>
            {formatPrice(report.priceUsd)}
          </div>
        </div>
      </div>

      <div style={{ padding: "1.1rem 1.4rem" }} className="tabular">
        <div className="check-row" style={{ gridTemplateColumns: "1fr auto", paddingTop: 0 }}>
          <span style={{ color: "var(--muted)", fontSize: "var(--text-sm)" }}>Pool liquidity</span>
          <strong>{formatUsdCompact(report.totalLiquidityUsd)}</strong>
        </div>
        <div className="check-row" style={{ gridTemplateColumns: "1fr auto" }}>
          <span style={{ color: "var(--muted)", fontSize: "var(--text-sm)" }}>24h volume</span>
          <strong>{formatUsdCompact(report.volume24hUsd)}</strong>
        </div>
        <div className="check-row" style={{ gridTemplateColumns: "1fr auto" }}>
          <span style={{ color: "var(--muted)", fontSize: "var(--text-sm)" }}>Pool age</span>
          <strong>
            {report.topPool ? formatAgeHours(report.topPool.ageHours) : "Unknown"}
          </strong>
        </div>
        <div className="check-row" style={{ gridTemplateColumns: "1fr auto" }}>
          <span style={{ color: "var(--muted)", fontSize: "var(--text-sm)" }}>Mint authority</span>
          <strong>
            {report.mintAuthority.revoked === true
              ? "Revoked"
              : report.mintAuthority.revoked === false
                ? report.isTokenizedStock
                  ? "Regulated issuer"
                  : "Active risk"
                : "Unknown"}
          </strong>
        </div>
        <div className="check-row" style={{ gridTemplateColumns: "1fr auto" }}>
          <span style={{ color: "var(--muted)", fontSize: "var(--text-sm)" }}>Freeze authority</span>
          <strong>
            {report.freezeAuthority.revoked === true
              ? "Revoked"
              : report.freezeAuthority.revoked === false
                ? report.isTokenizedStock
                  ? "Regulated issuer"
                  : "Active risk"
                : "Unknown"}
          </strong>
        </div>
        <div className="check-row" style={{ gridTemplateColumns: "1fr auto" }}>
          <span style={{ color: "var(--muted)", fontSize: "var(--text-sm)" }}>Top 10 holders</span>
          <strong>
            {report.holders.top10 !== null ? `${report.holders.top10.toFixed(1)}%` : "N/A"}
          </strong>
        </div>
        <div className="check-row" style={{ gridTemplateColumns: "1fr auto" }}>
          <span style={{ color: "var(--muted)", fontSize: "var(--text-sm)" }}>Recent buy share</span>
          <strong>
            {report.orderFlow ? `${report.orderFlow.buyRatioPct.toFixed(0)}% buy` : "N/A"}
          </strong>
        </div>
        <div className="check-row" style={{ gridTemplateColumns: "1fr auto" }}>
          <span style={{ color: "var(--muted)", fontSize: "var(--text-sm)" }}>Coingecko GT Score</span>
          <strong>{report.gtScore !== null ? `${Math.round(report.gtScore)} / 100` : "Unscored"}</strong>
        </div>

        <div style={{ marginTop: "1rem" }}>
          <button
            type="button"
            className="secondary-btn"
            onClick={() => onInspectToken(report.address)}
          >
            Open full safety sheet <ArrowRight size={14} />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <section aria-label="Side-by-side token comparison">
      <div className="intro-bar">
        <h1>Compare two Solana tokens side by side</h1>
        <p>
          Paste any two Solana mint addresses to compare liquidity depth, on-chain authorities, holder spread, and recent order flow.
        </p>
      </div>

      <form
        className="compare-controls"
        onSubmit={(e) => {
          e.preventDefault();
          runCompare(leftAddr, rightAddr);
        }}
      >
        <input
          className="compare-input mono"
          value={leftAddr}
          onChange={(e) => setLeftAddr(e.target.value)}
          placeholder="First Solana mint address"
          aria-label="First Solana mint address"
        />
        <input
          className="compare-input mono"
          value={rightAddr}
          onChange={(e) => setRightAddr(e.target.value)}
          placeholder="Second Solana mint address"
          aria-label="Second Solana mint address"
        />
        <button type="submit" className="primary-btn" disabled={loading}>
          {loading ? <Loader2 size={15} className="spin" /> : null}
          Compare
        </button>
      </form>

      <div className="quick-strip">
        <span>Quick pairs:</span>
        {COMPARE_PAIRS.map((pair) => (
          <button
            key={pair.label}
            type="button"
            className="quick-link"
            onClick={() => {
              setLeftAddr(pair.left);
              setRightAddr(pair.right);
              runCompare(pair.left, pair.right);
            }}
          >
            {pair.label}
          </button>
        ))}
      </div>

      {error && <div className="notice-box">{error}</div>}

      {loading && (
        <div className="skeleton-sheet">
          <Loader2 size={18} className="spin" />
          Running live Solana RPC and Coingecko checks on both tokens...
        </div>
      )}

      {!loading && result && (
        <div className="compare-grid">
          {renderColumn(result.left)}
          {renderColumn(result.right)}
        </div>
      )}
    </section>
  );
}
