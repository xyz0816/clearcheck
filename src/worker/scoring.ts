import type {
  CheckStatus,
  HolderDistribution,
  OhlcvPoint,
  OrderFlowSummary,
  PoolSummary,
  RiskLevel,
  SafetyCheckItem,
  TokenSafetyReport,
} from "../shared/types";
import type { RawTokenInfoPayload, RawTokenPayload } from "./coingecko";
import type { OnChainMintResult } from "./solana";

const REGULATED_RWA_AND_STABLE_MINTS = new Set([
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", // PYUSD
  "XsCPL9dNWBMvFtTmwcCA5v3xWPSMEBCszbQdiLLq6aN", // GOOGLx
  "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh", // NVDAx
  "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB", // TSLAx
  "XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp", // AAPLx
  "XsP7xzNPvEHS1m6qfanPUGjNmdnmsLKEoNAnHjdxxyZ", // MSTRx
]);

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function fmtUsd(v: number): string {
  if (v >= 1_000_000_000) return `$${(v / 1_000_000_000).toFixed(2)}B`;
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 1_000) return `$${(v / 1_000).toFixed(1)}K`;
  return `$${v.toFixed(0)}`;
}

function fmtAge(hours: number | null): string {
  if (hours === null) return "Age unavailable";
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m old`;
  if (hours < 48) return `${Math.round(hours)}h old`;
  const days = Math.floor(hours / 24);
  if (days < 60) return `${days}d old`;
  const months = Math.floor(days / 30);
  return `${months}mo old`;
}

export function buildTokenSafetyReport(params: {
  address: string;
  tokenPayload: RawTokenPayload;
  tokenInfo: RawTokenInfoPayload | null;
  pools: PoolSummary[];
  onChainMint: OnChainMintResult;
  orderFlow: OrderFlowSummary | null;
  ohlcv: OhlcvPoint[];
  apiMode: "analyst" | "public_onchain";
}): TokenSafetyReport {
  const {
    address,
    tokenPayload,
    tokenInfo,
    pools,
    onChainMint,
    orderFlow,
    ohlcv,
    apiMode,
  } = params;

  const tAttrs = tokenPayload.data?.attributes;
  const iAttrs = tokenInfo?.data?.attributes;

  const name = tAttrs?.name || iAttrs?.name || "Unknown Token";
  const symbol = tAttrs?.symbol || iAttrs?.symbol || "TOKEN";
  const decimals = onChainMint.decimals ?? tAttrs?.decimals ?? 6;
  const imageUrl = tAttrs?.image_url || iAttrs?.image_url || null;
  const coingeckoCoinId = tAttrs?.coingecko_coin_id || iAttrs?.coingecko_coin_id || null;
  const priceUsd = num(tAttrs?.price_usd);
  const fdvUsd = num(tAttrs?.fdv_usd);
  const marketCapUsd = num(tAttrs?.market_cap_usd);
  const totalLiquidityUsd = num(tAttrs?.total_reserve_in_usd) ?? pools[0]?.reserveUsd ?? 0;
  const volume24hUsd = num(tAttrs?.volume_usd?.h24) ?? pools[0]?.volume24hUsd ?? 0;
  const topPool = pools[0] ?? null;
  const priceChange24hPct = topPool?.priceChange24hPct ?? null;

  const categories = iAttrs?.categories ?? [];
  const isTokenizedStock =
    REGULATED_RWA_AND_STABLE_MINTS.has(address) ||
    categories.some((c) => /tokenized|rwa|stock|stablecoin/i.test(c)) ||
    /xstock/i.test(name);

  // 1. Mint authority (Solana RPC primary, CoinGecko secondary)
  const mintRevoked = onChainMint.verified
    ? onChainMint.mintAuthority === null
    : iAttrs?.mint_authority === "no"
      ? true
      : iAttrs?.mint_authority === "yes"
        ? false
        : null;

  // 2. Freeze authority (Solana RPC primary, CoinGecko secondary)
  const freezeRevoked = onChainMint.verified
    ? onChainMint.freezeAuthority === null
    : iAttrs?.freeze_authority === "no"
      ? true
      : iAttrs?.freeze_authority === "yes"
        ? false
        : null;

  const holders: HolderDistribution = {
    count: iAttrs?.holders?.count ?? null,
    top10: num(iAttrs?.holders?.distribution_percentage?.top_10),
    rank11To20: num(iAttrs?.holders?.distribution_percentage?.["11_20"]),
    rank21To40: num(iAttrs?.holders?.distribution_percentage?.["21_40"]),
    rest: num(iAttrs?.holders?.distribution_percentage?.rest),
    developerPct: num(iAttrs?.developer_holding_percentage),
  };

  const gtScore = num(iAttrs?.gt_score);
  const gtScoreDetails = iAttrs?.gt_score_details
    ? {
        pool: Math.round(iAttrs.gt_score_details.pool ?? 0),
        transaction: Math.round(iAttrs.gt_score_details.transaction ?? 0),
        creation: Math.round(iAttrs.gt_score_details.creation ?? 0),
        info: Math.round(iAttrs.gt_score_details.info ?? 0),
        holders: Math.round(iAttrs.gt_score_details.holders ?? 0),
      }
    : null;
  const gtVerified = Boolean(iAttrs?.gt_verified);
  const isHoneypot = iAttrs?.is_honeypot ?? null;

  const checks: SafetyCheckItem[] = [];
  let score = 100;
  const redFlags: string[] = [];
  const cautions: string[] = [];

  // Check 1: Mint Authority
  if (mintRevoked === true) {
    checks.push({
      id: "mint_authority",
      question: "Can creators print more tokens?",
      label: "Mint authority",
      status: "pass",
      headline: "No: supply is permanently fixed",
      detail: onChainMint.verified
        ? "Verified directly on Solana mainnet: mint authority is null."
        : "CoinGecko reports mint authority is disabled.",
      valueText: "Revoked",
      source: onChainMint.verified ? "both" : "coingecko",
    });
  } else if (mintRevoked === false) {
    if (isTokenizedStock) {
      score -= 6;
      cautions.push("regulated issuer retains mint control for redemption");
      checks.push({
        id: "mint_authority",
        question: "Can creators print more tokens?",
        label: "Mint authority",
        status: "warn",
        headline: "Issuer-controlled (expected for regulated RWA/stablecoin)",
        detail:
          "Regulated stablecoins and tokenized stocks retain mint authority to issue and redeem backed shares.",
        valueText: "Issuer active",
        source: onChainMint.verified ? "both" : "coingecko",
      });
    } else {
      score -= 32;
      redFlags.push("mint authority is still active");
      checks.push({
        id: "mint_authority",
        question: "Can creators print more tokens?",
        label: "Mint authority",
        status: "fail",
        headline: "Yes: creator can mint unlimited supply",
        detail:
          "Active mint authority lets the owner dilute holders at any time. Avoid unless this is an audited protocol.",
        valueText: "Active",
        source: onChainMint.verified ? "both" : "coingecko",
      });
    }
  } else {
    score -= 8;
    checks.push({
      id: "mint_authority",
      question: "Can creators print more tokens?",
      label: "Mint authority",
      status: "unknown",
      headline: "Could not confirm on-chain",
      detail: "Solana RPC and metadata did not return a parsed SPL mint status.",
      valueText: "Unknown",
      source: "solana_rpc",
    });
  }

  // Check 2: Freeze Authority
  if (freezeRevoked === true) {
    checks.push({
      id: "freeze_authority",
      question: "Can creators freeze your tokens?",
      label: "Freeze authority",
      status: "pass",
      headline: "No: wallets cannot be frozen",
      detail: onChainMint.verified
        ? "Verified directly on Solana mainnet: freeze authority is null."
        : "CoinGecko reports freeze authority is disabled.",
      valueText: "Revoked",
      source: onChainMint.verified ? "both" : "coingecko",
    });
  } else if (freezeRevoked === false) {
    if (isTokenizedStock) {
      score -= 5;
      checks.push({
        id: "freeze_authority",
        question: "Can creators freeze your tokens?",
        label: "Freeze authority",
        status: "warn",
        headline: "Compliance freeze active (standard for regulated assets)",
        detail:
          "Stablecoins and tokenized stocks keep freeze authority for regulatory compliance.",
        valueText: "Issuer active",
        source: onChainMint.verified ? "both" : "coingecko",
      });
    } else {
      score -= 30;
      redFlags.push("freeze authority is enabled");
      checks.push({
        id: "freeze_authority",
        question: "Can creators freeze your tokens?",
        label: "Freeze authority",
        status: "fail",
        headline: "Yes: your tokens could be locked",
        detail:
          "An active freeze authority on an unverified token is a classic honeypot pattern.",
        valueText: "Active",
        source: onChainMint.verified ? "both" : "coingecko",
      });
    }
  } else {
    score -= 6;
    checks.push({
      id: "freeze_authority",
      question: "Can creators freeze your tokens?",
      label: "Freeze authority",
      status: "unknown",
      headline: "Could not confirm freeze status",
      detail: "Unable to parse freeze authority from Solana RPC.",
      valueText: "Unknown",
      source: "solana_rpc",
    });
  }

  // Check 3: Liquidity Depth & Pool Age
  const ageHours = topPool?.ageHours ?? null;
  let liqStatus: CheckStatus = "pass";
  let liqHeadline = `Deep pool (${fmtUsd(totalLiquidityUsd)})`;
  let liqDetail = topPool
    ? `Top pool on ${topPool.dex} is ${fmtAge(ageHours)} with ${fmtUsd(volume24hUsd)} 24h volume.`
    : "Liquidity verified across Solana DEX pools.";

  if (totalLiquidityUsd < 15_000) {
    liqStatus = "fail";
    score -= 28;
    redFlags.push(`very thin liquidity (${fmtUsd(totalLiquidityUsd)})`);
    liqHeadline = `Very thin liquidity (${fmtUsd(totalLiquidityUsd)})`;
    liqDetail = `Even a small swap can move the price dramatically or fail to exit. Pool is ${fmtAge(ageHours)}.`;
  } else if (totalLiquidityUsd < 100_000 || (ageHours !== null && ageHours < 24)) {
    liqStatus = "warn";
    score -= 14;
    cautions.push(
      ageHours !== null && ageHours < 24
        ? `brand-new pool (${fmtAge(ageHours)})`
        : `modest liquidity (${fmtUsd(totalLiquidityUsd)})`
    );
    liqHeadline =
      ageHours !== null && ageHours < 24
        ? `Very new pool (${fmtAge(ageHours)}, ${fmtUsd(totalLiquidityUsd)})`
        : `Modest liquidity (${fmtUsd(totalLiquidityUsd)})`;
    liqDetail =
      ageHours !== null && ageHours < 24
        ? "Newly launched Solana pools carry sharp early volatility and rug risk."
        : `Usable for small trades, but keep trade size under 1% of pool depth (${fmtUsd(totalLiquidityUsd * 0.01)}).`;
  }

  checks.push({
    id: "liquidity_depth",
    question: "Is there enough liquidity to exit cleanly?",
    label: "Liquidity & pool age",
    status: liqStatus,
    headline: liqHeadline,
    detail: liqDetail,
    valueText: `${fmtUsd(totalLiquidityUsd)} · ${fmtAge(ageHours)}`,
    source: "coingecko",
  });

  // Check 4: Holder Concentration
  let holderStatus: CheckStatus = "unknown";
  let holderHeadline = "Holder distribution unavailable";
  let holderDetail = "CoinGecko has not indexed top holder concentration for this mint yet.";
  let holderVal = "N/A";

  if (holders.top10 !== null) {
    holderVal = `Top 10 hold ${holders.top10.toFixed(1)}%`;
    const countText = holders.count ? `${holders.count.toLocaleString()} holders` : "multiple wallets";
    if (holders.top10 >= 80 && !gtVerified && !isTokenizedStock) {
      holderStatus = "fail";
      score -= 22;
      redFlags.push(`top 10 wallets control ${holders.top10.toFixed(1)}%`);
      holderHeadline = `Heavily concentrated (${holders.top10.toFixed(1)}% in top 10)`;
      holderDetail = `Across ${countText}, a handful of wallets hold almost the entire supply.`;
    } else if (holders.top10 >= 45) {
      holderStatus = "warn";
      score -= isTokenizedStock || gtVerified ? 5 : 12;
      if (!gtVerified && !isTokenizedStock) {
        cautions.push(`top 10 wallets hold ${holders.top10.toFixed(1)}%`);
      }
      holderHeadline =
        gtVerified || isTokenizedStock
          ? `Concentrated in exchanges/vaults (${holders.top10.toFixed(1)}% top 10)`
          : `Top 10 wallets hold ${holders.top10.toFixed(1)}%`;
      holderDetail =
        gtVerified || isTokenizedStock
          ? `${countText}. High top-10 share on verified tokens often reflects DEX vaults, treasuries, or custody pools.`
          : `${countText}. Watch for whale exits if liquidity is below $500K.`;
    } else {
      holderStatus = "pass";
      holderHeadline = `Well distributed (${holders.top10.toFixed(1)}% in top 10)`;
      holderDetail = `Spread across ${countText}, reducing single-whale dump risk.`;
    }
  }

  checks.push({
    id: "holder_concentration",
    question: "Are a few wallets holding most of the supply?",
    label: "Holder spread",
    status: holderStatus,
    headline: holderHeadline,
    detail: holderDetail,
    valueText: holderVal,
    source: "coingecko",
  });

  // Check 5: Live Order Flow
  let flowStatus: CheckStatus = "unknown";
  let flowHeadline = "No recent DEX trades found";
  let flowDetail = "Recent trade tape was empty for the top pool.";
  let flowVal = "No trades";

  if (orderFlow && orderFlow.sampleCount > 0) {
    const buyPct = orderFlow.buyRatioPct;
    flowVal = `${buyPct.toFixed(0)}% buy / ${(100 - buyPct).toFixed(0)}% sell`;
    const windowStr = orderFlow.windowMinutes ? `last ${orderFlow.windowMinutes}m` : "recent tape";
    if (buyPct < 30 && orderFlow.sellVolumeUsd > 10_000) {
      flowStatus = "fail";
      score -= 14;
      redFlags.push(`heavy sell pressure (${(100 - buyPct).toFixed(0)}% sells)`);
      flowHeadline = `Heavy selling right now (${(100 - buyPct).toFixed(0)}% sell volume)`;
      flowDetail = `Across ${orderFlow.sampleCount} trades (${windowStr}), sellers outpaced buyers (${fmtUsd(orderFlow.sellVolumeUsd)} sold vs ${fmtUsd(orderFlow.buyVolumeUsd)} bought).`;
    } else if (buyPct < 42) {
      flowStatus = "warn";
      score -= 6;
      cautions.push("sellers slightly ahead in recent trades");
      flowHeadline = `Sellers leaning ahead (${buyPct.toFixed(0)}% buy volume)`;
      flowDetail = `${orderFlow.uniqueBuyers} buyers vs ${orderFlow.uniqueSellers} sellers across ${orderFlow.sampleCount} recent trades.`;
    } else {
      flowStatus = "pass";
      flowHeadline = `Healthy two-way flow (${buyPct.toFixed(0)}% buy volume)`;
      flowDetail = `${orderFlow.uniqueBuyers} unique buyers and ${orderFlow.uniqueSellers} sellers across ${orderFlow.sampleCount} trades (${windowStr}).`;
    }
  }

  checks.push({
    id: "order_flow",
    question: "Are traders buying or dumping right now?",
    label: "Live order flow",
    status: flowStatus,
    headline: flowHeadline,
    detail: flowDetail,
    valueText: flowVal,
    source: "coingecko",
  });

  // Check 6: CoinGecko Trust & Honeypot
  let trustStatus: CheckStatus = "unknown";
  let trustHeadline = "Not yet scored on CoinGecko";
  let trustDetail = "New or unverified token with limited CoinGecko trust metadata.";
  let trustVal = gtScore !== null ? `${Math.round(gtScore)} / 100` : "Unscored";

  if (isHoneypot === "yes") {
    trustStatus = "fail";
    score -= 40;
    redFlags.push("flagged as possible honeypot");
    trustHeadline = "Flagged as possible honeypot";
    trustDetail = "CoinGecko security telemetry warns buyers may not be able to sell.";
  } else if (gtScore !== null) {
    if (gtScore >= 70) {
      trustStatus = "pass";
      trustHeadline = gtVerified
        ? `CoinGecko verified (${Math.round(gtScore)} / 100 GT Score)`
        : `Strong CoinGecko score (${Math.round(gtScore)} / 100)`;
      trustDetail =
        "Composite CoinGecko quality score across pool depth, transactions, creation history, metadata, and holders.";
    } else if (gtScore >= 45) {
      trustStatus = "warn";
      score -= 10;
      cautions.push(`moderate CoinGecko trust score (${Math.round(gtScore)}/100)`);
      trustHeadline = `Moderate CoinGecko score (${Math.round(gtScore)} / 100)`;
      trustDetail = "Some trust dimensions (such as pool maturity or metadata) are still developing.";
    } else {
      trustStatus = "fail";
      score -= 22;
      redFlags.push(`low CoinGecko trust score (${Math.round(gtScore)}/100)`);
      trustHeadline = `Low CoinGecko score (${Math.round(gtScore)} / 100)`;
      trustDetail = "Weak scores across pool maturity, liquidity, or token verification.";
    }
  } else {
    score -= 10;
  }

  checks.push({
    id: "coingecko_trust",
    question: "Does CoinGecko trust this token's track record?",
    label: "CoinGecko trust",
    status: trustStatus,
    headline: trustHeadline,
    detail: trustDetail,
    valueText: trustVal,
    source: "coingecko",
  });

  score = Math.max(0, Math.min(100, Math.round(score)));

  let verdict: RiskLevel = "safe";
  let verdictTitle = "Looks solid for a swap";
  if (score < 50 || redFlags.length >= 2 || isHoneypot === "yes") {
    verdict = "danger";
    verdictTitle = "High risk: double-check before touching";
  } else if (score < 78 || redFlags.length === 1 || cautions.length >= 2) {
    verdict = "caution";
    verdictTitle = "Proceed with caution";
  }

  const verdictSummary =
    verdict === "safe"
      ? `${symbol} passes core Solana authority checks with ${fmtUsd(totalLiquidityUsd)} in pool liquidity${gtScore ? ` and a ${Math.round(gtScore)}/100 CoinGecko GT Score` : ""}.`
      : redFlags.length > 0
        ? `Main warning: ${redFlags.join("; ")}. Keep position sizing tiny or wait for stronger liquidity.`
        : `Core authorities look fine, but note: ${cautions.join("; ")}.`;

  const website = iAttrs?.websites?.[0] ?? null;
  const twitter = iAttrs?.twitter_handle
    ? `https://x.com/${iAttrs.twitter_handle.replace(/^@/, "")}`
    : null;

  return {
    address,
    name,
    symbol,
    decimals,
    imageUrl,
    coingeckoCoinId,
    priceUsd,
    priceChange24hPct,
    marketCapUsd,
    fdvUsd,
    totalLiquidityUsd,
    volume24hUsd,
    verdict,
    verdictTitle,
    verdictSummary,
    score,
    gtScore,
    gtScoreDetails,
    gtVerified,
    isTokenizedStock,
    categories,
    mintAuthority: {
      revoked: mintRevoked,
      address: onChainMint.mintAuthority,
      verifiedOnChain: onChainMint.verified,
    },
    freezeAuthority: {
      revoked: freezeRevoked,
      address: onChainMint.freezeAuthority,
      verifiedOnChain: onChainMint.verified,
    },
    isHoneypot,
    holders,
    topPool,
    poolsCount: pools.length,
    orderFlow,
    ohlcv,
    checks,
    links: {
      geckoTerminal: `https://www.geckoterminal.com/solana/tokens/${address}?utm_source=clearcheck&utm_medium=referral`,
      coingecko: coingeckoCoinId
        ? `https://www.coingecko.com/en/coins/${coingeckoCoinId}?utm_source=clearcheck&utm_medium=referral`
        : null,
      solscan: `https://solscan.io/token/${address}`,
      jupiter: `https://jup.ag/swap/SOL-${address}`,
      website,
      twitter,
    },
    apiMode,
    checkedAt: new Date().toISOString(),
  };
}
