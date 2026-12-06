import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  HelpCircle,
  Link2,
  Loader2,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import type {
  CheckStatus,
  JupiterQuoteCheck,
  TokenSafetyReport,
} from "../../shared/types";
import {
  formatAgeHours,
  formatPct,
  formatPrice,
  formatUsdCompact,
  shortAddr,
} from "../format";
import { PriceChart } from "./PriceChart";

interface SafetySheetProps {
  report: TokenSafetyReport;
  onCompareWith?: (address: string) => void;
}

function statusMeta(status: CheckStatus) {
  switch (status) {
    case "pass":
      return { text: "Pass", cls: "is-pass", Icon: CheckCircle2 };
    case "warn":
      return { text: "Caution", cls: "is-warn", Icon: AlertTriangle };
    case "fail":
      return { text: "Risk", cls: "is-fail", Icon: XCircle };
    default:
      return { text: "Unknown", cls: "is-unknown", Icon: HelpCircle };
  }
}

export function SafetySheet({ report, onCompareWith }: SafetySheetProps) {
  const [tradeUsd, setTradeUsd] = useState<string>("250");
  const [quote, setQuote] = useState<JupiterQuoteCheck | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [copiedBlink, setCopiedBlink] = useState(false);
  const [showBlinkJson, setShowBlinkJson] = useState(false);

  useEffect(() => {
    const amt = Number(tradeUsd);
    if (!Number.isFinite(amt) || amt < 1) {
      setQuote(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setQuoteLoading(true);
      setQuoteError(null);
      try {
        const params = new URLSearchParams({
          outputMint: report.address,
          amountUsd: String(amt),
          decimals: String(report.decimals),
        });
        if (report.priceUsd !== null) {
          params.set("cgPriceUsd", String(report.priceUsd));
        }
        const res = await fetch(`/api/quote?${params.toString()}`);
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok) {
          setQuote(null);
          setQuoteError(data.error || "No live Jupiter route");
        } else {
          setQuote(data);
        }
      } catch {
        if (!cancelled) setQuoteError("Quote check unavailable");
      } finally {
        if (!cancelled) setQuoteLoading(false);
      }
    }, 320);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [report.address, report.decimals, report.priceUsd, tradeUsd]);

  const radius = 31;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - report.score / 100);
  const ringColor =
    report.verdict === "safe"
      ? "#0E6B47"
      : report.verdict === "caution"
        ? "#925305"
        : "#B42318";

  const amountNum = Number(tradeUsd) || 0;
  const estTokens =
    report.priceUsd && report.priceUsd > 0 ? amountNum / report.priceUsd : null;
  const poolSharePct =
    report.totalLiquidityUsd > 0 ? (amountNum / report.totalLiquidityUsd) * 100 : null;

  const sizeGuidance =
    poolSharePct === null
      ? "No liquidity pool reserve available for slippage estimate."
      : poolSharePct < 0.25
        ? "Minimal pool impact. This order size should clear smoothly on standard DEX routes."
        : poolSharePct < 1.5
          ? "Noticeable pool share. Watch your slippage setting and verify the quoted output before confirming."
          : "Order is large relative to pool depth. Expect steep price impact or split into smaller swaps.";

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const actionApiUrl = `${origin}/api/actions/check/${report.address}`;
  const dialBlinkUrl = `https://dial.to/?action=${encodeURIComponent(`solana-action:${actionApiUrl}`)}`;

  const copyText = async (text: string, setter: (v: boolean) => void) => {
    try {
      await navigator.clipboard.writeText(text);
      setter(true);
      setTimeout(() => setter(false), 1800);
    } catch {
      // Clipboard blocked in non-HTTPS contexts
    }
  };

  return (
    <article className="sheet" aria-label={`Safety sheet for ${report.symbol}`}>
      {/* Verdict Header */}
      <div className={`verdict-band is-${report.verdict}`}>
        <div className="score-gauge" aria-label={`ClearCheck score ${report.score} out of 100`}>
          <svg width="74" height="74" viewBox="0 0 74 74">
            <circle
              cx="37"
              cy="37"
              r={radius}
              fill="none"
              stroke="rgba(17, 22, 19, 0.1)"
              strokeWidth="6"
            />
            <circle
              cx="37"
              cy="37"
              r={radius}
              fill="none"
              stroke={ringColor}
              strokeWidth="6"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              transform="rotate(-90 37 37)"
            />
          </svg>
          <div className="score-gauge-label tabular">
            <span className="score-gauge-num">{report.score}</span>
            <span className="score-gauge-sub">/100</span>
          </div>
        </div>

        <div>
          <div className="verdict-identity">
            {report.imageUrl ? (
              <img
                src={report.imageUrl}
                alt={report.symbol}
                className="token-avatar token-avatar-lg"
              />
            ) : (
              <span className="token-avatar-fallback token-avatar-lg">
                {report.symbol.slice(0, 2).toUpperCase()}
              </span>
            )}
            <div>
              <h2 className="verdict-token-title">
                {report.name} ({report.symbol})
              </h2>
              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                <span className="mono" style={{ color: "var(--muted)" }}>
                  {shortAddr(report.address)}
                </span>
                <button
                  type="button"
                  className="quick-link"
                  onClick={() => copyText(report.address, setCopiedAddr)}
                  style={{ display: "inline-flex", alignItems: "center", gap: "0.25rem" }}
                >
                  {copiedAddr ? <Check size={13} /> : <Copy size={13} />}
                  {copiedAddr ? "Copied" : "Copy mint"}
                </button>
              </div>
            </div>
          </div>

          <p className={`verdict-title-line is-${report.verdict}`}>
            {report.verdictTitle}
          </p>
          <p className="verdict-summary">{report.verdictSummary}</p>
        </div>

        <div className="verdict-metrics tabular">
          <div className="price-figure">{formatPrice(report.priceUsd)}</div>
          <div
            className={
              (report.priceChange24hPct ?? 0) >= 0 ? "delta-up" : "delta-down"
            }
            style={{ fontSize: "var(--text-sm)" }}
          >
            {formatPct(report.priceChange24hPct)} (24h)
          </div>
          <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.35rem" }}>
            <button
              type="button"
              className="primary-btn"
              onClick={() => copyText(dialBlinkUrl, setCopiedBlink)}
            >
              {copiedBlink ? <Check size={14} /> : <Link2 size={14} />}
              {copiedBlink ? "Blink copied" : "Share Blink"}
            </button>
          </div>
        </div>
      </div>

      {/* Key Figures Strip */}
      <div className="metric-row tabular">
        <div className="metric-cell">
          <div className="metric-label">Total pool liquidity</div>
          <div className="metric-value">{formatUsdCompact(report.totalLiquidityUsd)}</div>
        </div>
        <div className="metric-cell">
          <div className="metric-label">24h trading volume</div>
          <div className="metric-value">{formatUsdCompact(report.volume24hUsd)}</div>
        </div>
        <div className="metric-cell">
          <div className="metric-label">Market cap / FDV</div>
          <div className="metric-value">
            {formatUsdCompact(report.marketCapUsd ?? report.fdvUsd)}
          </div>
        </div>
        <div className="metric-cell">
          <div className="metric-label">Primary Solana pool</div>
          <div className="metric-value">
            {report.topPool ? formatAgeHours(report.topPool.ageHours) : "No pool found"}
          </div>
        </div>
      </div>

      {/* Two-Column Inspection Body */}
      <div className="sheet-body">
        <div className="sheet-main">
          {/* 6 Plain-English Checks */}
          <section className="sheet-section">
            <h2>Six plain-English safety checks</h2>
            <div className="check-list">
              {report.checks.map((item) => {
                const { text, cls, Icon } = statusMeta(item.status);
                const sourceText =
                  item.source === "both"
                    ? "Solana RPC + Coingecko"
                    : item.source === "solana_rpc"
                      ? "Solana Mainnet RPC"
                      : "Coingecko API";
                return (
                  <div className="check-row" key={item.id}>
                    <span className={`status-cell ${cls}`}>
                      <Icon size={14} />
                      {text}
                    </span>
                    <div>
                      <div className="check-question">{item.question}</div>
                      <div className="check-headline">{item.headline}</div>
                      <div className="check-detail">{item.detail}</div>
                    </div>
                    <div className="check-metric tabular">
                      <div>{item.valueText}</div>
                      <div className="check-source">{sourceText}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Holder Distribution + Live Order Flow */}
          <section className="sheet-section">
            <h2>Supply spread and live trade tape</h2>
            {report.holders.top10 !== null ? (
              <div style={{ marginBottom: "1.4rem" }}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: "var(--text-sm)",
                  }}
                >
                  <strong>Holder distribution</strong>
                  <span className="tabular" style={{ color: "var(--muted)" }}>
                    {report.holders.count
                      ? `${report.holders.count.toLocaleString()} total wallets`
                      : "Indexed by Coingecko"}
                  </span>
                </div>
                <div className="bar-track" aria-label="Holder distribution bar">
                  <div
                    className="bar-seg-1"
                    style={{ width: `${Math.min(100, report.holders.top10)}%` }}
                  />
                  <div
                    className="bar-seg-2"
                    style={{ width: `${Math.max(0, report.holders.rank11To20 ?? 0)}%` }}
                  />
                  <div
                    className="bar-seg-3"
                    style={{ width: `${Math.max(0, report.holders.rank21To40 ?? 0)}%` }}
                  />
                  <div
                    className="bar-seg-4"
                    style={{ width: `${Math.max(0, report.holders.rest ?? 0)}%` }}
                  />
                </div>
                <div className="legend-row tabular">
                  <span className="legend-item">
                    <span className="legend-dot bar-seg-1" />
                    Top 10: {report.holders.top10.toFixed(1)}%
                  </span>
                  {report.holders.rank11To20 !== null && (
                    <span className="legend-item">
                      <span className="legend-dot bar-seg-2" />
                      11 to 20: {report.holders.rank11To20.toFixed(1)}%
                    </span>
                  )}
                  {report.holders.rank21To40 !== null && (
                    <span className="legend-item">
                      <span className="legend-dot bar-seg-3" />
                      21 to 40: {report.holders.rank21To40.toFixed(1)}%
                    </span>
                  )}
                  {report.holders.rest !== null && (
                    <span className="legend-item">
                      <span className="legend-dot bar-seg-4" />
                      Rest: {report.holders.rest.toFixed(1)}%
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <p style={{ fontSize: "var(--text-sm)", color: "var(--muted)", marginTop: 0 }}>
                Holder concentration breakdown is not indexed yet for this token.
              </p>
            )}

            {report.orderFlow && (
              <div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: "var(--text-sm)",
                  }}
                >
                  <strong>Recent DEX buy vs sell volume</strong>
                  <span className="tabular" style={{ color: "var(--muted)" }}>
                    {report.orderFlow.sampleCount} trades
                    {report.orderFlow.windowMinutes
                      ? ` over ${report.orderFlow.windowMinutes}m`
                      : ""}
                  </span>
                </div>
                <div className="bar-track" aria-label="Buy vs sell ratio bar">
                  <div
                    className="bar-buy"
                    style={{ width: `${report.orderFlow.buyRatioPct}%` }}
                  />
                  <div
                    className="bar-sell"
                    style={{ width: `${100 - report.orderFlow.buyRatioPct}%` }}
                  />
                </div>
                <div className="legend-row tabular">
                  <span className="legend-item">
                    <span className="legend-dot bar-buy" />
                    Buys: {formatUsdCompact(report.orderFlow.buyVolumeUsd)} (
                    {report.orderFlow.uniqueBuyers} wallets)
                  </span>
                  <span className="legend-item">
                    <span className="legend-dot bar-sell" />
                    Sells: {formatUsdCompact(report.orderFlow.sellVolumeUsd)} (
                    {report.orderFlow.uniqueSellers} wallets)
                  </span>
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Right Side Column: Chart + Trade Simulator + Blink + Links */}
        <div>
          <section className="sheet-section">
            <h2>Price movement</h2>
            <PriceChart points={report.ohlcv} symbol={report.symbol} />
          </section>

          <section className="sheet-section">
            <h2>Before you spend</h2>
            <div className="sim-input-row">
              <label className="sim-input-wrap" aria-label="Planned trade amount in USD">
                <span style={{ color: "var(--muted)", fontWeight: 600 }}>$</span>
                <input
                  type="number"
                  min="1"
                  step="50"
                  value={tradeUsd}
                  onChange={(e) => setTradeUsd(e.target.value)}
                />
              </label>
              <div className="sim-presets">
                {["100", "500", "2500"].map((v) => (
                  <button
                    key={v}
                    type="button"
                    className={`sim-preset-btn ${tradeUsd === v ? "is-active" : ""}`}
                    onClick={() => setTradeUsd(v)}
                  >
                    ${v}
                  </button>
                ))}
              </div>
            </div>

            <div className="sim-output tabular">
              <div className="sim-kv">
                <span style={{ color: "var(--muted)" }}>
                  Live Jupiter quote {quoteLoading ? <Loader2 size={12} className="spin" style={{ display: "inline", verticalAlign: "middle" }} /> : ""}
                </span>
                <strong>
                  {quote
                    ? `${quote.outputAmount.toLocaleString("en-US", { maximumFractionDigits: 4 })} ${report.symbol}`
                    : estTokens !== null
                      ? `${estTokens.toLocaleString("en-US", { maximumFractionDigits: 4 })} ${report.symbol}`
                      : "N/A"}
                </strong>
              </div>
              {quote && (
                <>
                  <div className="sim-kv">
                    <span style={{ color: "var(--muted)" }}>Quote vs Coingecko spot</span>
                    <strong
                      className={
                        quote.status === "fair"
                          ? "delta-up"
                          : quote.status === "danger"
                            ? "delta-down"
                            : ""
                      }
                    >
                      {quote.gapVsCoingeckoPct !== null
                        ? `${quote.gapVsCoingeckoPct >= 0 ? "+" : ""}${quote.gapVsCoingeckoPct.toFixed(2)}%`
                        : "N/A"}
                    </strong>
                  </div>
                  <div className="sim-kv">
                    <span style={{ color: "var(--muted)" }}>Jupiter price impact</span>
                    <strong>{quote.priceImpactPct.toFixed(2)}%</strong>
                  </div>
                  <div className="sim-kv">
                    <span style={{ color: "var(--muted)" }}>DEX route</span>
                    <strong style={{ textAlign: "right" }}>
                      {quote.routeLabels.slice(0, 2).join(" + ")}
                    </strong>
                  </div>
                </>
              )}
              <div className="sim-kv">
                <span style={{ color: "var(--muted)" }}>Share of pool liquidity</span>
                <strong>
                  {poolSharePct !== null ? `${poolSharePct.toFixed(3)}%` : "N/A"}
                </strong>
              </div>
              <p style={{ margin: "0.35rem 0 0", color: "var(--muted)", lineHeight: 1.45 }}>
                {quote ? quote.guidance : quoteError ? `${quoteError}. ${sizeGuidance}` : sizeGuidance}
              </p>
            </div>

            <div style={{ display: "flex", gap: "0.6rem", marginTop: "0.9rem", flexWrap: "wrap" }}>
              <a
                href={`https://jup.ag/swap/USDC-${report.address}`}
                target="_blank"
                rel="noreferrer"
                className="secondary-btn"
              >
                Swap ${amountNum} on Jupiter <ExternalLink size={13} />
              </a>
              {onCompareWith && (
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => onCompareWith(report.address)}
                >
                  Compare with another token
                </button>
              )}
            </div>
          </section>

          <section className="sheet-section">
            <h2>Solana Blink card</h2>
            <div className="blink-box">
              <p style={{ margin: 0, color: "var(--muted)" }}>
                Share this Solana Action URL in wallets or X so anyone can preview the live ClearCheck verdict before swapping.
              </p>
              <div className="blink-url mono">{actionApiUrl}</div>
              <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => copyText(dialBlinkUrl, setCopiedBlink)}
                >
                  {copiedBlink ? <Check size={14} /> : <Copy size={14} />}
                  {copiedBlink ? "Copied dial.to Blink" : "Copy dial.to Blink"}
                </button>
                <button
                  type="button"
                  className="quick-link"
                  onClick={() => setShowBlinkJson((v) => !v)}
                >
                  {showBlinkJson ? "Hide Action metadata" : "Inspect Action JSON"}
                </button>
              </div>
              {showBlinkJson && (
                <pre
                  className="mono"
                  style={{
                    margin: 0,
                    padding: "0.7rem",
                    background: "var(--surface)",
                    border: "1px solid var(--border)",
                    borderRadius: "6px",
                    overflowX: "auto",
                  }}
                >
                  {JSON.stringify(
                    {
                      type: "action",
                      title: `ClearCheck: ${report.symbol} (${report.score}/100)`,
                      description: report.verdictSummary,
                      endpoint: actionApiUrl,
                    },
                    null,
                    2
                  )}
                </pre>
              )}
            </div>
          </section>

          <section className="sheet-section">
            <h2>Verify on external explorers</h2>
            <div className="inline-links">
              <a href={report.links.geckoTerminal} target="_blank" rel="noreferrer">
                GeckoTerminal pool <ExternalLink size={12} />
              </a>
              {report.links.coingecko && (
                <a href={report.links.coingecko} target="_blank" rel="noreferrer">
                  Coingecko page <ExternalLink size={12} />
                </a>
              )}
              <a href={report.links.solscan} target="_blank" rel="noreferrer">
                Solscan mint <ExternalLink size={12} />
              </a>
              {report.links.twitter && (
                <a href={report.links.twitter} target="_blank" rel="noreferrer">
                  Official X <ExternalLink size={12} />
                </a>
              )}
            </div>
            {report.gtScoreDetails && (
              <p
                className="tabular"
                style={{
                  margin: "0.75rem 0 0",
                  fontSize: "var(--text-sm)",
                  color: "var(--muted)",
                }}
              >
                Coingecko GT breakdown: Pool {report.gtScoreDetails.pool}, Transactions{" "}
                {report.gtScoreDetails.transaction}, Creation {report.gtScoreDetails.creation}, Info{" "}
                {report.gtScoreDetails.info}, Holders {report.gtScoreDetails.holders}.
              </p>
            )}
          </section>
        </div>
      </div>

      {/* Inline Attribution right under data */}
      <div
        style={{
          padding: "0.75rem 1.75rem",
          borderTop: "1px solid var(--border)",
          background: "var(--bg)",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "0.5rem",
          fontSize: "var(--text-sm)",
          color: "var(--muted)",
        }}
      >
        <span style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem" }}>
          <ShieldAlert size={14} />
          Informational safety check, not financial advice.
        </span>
        <span>
          On-chain and price data powered by{" "}
          <a
            href="https://www.coingecko.com/en/api/?utm_source=clearcheck&utm_medium=referral"
            target="_blank"
            rel="noreferrer"
          >
            Coingecko API
          </a>{" "}
          and{" "}
          <a
            href="https://www.geckoterminal.com/?utm_source=clearcheck&utm_medium=referral"
            target="_blank"
            rel="noreferrer"
          >
            GeckoTerminal
          </a>
          .
        </span>
      </div>
    </article>
  );
}
