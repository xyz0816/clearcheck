import { Hono } from "hono";
import { cors } from "hono/cors";
import type {
  JupiterQuoteCheck,
  TokenSafetyReport,
  WalletScanReport,
  WalletTokenItem,
} from "../shared/types";
import {
  extractTopPools,
  fetchMultiTokens,
  fetchPoolOhlcv,
  fetchPoolOrderFlow,
  fetchSolanaLiveFeeds,
  fetchTokenInfo,
  fetchTokenWithPools,
  fetchWalletBalancesPro,
  getApiMode,
  searchSolanaTokens,
  type WorkerEnv,
} from "./coingecko";
import { buildTokenSafetyReport } from "./scoring";
import {
  fetchOnChainMintInfo,
  fetchSolanaWalletAccounts,
  isValidSolanaAddress,
} from "./solana";

const app = new Hono<{ Bindings: WorkerEnv }>();

const SOLANA_ACTIONS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids",
  "X-Action-Version": "2.1.3",
  "X-Blockchain-Ids": "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
};

const CURATED_PRESETS = [
  {
    address: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    symbol: "JUP",
    name: "Jupiter",
    note: "Blue-chip DeFi",
  },
  {
    address: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
    symbol: "NVDAx",
    name: "NVIDIA xStock",
    note: "Tokenized stock",
  },
  {
    address: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    symbol: "BONK",
    name: "Bonk",
    note: "Community memecoin",
  },
  {
    address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    symbol: "USDC",
    name: "USD Coin",
    note: "Regulated stablecoin",
  },
];

const SAMPLE_WALLETS = [
  {
    address: "4gtnFprfzM2CRtRZeh8BuscNFTKvkvF4Cfzb1uneuAJs",
    label: "xStocks RWA wallet",
  },
  {
    address: "6QJz47wT4e8t5aW8a6cQ6A5y3bH9q5r2vT9v7h56U",
    label: "Active Solana trader",
  },
];

app.use("/api/*", cors());

async function runFullTokenCheck(
  env: WorkerEnv,
  address: string
): Promise<TokenSafetyReport> {
  const [tokenPayload, tokenInfo, onChainMint] = await Promise.all([
    fetchTokenWithPools(env, address),
    fetchTokenInfo(env, address),
    fetchOnChainMintInfo(env, address),
  ]);

  if (!tokenPayload.data) {
    throw new Error("Token not found on Solana DEX pools");
  }

  const pools = extractTopPools(tokenPayload);
  const topPoolAddress = pools[0]?.address;

  const [ohlcv, orderFlow] = topPoolAddress
    ? await Promise.all([
        fetchPoolOhlcv(env, topPoolAddress),
        fetchPoolOrderFlow(env, topPoolAddress),
      ])
    : [[], null];

  return buildTokenSafetyReport({
    address,
    tokenPayload,
    tokenInfo,
    pools,
    onChainMint,
    orderFlow,
    ohlcv,
    apiMode: getApiMode(env),
  });
}

app.get("/api/health", (c) => {
  return c.json({
    ok: true,
    service: "clearcheck",
    apiMode: getApiMode(c.env),
    timestamp: new Date().toISOString(),
  });
});

app.get("/api/feeds", async (c) => {
  const feeds = await fetchSolanaLiveFeeds(c.env);
  return c.json({
    presets: CURATED_PRESETS,
    sampleWallets: SAMPLE_WALLETS,
    trending: feeds.trending,
    newPools: feeds.newPools,
    apiMode: getApiMode(c.env),
  });
});

