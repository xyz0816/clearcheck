import type { OhlcvPoint, OrderFlowSummary, PoolSummary, SearchTokenHit } from "../shared/types";

export interface WorkerEnv {
  COINGECKO_API_KEY?: string;
  SOLANA_RPC_URL?: string;
  ASSETS?: { fetch: (req: Request) => Promise<Response> };
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const memCache = new Map<string, CacheEntry<unknown>>();
const inflight = new Map<string, Promise<unknown>>();

function getCached<T>(key: string): T | null {
  const entry = memCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    memCache.delete(key);
    return null;
  }
  return entry.value as T;
}

function setCached<T>(key: string, value: T, ttlMs: number): T {
  if (memCache.size > 400) {
    const firstKey = memCache.keys().next().value;
    if (firstKey) memCache.delete(firstKey);
  }
  memCache.set(key, { value, expiresAt: Date.now() + ttlMs });
  return value;
}

export function getApiMode(env: WorkerEnv): "analyst" | "public_onchain" {
  return env.COINGECKO_API_KEY && env.COINGECKO_API_KEY.trim().length > 8
    ? "analyst"
    : "public_onchain";
}

async function cgOnchainFetch<T>(
  env: WorkerEnv,
  path: string,
  ttlMs = 180_000
): Promise<T> {
  const mode = getApiMode(env);
  const cacheKey = `${mode}:${path}`;
  const cached = getCached<T>(cacheKey);
  if (cached) return cached;

  const existing = inflight.get(cacheKey);
  if (existing) return existing as Promise<T>;

  const run = (async (): Promise<T> => {
    const headers: Record<string, string> = {
      Accept: "application/json",
      "User-Agent": "ClearCheck-Solana/1.0",
    };

    let res: Response;
    if (mode === "analyst" && env.COINGECKO_API_KEY) {
      const key = env.COINGECKO_API_KEY.trim();
      // Try Analyst / Pro endpoint first
      res = await fetch(`https://pro-api.coingecko.com/api/v3/onchain${path}`, {
        headers: { ...headers, "x-cg-pro-api-key": key },
      });
      // If key is a CoinGecko Demo key (CG-...), transparently try Demo onchain endpoint
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        res = await fetch(`https://api.coingecko.com/api/v3/onchain${path}`, {
          headers: { ...headers, "x-cg-demo-api-key": key },
        });
      }
      // Last-resort public fallback
      if (!res.ok && (res.status === 401 || res.status === 403 || res.status === 429)) {
        res = await fetch(`https://api.geckoterminal.com/api/v2${path}`, { headers });
      }
    } else {
      res = await fetch(`https://api.geckoterminal.com/api/v2${path}`, { headers });
      if (res.status === 429) {
        await new Promise((r) => setTimeout(r, 1500));
        res = await fetch(`https://api.geckoterminal.com/api/v2${path}`, { headers });
      }
    }

    if (res.status === 429) {
      throw new Error(
        "Coingecko public API rate limit reached. Wait 30 seconds or add a free hackathon COINGECKO_API_KEY in .env for 500 RPM."
      );
    }

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Coingecko API ${res.status}: ${text.slice(0, 180)}`);
    }

    const json = (await res.json()) as T;
    return setCached(cacheKey, json, ttlMs);
  })();

  inflight.set(cacheKey, run);
  try {
    return await run;
  } finally {
    inflight.delete(cacheKey);
  }
}

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export interface RawTokenPayload {
  data?: {
    id: string;
    attributes: {
      address: string;
      name: string;
      symbol: string;
      decimals?: number;
      image_url?: string | null;
      coingecko_coin_id?: string | null;
      price_usd?: string | null;
      fdv_usd?: string | null;
      market_cap_usd?: string | null;
      total_reserve_in_usd?: string | null;
      volume_usd?: { h24?: string | null };
    };
  };
  included?: Array<{
    id: string;
    type: string;
    attributes: {
      address: string;
      name: string;
      pool_created_at?: string | null;
      reserve_in_usd?: string | null;
      volume_usd?: { h24?: string | null };
      price_change_percentage?: { h24?: string | null };
      transactions?: {
        h24?: { buys?: number; sells?: number };
      };
    };
    relationships?: {
      dex?: { data?: { id?: string } };
    };
  }>;
}

export interface RawTokenInfoPayload {
  data?: {
    attributes: {
      address?: string;
      name?: string;
      symbol?: string;
      image_url?: string | null;
      coingecko_coin_id?: string | null;
      websites?: string[];
      twitter_handle?: string | null;
      telegram_handle?: string | null;
      discord_url?: string | null;
      description?: string | null;
      gt_score?: number | null;
      gt_score_details?: {
        pool?: number;
        transaction?: number;
        creation?: number;
        info?: number;
        holders?: number;
      } | null;
      gt_verified?: boolean;
      categories?: string[];
      holders?: {
        count?: number | null;
        distribution_percentage?: {
          top_10?: string | number | null;
          "11_20"?: string | number | null;
          "21_40"?: string | number | null;
          rest?: string | number | null;
        };
      } | null;
      mint_authority?: string | null;
      freeze_authority?: string | null;
      is_honeypot?: string | null;
      developer_holding_percentage?: string | number | null;
    };
  };
}

export async function fetchTokenWithPools(
  env: WorkerEnv,
  address: string
): Promise<RawTokenPayload> {
  return cgOnchainFetch<RawTokenPayload>(
    env,
    `/networks/solana/tokens/${encodeURIComponent(address)}?include=top_pools`,
    180_000
  );
}

export async function fetchTokenInfo(
  env: WorkerEnv,
  address: string
): Promise<RawTokenInfoPayload | null> {
  try {
    return await cgOnchainFetch<RawTokenInfoPayload>(
      env,
      `/networks/solana/tokens/${encodeURIComponent(address)}/info`,
      300_000
    );
  } catch {
    return null;
  }
}

export async function fetchPoolOhlcv(
  env: WorkerEnv,
  poolAddress: string
): Promise<OhlcvPoint[]> {
  try {
    const raw = await cgOnchainFetch<{
      data?: { attributes?: { ohlcv_list?: number[][] } };
    }>(
      env,
      `/networks/solana/pools/${encodeURIComponent(poolAddress)}/ohlcv/hour?aggregate=4&limit=42`,
      300_000
    );
    const rows = raw.data?.attributes?.ohlcv_list ?? [];
    return rows
      .map((r) => ({
        ts: r[0],
        open: r[1],
        high: r[2],
        low: r[3],
        close: r[4],
        volume: r[5],
      }))
      .sort((a, b) => a.ts - b.ts);
  } catch {
    return [];
  }
}

export async function fetchPoolOrderFlow(
  env: WorkerEnv,
  poolAddress: string
): Promise<OrderFlowSummary | null> {
  try {
    const raw = await cgOnchainFetch<{
      data?: Array<{
        attributes: {
          kind?: string;
          volume_in_usd?: string | null;
          tx_from_address?: string | null;
          block_timestamp?: string | null;
        };
      }>;
    }>(env, `/networks/solana/pools/${encodeURIComponent(poolAddress)}/trades`, 35_000);

    const list = (raw.data ?? []).slice(0, 120);
    if (list.length === 0) return null;

    let buyCount = 0;
    let sellCount = 0;
    let buyVolumeUsd = 0;
    let sellVolumeUsd = 0;
    let largestSellUsd = 0;
    let largestBuyUsd = 0;
    const buyers = new Set<string>();
    const sellers = new Set<string>();
    let minTs = Number.POSITIVE_INFINITY;
    let maxTs = 0;

    for (const item of list) {
      const a = item.attributes;
      const vol = num(a.volume_in_usd) ?? 0;
      const wallet = a.tx_from_address ?? "";
      if (a.block_timestamp) {
        const ts = Date.parse(a.block_timestamp);
        if (Number.isFinite(ts)) {
          if (ts < minTs) minTs = ts;
          if (ts > maxTs) maxTs = ts;
        }
      }
      if (a.kind === "buy") {
        buyCount += 1;
        buyVolumeUsd += vol;
        if (vol > largestBuyUsd) largestBuyUsd = vol;
        if (wallet) buyers.add(wallet);
      } else if (a.kind === "sell") {
        sellCount += 1;
        sellVolumeUsd += vol;
        if (vol > largestSellUsd) largestSellUsd = vol;
        if (wallet) sellers.add(wallet);
      }
    }

    const totalVol = buyVolumeUsd + sellVolumeUsd;
    const buyRatioPct =
      totalVol > 0
        ? Math.round((buyVolumeUsd / totalVol) * 1000) / 10
        : buyCount + sellCount > 0
          ? Math.round((buyCount / (buyCount + sellCount)) * 1000) / 10
          : 50;

    const windowMinutes =
      Number.isFinite(minTs) && maxTs > minTs
        ? Math.max(1, Math.round((maxTs - minTs) / 60_000))
        : null;

    return {
      sampleCount: list.length,
      buyCount,
      sellCount,
      buyVolumeUsd,
      sellVolumeUsd,
      buyRatioPct,
      uniqueBuyers: buyers.size,
      uniqueSellers: sellers.size,
      largestSellUsd,
      largestBuyUsd,
      windowMinutes,
    };
  } catch {
    return null;
  }
}

export function extractTopPools(payload: RawTokenPayload): PoolSummary[] {
  const included = payload.included ?? [];
  const pools = included
    .filter((item) => item.type === "pool")
    .map((item) => {
      const a = item.attributes;
      const createdAt = a.pool_created_at ?? null;
      const ageHours = createdAt
        ? Math.max(0, (Date.now() - Date.parse(createdAt)) / 3_600_000)
        : null;
      return {
        address: a.address,
        name: a.name,
        dex: item.relationships?.dex?.data?.id ?? "Solana DEX",
        reserveUsd: num(a.reserve_in_usd) ?? 0,
        volume24hUsd: num(a.volume_usd?.h24) ?? 0,
        priceChange24hPct: num(a.price_change_percentage?.h24),
        createdAt,
        ageHours: ageHours !== null && Number.isFinite(ageHours) ? ageHours : null,
        buys24h: a.transactions?.h24?.buys ?? 0,
        sells24h: a.transactions?.h24?.sells ?? 0,
      };
    })
    .sort((a, b) => b.reserveUsd - a.reserveUsd);
  return pools;
}

interface PoolFeedResponse {
  data?: Array<{
    attributes: {
      address: string;
      name: string;
      base_token_price_usd?: string | null;
      reserve_in_usd?: string | null;
      volume_usd?: { h24?: string | null };
      price_change_percentage?: { h24?: string | null };
      pool_created_at?: string | null;
    };
    relationships?: {
      base_token?: { data?: { id?: string } };
      dex?: { data?: { id?: string } };
    };
  }>;
  included?: Array<{
    id: string;
    type: string;
    attributes: {
      address: string;
      name: string;
      symbol: string;
      image_url?: string | null;
    };
  }>;
}

function decodeEntities(str: string): string {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

const NSFW_FEED_FILTER =
  /\b(p[=e3]nis|fuck|shit|porn|cock|dick|pussy|nigg|rape|hitler|nazi|cum|tits|slut|whore|bitch)\b/i;

function mapPoolsToTokenHits(
  raw: PoolFeedResponse,
  limit = 8,
  filterNsfw = false
): SearchTokenHit[] {
  const tokenMap = new Map<
    string,
    { address: string; name: string; symbol: string; imageUrl: string | null }
  >();
  for (const inc of raw.included ?? []) {
    if (inc.type === "token") {
      tokenMap.set(inc.id, {
        address: inc.attributes.address,
        name: decodeEntities(inc.attributes.name),
        symbol: decodeEntities(inc.attributes.symbol),
        imageUrl: inc.attributes.image_url ?? null,
      });
    }
  }

  const seen = new Set<string>();
  const hits: SearchTokenHit[] = [];

  for (const pool of raw.data ?? []) {
    const baseId = pool.relationships?.base_token?.data?.id;
    const token = baseId ? tokenMap.get(baseId) : undefined;
    const address =
      token?.address ?? (baseId?.startsWith("solana_") ? baseId.slice(7) : "");
    if (!address || seen.has(address)) continue;

    const fallbackSymbol = decodeEntities(
      pool.attributes.name.split("/")[0]?.trim() || "TOKEN"
    );
    const name = token?.name ?? fallbackSymbol;
    const symbol = token?.symbol ?? fallbackSymbol;

    if (filterNsfw && (NSFW_FEED_FILTER.test(name) || NSFW_FEED_FILTER.test(symbol))) {
      continue;
    }

    seen.add(address);

    hits.push({
      address,
      name,
      symbol,
      imageUrl: token?.imageUrl ?? null,
      priceUsd: num(pool.attributes.base_token_price_usd),
      reserveUsd: num(pool.attributes.reserve_in_usd),
      volume24hUsd: num(pool.attributes.volume_usd?.h24),
      priceChange24hPct: num(pool.attributes.price_change_percentage?.h24),
      poolAddress: pool.attributes.address,
      poolCreatedAt: pool.attributes.pool_created_at ?? null,
      dex: pool.relationships?.dex?.data?.id ?? null,
    });
    if (hits.length >= limit) break;
  }

  return hits;
}

export async function searchSolanaTokens(
  env: WorkerEnv,
  query: string
): Promise<SearchTokenHit[]> {
  const q = query.trim();
  if (!q) return [];
  const raw = await cgOnchainFetch<PoolFeedResponse>(
    env,
    `/search/pools?query=${encodeURIComponent(q)}&network=solana&include=base_token`,
    30_000
  );
  return mapPoolsToTokenHits(raw, 8);
}

export async function fetchSolanaLiveFeeds(env: WorkerEnv): Promise<{
  trending: SearchTokenHit[];
  newPools: SearchTokenHit[];
}> {
  const [trendingRaw, newPoolsRaw] = await Promise.all([
    cgOnchainFetch<PoolFeedResponse>(
      env,
      "/networks/solana/trending_pools?include=base_token&page=1",
      60_000
    ).catch(() => ({ data: [], included: [] })),
    cgOnchainFetch<PoolFeedResponse>(
      env,
      "/networks/solana/new_pools?include=base_token&page=1",
      60_000
    ).catch(() => ({ data: [], included: [] })),
  ]);

  return {
    trending: mapPoolsToTokenHits(trendingRaw, 6, true),
    newPools: mapPoolsToTokenHits(newPoolsRaw, 6, true),
  };
}

export interface MultiTokenMeta {
  address: string;
  name: string;
  symbol: string;
  imageUrl: string | null;
  priceUsd: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
}

export async function fetchMultiTokens(
  env: WorkerEnv,
  addresses: string[]
): Promise<Map<string, MultiTokenMeta>> {
  const map = new Map<string, MultiTokenMeta>();
  const unique = Array.from(new Set(addresses)).slice(0, 60);
  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += 30) {
    chunks.push(unique.slice(i, i + 30));
  }

  await Promise.all(
    chunks.map(async (chunk) => {
      try {
        const raw = await cgOnchainFetch<{
          data?: Array<{
            attributes: {
              address: string;
              name: string;
              symbol: string;
              image_url?: string | null;
              price_usd?: string | null;
              total_reserve_in_usd?: string | null;
              volume_usd?: { h24?: string | null };
            };
          }>;
        }>(
          env,
          `/networks/solana/tokens/multi/${chunk.map(encodeURIComponent).join(",")}`,
          45_000
        );

        for (const item of raw.data ?? []) {
          const a = item.attributes;
          map.set(a.address, {
            address: a.address,
            name: a.name,
            symbol: a.symbol,
            imageUrl: a.image_url ?? null,
            priceUsd: num(a.price_usd),
            liquidityUsd: num(a.total_reserve_in_usd),
            volume24hUsd: num(a.volume_usd?.h24),
          });
        }
      } catch {
        // Partial failure tolerated for unknown mints
      }
    })
  );

  return map;
}

export interface ProWalletBalanceItem {
  address: string;
  tokenType: string;
  name: string;
  symbol: string;
  balance: number;
  priceUsd: number | null;
  valueUsd: number | null;
  liquidityUsd: number | null;
}

export async function fetchWalletBalancesPro(
  env: WorkerEnv,
  walletAddress: string
): Promise<{ solBalance: number; solValueUsd: number | null; items: ProWalletBalanceItem[] } | null> {
  if (getApiMode(env) !== "analyst") return null;
  try {
    const raw = await cgOnchainFetch<{
      data?: {
        attributes?: {
          balances?: Array<{
            address?: string;
            token_type?: string;
            name?: string;
            symbol?: string;
            decimals?: number;
            balance?: string | null;
            balance_raw?: string | null;
            price_usd?: string | null;
            value_usd?: string | null;
            total_reserve_in_usd?: string | null;
          }>;
        };
      };
    }>(
      env,
      `/wallets/${encodeURIComponent(walletAddress)}/balances?networks=solana&per_page=50`,
      60_000
    );
    const balances = raw.data?.attributes?.balances ?? [];
    let solBalance = 0;
    let solValueUsd: number | null = null;
    const items: ProWalletBalanceItem[] = [];

    for (const b of balances) {
      const decimals = typeof b.decimals === "number" ? b.decimals : 0;
      const bal =
        b.balance !== null && b.balance !== undefined
          ? Number(b.balance)
          : b.balance_raw
            ? Number(b.balance_raw) / Math.pow(10, decimals)
            : 0;
      if (!Number.isFinite(bal) || bal <= 0) continue;

      if (b.token_type === "native") {
        solBalance = bal;
        solValueUsd = num(b.value_usd);
        continue;
      }

      if (!b.address || b.address.length < 32) continue;
      items.push({
        address: b.address,
        tokenType: b.token_type ?? "spl",
        name: decodeEntities(b.name || `Unknown (${b.address.slice(0, 4)}...${b.address.slice(-4)})`),
        symbol: decodeEntities(b.symbol || "UNKNOWN"),
        balance: bal,
        priceUsd: num(b.price_usd),
        valueUsd: num(b.value_usd),
        liquidityUsd: num(b.total_reserve_in_usd),
      });
    }

    return { solBalance, solValueUsd, items };
  } catch {
    return null;
  }
}
