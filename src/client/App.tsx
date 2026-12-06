import { useEffect, useRef, useState } from "react";
import { Check, Loader2, Search, Wallet } from "lucide-react";
import type { SearchTokenHit, TokenSafetyReport } from "../shared/types";
import { CompareView } from "./components/CompareView";
import { SafetySheet } from "./components/SafetySheet";
import { WalletScanner } from "./components/WalletScanner";
import { formatPct, formatPrice, formatUsdCompact, shortAddr } from "./format";

type TabMode = "check" | "compare" | "wallet";

interface PresetItem {
  address: string;
  symbol: string;
  name: string;
  note: string;
}

interface SolanaProvider {
  isPhantom?: boolean;
  isSolflare?: boolean;
  connect: () => Promise<{ publicKey: { toString: () => string } }>;
  disconnect?: () => Promise<void>;
}

declare global {
  interface Window {
    phantom?: { solana?: SolanaProvider };
    solana?: SolanaProvider;
  }
}

const DEFAULT_TOKEN = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const DEFAULT_COMPARE_RIGHT = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";

export function App() {
  const [tab, setTab] = useState<TabMode>(() => {
    if (typeof window !== "undefined") {
      const t = new URLSearchParams(window.location.search).get("tab");
      if (t === "compare" || t === "wallet" || t === "check") return t;
    }
    return "check";
  });
  const [query, setQuery] = useState("");
  const [searchHits, setSearchHits] = useState<SearchTokenHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const [selectedAddress, setSelectedAddress] = useState<string>(() => {
    if (typeof window !== "undefined") {
      const p = new URLSearchParams(window.location.search).get("token");
      if (p && p.trim().length >= 32) return p.trim();
    }
    return DEFAULT_TOKEN;
  });

  const [report, setReport] = useState<TokenSafetyReport | null>(null);
  const [loadingReport, setLoadingReport] = useState(true);
  const [reportError, setReportError] = useState<string | null>(null);

  const [presets, setPresets] = useState<PresetItem[]>([]);
  const [trending, setTrending] = useState<SearchTokenHit[]>([]);
  const [newPools, setNewPools] = useState<SearchTokenHit[]>([]);
  const [feedTab, setFeedTab] = useState<"trending" | "new">("trending");

  const [compareLeft, setCompareLeft] = useState(DEFAULT_TOKEN);
  const [compareRight, setCompareRight] = useState(DEFAULT_COMPARE_RIGHT);

  const [connectedWallet, setConnectedWallet] = useState<string | null>(null);
  const [walletNotice, setWalletNotice] = useState<string | null>(null);

  const searchWrapRef = useRef<HTMLDivElement | null>(null);

  const loadTokenReport = async (address: string) => {
    const clean = address.trim();
    if (!clean) return;
    setSelectedAddress(clean);
    setLoadingReport(true);
    setReportError(null);
    setDropdownOpen(false);

    try {
      const url = new URL(window.location.href);
      url.searchParams.set("token", clean);
      window.history.replaceState({}, "", url.toString());
    } catch {
      // Ignore history errors in sandboxed iframes
    }

    try {
      const res = await fetch(`/api/check/${encodeURIComponent(clean)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Token check failed");
      setReport(data);
    } catch (err) {
      setReport(null);
      setReportError(
        err instanceof Error ? err.message : "Could not load token safety sheet"
      );
    } finally {
      setLoadingReport(false);
    }
  };

  useEffect(() => {
    loadTokenReport(selectedAddress);
    fetch("/api/feeds")
      .then((r) => r.json())
      .then((d) => {
        setPresets(d.presets ?? []);
        setTrending(d.trending ?? []);
        setNewPools(d.newPools ?? []);
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debounced live token search
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setSearchHits([]);
      return;
    }
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
        const data = await res.json();
        setSearchHits(data.hits ?? []);
        setDropdownOpen(true);
      } catch {
        setSearchHits([]);
      } finally {
        setSearching(false);
      }
    }, 280);
    return () => clearTimeout(timer);
  }, [query]);

  // Close search dropdown on outside click
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (
        searchWrapRef.current &&
        !searchWrapRef.current.contains(e.target as Node)
      ) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  const handleConnectWallet = async () => {
    setWalletNotice(null);
    const provider = window.phantom?.solana || window.solana;
    if (!provider) {
      setTab("wallet");
      setWalletNotice(
        "No Solana wallet extension detected in this browser. Paste any Solana address below to test Wallet Scan."
      );
      return;
    }
    try {
      const resp = await provider.connect();
      const pubkey = resp.publicKey.toString();
      setConnectedWallet(pubkey);
      setTab("wallet");
    } catch {
      setWalletNotice("Wallet connection was cancelled.");
    }
  };

  const handleSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(q)) {
      await loadTokenReport(q);
      return;
    }
    if (searchHits.length > 0) {
      await loadTokenReport(searchHits[0].address);
      return;
    }
    setSearching(true);
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      if (data.hits && data.hits.length > 0) {
        await loadTokenReport(data.hits[0].address);
      } else {
        setReportError(`No Solana token matched "${q}". Try pasting the mint address.`);
      }
    } finally {
      setSearching(false);
    }
  };

  const activeFeed = feedTab === "trending" ? trending : newPools;

  return (
    <>
      <header className="site-header">
        <div className="header-inner">
          <button
            type="button"
            className="brand-mark"
            onClick={() => setTab("check")}
          >
            <span className="brand-icon" aria-hidden="true">
              <Check size={17} strokeWidth={3} />
            </span>
            ClearCheck
          </button>

          <nav className="segmented" aria-label="Workspace modes">
            <button
              type="button"
              className={`segmented-btn ${tab === "check" ? "is-active" : ""}`}
              onClick={() => setTab("check")}
            >
              Token check
            </button>
            <button
              type="button"
              className={`segmented-btn ${tab === "compare" ? "is-active" : ""}`}
              onClick={() => setTab("compare")}
            >
              Compare
            </button>
            <button
              type="button"
              className={`segmented-btn ${tab === "wallet" ? "is-active" : ""}`}
              onClick={() => setTab("wallet")}
            >
              Wallet scan
            </button>
          </nav>

          <button
            type="button"
            className={`wallet-btn ${connectedWallet ? "is-connected" : ""}`}
            onClick={handleConnectWallet}
          >
            <Wallet size={15} />
            {connectedWallet ? shortAddr(connectedWallet) : "Connect Phantom"}
          </button>
        </div>
      </header>

      <main className="workspace">
        {walletNotice && (
          <div
            style={{
              marginBottom: "1rem",
              padding: "0.75rem 1rem",
              background: "var(--warn-bg)",
              border: "1px solid var(--warn-border)",
              color: "var(--warn-ink)",
              borderRadius: "var(--radius-md)",
              fontSize: "var(--text-sm)",
            }}
          >
            {walletNotice}
          </div>
        )}

        {tab === "check" && (
          <>
            <div className="intro-bar">
              <h1>Know before you swap on Solana</h1>
              <p>
                Paste any Solana token or pick a live pool for a plain-English safety sheet verified on Solana mainnet and Coingecko.
              </p>
            </div>

            <div className="search-shell" ref={searchWrapRef}>
              <form className="search-form" onSubmit={handleSearchSubmit}>
                <Search size={18} className="search-icon" />
                <input
                  type="text"
                  className="search-input"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onFocus={() => {
                    if (searchHits.length > 0) setDropdownOpen(true);
                  }}
                  placeholder="Search by symbol (JUP, NVDAx, BONK) or paste a Solana mint address"
                  aria-label="Search Solana token or paste mint address"
                />
                {searching && <Loader2 size={16} className="spin" style={{ color: "var(--muted)" }} />}
                <button type="submit" className="primary-btn">
                  Inspect token
                </button>
              </form>

              {dropdownOpen && searchHits.length > 0 && (
                <div className="search-dropdown" role="listbox">
                  {searchHits.map((hit) => (
                    <button
                      key={hit.address}
                      type="button"
                      className="search-hit"
                      onClick={() => {
                        setQuery(hit.symbol);
                        loadTokenReport(hit.address);
                      }}
                    >
                      <div className="search-hit-left">
                        {hit.imageUrl ? (
                          <img
                            src={hit.imageUrl}
                            alt={hit.symbol}
                            className="token-avatar"
                          />
                        ) : (
                          <span className="token-avatar-fallback">
                            {hit.symbol.slice(0, 2).toUpperCase()}
                          </span>
                        )}
                        <div>
                          <strong>{hit.symbol}</strong>{" "}
                          <span style={{ color: "var(--muted)" }}>{hit.name}</span>
                          <div className="mono" style={{ color: "var(--muted)" }}>
                            {shortAddr(hit.address)}
                          </div>
                        </div>
                      </div>
                      <div className="tabular" style={{ textAlign: "right", fontSize: "var(--text-sm)" }}>
                        <div>
                          <strong>{formatPrice(hit.priceUsd)}</strong>
                        </div>
                        <div style={{ color: "var(--muted)" }}>
                          Liq {formatUsdCompact(hit.reserveUsd)}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="quick-strip">
              <span>Quick checks:</span>
              {presets.map((p) => (
                <button
                  key={p.address}
                  type="button"
                  className={`quick-link ${selectedAddress === p.address ? "is-active" : ""}`}
                  onClick={() => {
                    setQuery("");
                    loadTokenReport(p.address);
                  }}
                >
                  {p.symbol}
                  <span className="quick-link-note">({p.note})</span>
                </button>
              ))}
              {newPools[0] && (
                <button
                  type="button"
                  className={`quick-link ${selectedAddress === newPools[0].address ? "is-active" : ""}`}
                  onClick={() => {
                    setQuery("");
                    loadTokenReport(newPools[0].address);
                  }}
                >
                  {newPools[0].symbol}
                  <span className="quick-link-note">(Live new pool)</span>
                </button>
              )}
            </div>

            {reportError && <div className="notice-box">{reportError}</div>}

            {loadingReport && (
              <div className="skeleton-sheet">
                <Loader2 size={18} className="spin" />
                Checking Solana mainnet mint authorities, pool depth, holder spread, and recent DEX trades...
              </div>
            )}

            {!loadingReport && report && (
              <SafetySheet
                report={report}
                onCompareWith={(addr) => {
                  setCompareLeft(addr);
                  setCompareRight(
                    addr === DEFAULT_COMPARE_RIGHT ? DEFAULT_TOKEN : DEFAULT_COMPARE_RIGHT
                  );
                  setTab("compare");
                }}
              />
            )}

            {/* Live Solana Pools Discovery Table */}
            {activeFeed.length > 0 && (
              <section className="discovery-section">
                <div className="discovery-header">
                  <h2>Live Solana pools to test</h2>
                  <div className="segmented" role="tablist" aria-label="Live pool feed">
                    <button
                      type="button"
                      className={`segmented-btn ${feedTab === "trending" ? "is-active" : ""}`}
                      onClick={() => setFeedTab("trending")}
                    >
                      Trending on Solana
                    </button>
                    <button
                      type="button"
                      className={`segmented-btn ${feedTab === "new" ? "is-active" : ""}`}
                      onClick={() => setFeedTab("new")}
                    >
                      Brand-new pools
                    </button>
                  </div>
                </div>

                <div className="pool-table-wrap">
                  <table className="pool-table">
                    <thead>
                      <tr>
                        <th>Token</th>
                        <th className="num-col">Price</th>
                        <th className="num-col">24h change</th>
                        <th className="num-col">Pool liquidity</th>
                        <th className="num-col">24h volume</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeFeed.map((item) => (
                        <tr
                          key={item.address}
                          onClick={() => {
                            loadTokenReport(item.address);
                            window.scrollTo({ top: 0, behavior: "smooth" });
                          }}
                        >
                          <td>
                            <div className="search-hit-left">
                              {item.imageUrl ? (
                                <img
                                  src={item.imageUrl}
                                  alt={item.symbol}
                                  className="token-avatar"
                                />
                              ) : (
                                <span className="token-avatar-fallback">
                                  {item.symbol.slice(0, 2).toUpperCase()}
                                </span>
                              )}
                              <div>
                                <strong>{item.symbol}</strong>
                                <div style={{ color: "var(--muted)" }}>{item.name}</div>
                              </div>
                            </div>
                          </td>
                          <td className="num-col">{formatPrice(item.priceUsd)}</td>
                          <td
                            className={`num-col ${
                              (item.priceChange24hPct ?? 0) >= 0
                                ? "delta-up"
                                : "delta-down"
                            }`}
                          >
                            {formatPct(item.priceChange24hPct)}
                          </td>
                          <td className="num-col">{formatUsdCompact(item.reserveUsd)}</td>
                          <td className="num-col">{formatUsdCompact(item.volume24hUsd)}</td>
                          <td style={{ color: "var(--accent)", fontWeight: 600 }}>
                            Inspect
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </>
        )}

        {tab === "compare" && (
          <CompareView
            initialLeft={compareLeft}
            initialRight={compareRight}
            onInspectToken={(addr) => {
              setTab("check");
              loadTokenReport(addr);
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          />
        )}

        {tab === "wallet" && (
          <WalletScanner
            connectedWallet={connectedWallet}
            onConnectWallet={handleConnectWallet}
            onInspectToken={(addr) => {
              setTab("check");
              loadTokenReport(addr);
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          />
        )}

        <footer className="attribution-bar">
          <span>
            ClearCheck for Solana. On-chain authority verification via Solana Mainnet RPC.
          </span>
          <span>
            Market data powered by{" "}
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
        </footer>
      </main>
    </>
  );
}