app.get("/api/search", async (c) => {
  const q = c.req.query("q")?.trim() ?? "";
  if (!q) return c.json({ hits: [] });

  if (isValidSolanaAddress(q)) {
    try {
      const payload = await fetchTokenWithPools(c.env, q);
      const a = payload.data?.attributes;
      if (a) {
        const pools = extractTopPools(payload);
        return c.json({
          hits: [
            {
              address: a.address,
              name: a.name,
              symbol: a.symbol,
              imageUrl: a.image_url ?? null,
              priceUsd: a.price_usd ? Number(a.price_usd) : null,
              reserveUsd: a.total_reserve_in_usd ? Number(a.total_reserve_in_usd) : null,
              volume24hUsd: a.volume_usd?.h24 ? Number(a.volume_usd.h24) : null,
              priceChange24hPct: pools[0]?.priceChange24hPct ?? null,
              poolAddress: pools[0]?.address ?? "",
              poolCreatedAt: pools[0]?.createdAt ?? null,
              dex: pools[0]?.dex ?? null,
            },
          ],
        });
      }
    } catch {
      // Fall through to general pool search
    }
  }

  try {
    const hits = await searchSolanaTokens(c.env, q);
    return c.json({ hits });
  } catch (err) {
    return c.json(
      { hits: [], error: err instanceof Error ? err.message : "Search failed" },
      502
    );
  }
});

app.get("/api/check/:address", async (c) => {
  const address = c.req.param("address").trim();
  if (!isValidSolanaAddress(address)) {
    return c.json(
      { error: "Please enter a valid Solana mint address (base58, 32-44 chars)." },
      400
    );
  }
  try {
    const report = await runFullTokenCheck(c.env, address);
    return c.json(report);
  } catch (err) {
    return c.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Could not load token data from CoinGecko API.",
      },
      404
    );
  }
});

app.get("/api/quote", async (c) => {
  const outputMint = c.req.query("outputMint")?.trim() ?? "";
  const amountUsd = Math.max(1, Math.min(1_000_000, Number(c.req.query("amountUsd") ?? 250) || 250));
  const decimals = Math.max(0, Math.min(12, Number(c.req.query("decimals") ?? 6) || 6));
  const cgPriceRaw = Number(c.req.query("cgPriceUsd") ?? "");
  const coingeckoPriceUsd = Number.isFinite(cgPriceRaw) && cgPriceRaw > 0 ? cgPriceRaw : null;

  if (!isValidSolanaAddress(outputMint)) {
    return c.json({ error: "Invalid Solana token mint address." }, 400);
  }

  const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  if (outputMint === USDC_MINT) {
    const check: JupiterQuoteCheck = {
      inputAmountUsd: amountUsd,
      outputAmount: amountUsd,
      effectivePriceUsd: 1,
      coingeckoPriceUsd: coingeckoPriceUsd ?? 1,
      gapVsCoingeckoPct: 0,
      priceImpactPct: 0,
      routeLabels: ["1:1 USDC (no swap required)"],
      status: "fair",
      guidance: "USDC is the quote currency. No DEX swap slippage applies.",
    };
    return c.json(check);
  }

  const inAmountRaw = Math.round(amountUsd * 1_000_000);
  const endpoints = [
    `https://lite-api.jup.ag/swap/v1/quote?inputMint=${USDC_MINT}&outputMint=${encodeURIComponent(outputMint)}&amount=${inAmountRaw}&slippageBps=50`,
    `https://api.jup.ag/swap/v1/quote?inputMint=${USDC_MINT}&outputMint=${encodeURIComponent(outputMint)}&amount=${inAmountRaw}&slippageBps=50`,
  ];

  let jupData: {
    outAmount?: string;
    priceImpactPct?: string;
    routePlan?: Array<{ swapInfo?: { label?: string } }>;
  } | null = null;

  for (const url of endpoints) {
    try {
      const res = await fetch(url, { headers: { Accept: "application/json" } });
      if (!res.ok) continue;
      jupData = await res.json();
      if (jupData?.outAmount) break;
    } catch {
      continue;
    }
  }

  if (!jupData?.outAmount) {
    return c.json({ error: "No live Jupiter DEX route found for this token size." }, 404);
  }

  const outputAmount = Number(jupData.outAmount) / Math.pow(10, decimals);
  if (!Number.isFinite(outputAmount) || outputAmount <= 0) {
    return c.json({ error: "Invalid Jupiter quote output." }, 502);
  }

  const effectivePriceUsd = amountUsd / outputAmount;
  const priceImpactPct = Math.abs(Number(jupData.priceImpactPct ?? 0)) * 100;
  const gapVsCoingeckoPct =
    coingeckoPriceUsd !== null
      ? ((effectivePriceUsd - coingeckoPriceUsd) / coingeckoPriceUsd) * 100
      : null;

  const routeLabels = Array.from(
    new Set(
      (jupData.routePlan ?? [])
        .map((r) => r.swapInfo?.label)
        .filter((l): l is string => Boolean(l))
    )
  );

  const absGap = gapVsCoingeckoPct !== null ? Math.abs(gapVsCoingeckoPct) : 0;
  let status: JupiterQuoteCheck["status"] = "fair";
  let guidance =
    "Jupiter route tracks Coingecko spot closely. Clean execution for this order size.";

  if (priceImpactPct >= 5 || absGap >= 6) {
    status = "danger";
    guidance =
      "Steep quote gap against Coingecko spot or heavy DEX price impact. Reduce trade size or wait for deeper liquidity.";
  } else if (priceImpactPct >= 1.5 || absGap >= 2.2) {
    status = "wide";
    guidance =
      "Noticeable spread vs Coingecko spot. Consider splitting into smaller swaps or checking limit orders.";
  }

  const result: JupiterQuoteCheck = {
    inputAmountUsd: amountUsd,
    outputAmount,
    effectivePriceUsd,
    coingeckoPriceUsd,
    gapVsCoingeckoPct,
    priceImpactPct,
    routeLabels: routeLabels.length > 0 ? routeLabels : ["Solana DEX route"],
    status,
    guidance,
  };

  return c.json(result);
});

app.get("/api/compare", async (c) => {
  const a = c.req.query("a")?.trim() ?? "";
  const b = c.req.query("b")?.trim() ?? "";
  if (!isValidSolanaAddress(a) || !isValidSolanaAddress(b)) {
    return c.json({ error: "Both token addresses must be valid Solana mints." }, 400);
  }
  try {
    const [left, right] = await Promise.all([
      runFullTokenCheck(c.env, a),
      runFullTokenCheck(c.env, b),
    ]);
    return c.json({ left, right });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : "Compare failed" },
      502
    );
  }
});

async function buildWalletScanReport(
  env: WorkerEnv,
  walletAddress: string,
  solBalance: number,
  holdings: Array<{ mint: string; uiAmount: number }>
): Promise<WalletScanReport> {
  const SOL_MINT = "So11111111111111111111111111111111111111112";
  const allMints = [SOL_MINT, ...holdings.map((h) => h.mint)];
  const metaMap = await fetchMultiTokens(env, allMints);

  const solMeta = metaMap.get(SOL_MINT);
  const solValueUsd =
    solMeta?.priceUsd !== null && solMeta?.priceUsd !== undefined
      ? solBalance * solMeta.priceUsd
      : null;

  const tokens: WalletTokenItem[] = holdings.map((h) => {
    const meta = metaMap.get(h.mint);
    const priceUsd = meta?.priceUsd ?? null;
    const valueUsd = priceUsd !== null ? h.uiAmount * priceUsd : null;
    const liquidityUsd = meta?.liquidityUsd ?? null;
    const volume24hUsd = meta?.volume24hUsd ?? null;

    let category: WalletTokenItem["category"] = "verified";
    let reason = "Liquid Solana market verified on Coingecko.";

    if (!meta || priceUsd === null || liquidityUsd === null || liquidityUsd < 5_000) {
      category = "spam_risk";
      reason =
        "Unindexed or near-zero liquidity. Treat unexpected airdrops as suspicious and never click embedded links.";
    } else if (liquidityUsd < 100_000 || (volume24hUsd ?? 0) < 1_000) {
      category = "caution";
      reason =
        "Thin liquidity or low trading volume. Check full ClearCheck report before swapping.";
    }

    return {
      address: h.mint,
      name: meta?.name ?? `Unknown (${h.mint.slice(0, 4)}...${h.mint.slice(-4)})`,
      symbol: meta?.symbol ?? "UNKNOWN",
      imageUrl: meta?.imageUrl ?? null,
      balance: h.uiAmount,
      priceUsd,
      valueUsd,
      liquidityUsd,
      volume24hUsd,
      category,
      reason,
    };
  });

  const orderRank = { verified: 0, caution: 1, spam_risk: 2 };
  tokens.sort((a, b) => {
    if (orderRank[a.category] !== orderRank[b.category]) {
      return orderRank[a.category] - orderRank[b.category];
    }
    return (b.valueUsd ?? 0) - (a.valueUsd ?? 0);
  });

  const totalTrackedValueUsd =
    (solValueUsd ?? 0) +
    tokens
      .filter((t) => t.category !== "spam_risk")
      .reduce((acc, t) => acc + (t.valueUsd ?? 0), 0);

  return {
    walletAddress,
    solBalance,
    solValueUsd,
    totalTrackedValueUsd,
    totalTokenAccounts: tokens.length,
    verifiedCount: tokens.filter((t) => t.category === "verified").length,
    cautionCount: tokens.filter((t) => t.category === "caution").length,
    spamRiskCount: tokens.filter((t) => t.category === "spam_risk").length,
    tokens,
    apiMode: getApiMode(env),
    scannedAt: new Date().toISOString(),
  };
}

app.get("/api/wallet/:address", async (c) => {
  const walletAddress = c.req.param("address").trim();
  if (!isValidSolanaAddress(walletAddress)) {
    return c.json({ error: "Invalid Solana wallet address." }, 400);
  }

  // Analyst/Pro mode: use CoinGecko's dedicated Solana wallet balances endpoint first
  const proData = await fetchWalletBalancesPro(c.env, walletAddress);
  if (proData && (proData.items.length > 0 || proData.solBalance > 0)) {
    const metaMap = await fetchMultiTokens(
      c.env,
      proData.items.map((i) => i.address)
    );

    const tokens: WalletTokenItem[] = proData.items.map((item) => {
      const meta = metaMap.get(item.address);
      const priceUsd = item.priceUsd ?? meta?.priceUsd ?? null;
      const valueUsd =
        item.valueUsd ?? (priceUsd !== null ? item.balance * priceUsd : null);
      const liquidityUsd = item.liquidityUsd ?? meta?.liquidityUsd ?? null;
      const volume24hUsd = meta?.volume24hUsd ?? null;

      let category: WalletTokenItem["category"] = "verified";
      let reason = "Liquid Solana market verified on Coingecko.";

      if (priceUsd === null || liquidityUsd === null || liquidityUsd < 5_000) {
        category = "spam_risk";
        reason =
          "Unindexed or near-zero liquidity. Treat unexpected airdrops as suspicious and never click embedded links.";
      } else if (liquidityUsd < 100_000 || (volume24hUsd !== null && volume24hUsd < 1_000)) {
        category = "caution";
        reason =
          "Thin liquidity or low trading volume. Check full ClearCheck report before swapping.";
      }

      return {
        address: item.address,
        name: meta?.name ?? item.name,
        symbol: meta?.symbol ?? item.symbol,
        imageUrl: meta?.imageUrl ?? null,
        balance: item.balance,
        priceUsd,
        valueUsd,
        liquidityUsd,
        volume24hUsd,
        category,
        reason,
      };
    });

    const orderRank = { verified: 0, caution: 1, spam_risk: 2 };
    tokens.sort((a, b) => {
      if (orderRank[a.category] !== orderRank[b.category]) {
        return orderRank[a.category] - orderRank[b.category];
      }
      return (b.valueUsd ?? 0) - (a.valueUsd ?? 0);
    });

    const totalTrackedValueUsd =
      (proData.solValueUsd ?? 0) +
      tokens
        .filter((t) => t.category !== "spam_risk")
        .reduce((acc, t) => acc + (t.valueUsd ?? 0), 0);

    const report: WalletScanReport = {
      walletAddress,
      solBalance: proData.solBalance,
      solValueUsd: proData.solValueUsd,
      totalTrackedValueUsd,
      totalTokenAccounts: tokens.length,
      verifiedCount: tokens.filter((t) => t.category === "verified").length,
      cautionCount: tokens.filter((t) => t.category === "caution").length,
      spamRiskCount: tokens.filter((t) => t.category === "spam_risk").length,
      tokens,
      apiMode: getApiMode(c.env),
      scannedAt: new Date().toISOString(),
    };
    return c.json(report);
  }

  // Public keyless fallback: Solana RPC + CoinGecko tokens/multi
  const { solBalance, holdings } = await fetchSolanaWalletAccounts(
    c.env,
    walletAddress
  );
  const report = await buildWalletScanReport(
    c.env,
    walletAddress,
    solBalance,
    holdings
  );

  return c.json(report);
});

app.post("/api/wallet/classify", async (c) => {
  const body = (await c.req.json().catch(() => null)) as {
    walletAddress?: string;
    solBalance?: number;
    holdings?: Array<{ mint: string; uiAmount: number }>;
  } | null;

  if (!body || !body.walletAddress || !isValidSolanaAddress(body.walletAddress)) {
    return c.json({ error: "Invalid wallet classification payload." }, 400);
  }

  const holdings = Array.isArray(body.holdings)
    ? body.holdings
        .filter(
          (h) =>
            h &&
            typeof h.mint === "string" &&
            isValidSolanaAddress(h.mint) &&
            typeof h.uiAmount === "number" &&
            h.uiAmount > 0
        )
        .slice(0, 60)
    : [];

  const report = await buildWalletScanReport(
    c.env,
    body.walletAddress.trim(),
    Number(body.solBalance ?? 0) || 0,
    holdings
  );
  return c.json(report);
});

// Official Solana Actions / Blinks discovery ruleset
app.options("/actions.json", () => new Response(null, { headers: SOLANA_ACTIONS_HEADERS }));
app.get("/actions.json", () => {
  return new Response(
    JSON.stringify({
      rules: [
        { pathPattern: "/token/*", apiPath: "/api/actions/check/*" },
        { pathPattern: "/api/actions/check/*", apiPath: "/api/actions/check/*" },
      ],
    }),
    {
      headers: {
        "Content-Type": "application/json",
        ...SOLANA_ACTIONS_HEADERS,
      },
    }
  );
});

// Solana Action / Blink GET metadata endpoint
app.options("/api/actions/check/:address", () => {
  return new Response(null, { headers: SOLANA_ACTIONS_HEADERS });
});

app.get("/api/actions/check/:address", async (c) => {
  const address = c.req.param("address").trim();
  const origin = new URL(c.req.url).origin;

  if (!isValidSolanaAddress(address)) {
    return new Response(
      JSON.stringify({ message: "Invalid Solana token mint address" }),
      {
        status: 400,
        headers: { "Content-Type": "application/json", ...SOLANA_ACTIONS_HEADERS },
      }
    );
  }

  try {
    const report = await runFullTokenCheck(c.env, address);
    const badge =
      report.verdict === "safe"
        ? "LOOKS SOLID"
        : report.verdict === "caution"
          ? "CAUTION"
          : "HIGH RISK";

    const payload = {
      type: "action",
      icon:
        report.imageUrl ||
        `${origin}/clearcheck-icon.svg`,
      title: `ClearCheck: ${report.symbol} (${badge}, ${report.score}/100)`,
      description: `${report.verdictSummary} Powered by Coingecko API & Solana Mainnet RPC.`,
      label: `Open ${report.symbol} Safety Sheet`,
      links: {
        actions: [
          {
            type: "external-link",
            label: `Inspect ${report.symbol} on ClearCheck`,
            href: `${origin}/api/actions/check/${address}`,
          },
        ],
      },
    };

    return new Response(JSON.stringify(payload), {
      headers: { "Content-Type": "application/json", ...SOLANA_ACTIONS_HEADERS },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({
        message: err instanceof Error ? err.message : "Failed to inspect token",
      }),
      {
        status: 404,
        headers: { "Content-Type": "application/json", ...SOLANA_ACTIONS_HEADERS },
      }
    );
  }
});

app.post("/api/actions/check/:address", (c) => {
  const address = c.req.param("address").trim();
  const origin = new URL(c.req.url).origin;
  return new Response(
    JSON.stringify({
      type: "external-link",
      externalLink: `${origin}/?token=${encodeURIComponent(address)}`,
    }),
    {
      headers: { "Content-Type": "application/json", ...SOLANA_ACTIONS_HEADERS },
    }
  );
});

// Serve static SPA assets on Cloudflare Workers
app.all("*", async (c) => {
  if (c.env.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.text("Not Found", 404);
});

export default app;
