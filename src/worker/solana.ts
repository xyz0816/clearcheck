import type { WorkerEnv } from "./coingecko";

const FALLBACK_SOLANA_RPCS = [
  "https://api.mainnet.solana.com",
  "https://api.mainnet-beta.solana.com",
  "https://solana-rpc.publicnode.com",
];
const SPL_TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const SPL_TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

const rpcCache = new Map<string, { value: unknown; expiresAt: number }>();

export function isValidSolanaAddress(value: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value.trim());
}

async function rpcCall<T>(
  env: WorkerEnv,
  method: string,
  params: unknown[],
  ttlMs = 120_000
): Promise<T | null> {
  const cacheKey = `${method}:${JSON.stringify(params)}`;
  const cached = rpcCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.value as T;
  }

  const endpoints = Array.from(
    new Set(
      [env.SOLANA_RPC_URL?.trim(), ...FALLBACK_SOLANA_RPCS].filter(
        (v): v is string => Boolean(v)
      )
    )
  );

  for (const endpoint of endpoints) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 15_000);
        const res = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
          signal: controller.signal,
        });
        clearTimeout(timeout);
        if (res.status === 429 && attempt === 0) {
          await new Promise((r) => setTimeout(r, 700));
          continue;
        }
        if (!res.ok) break;
        const json = (await res.json()) as { result?: T; error?: unknown };
        if (json.error || json.result === undefined) break;
        rpcCache.set(cacheKey, { value: json.result, expiresAt: Date.now() + ttlMs });
        return json.result;
      } catch {
        break;
      }
    }
  }

  return null;
}

export interface OnChainMintResult {
  verified: boolean;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  decimals: number | null;
  supply: string | null;
}

export async function fetchOnChainMintInfo(
  env: WorkerEnv,
  mintAddress: string
): Promise<OnChainMintResult> {
  const result = await rpcCall<{
    value?: {
      data?: {
        parsed?: {
          type?: string;
          info?: {
            mintAuthority?: string | null;
            freezeAuthority?: string | null;
            decimals?: number;
            supply?: string;
          };
        };
      };
    } | null;
  }>(env, "getAccountInfo", [mintAddress, { encoding: "jsonParsed" }], 300_000);

  const info = result?.value?.data?.parsed?.info;
  if (!info) {
    return {
      verified: false,
      mintAuthority: null,
      freezeAuthority: null,
      decimals: null,
      supply: null,
    };
  }

  return {
    verified: true,
    mintAuthority: info.mintAuthority ?? null,
    freezeAuthority: info.freezeAuthority ?? null,
    decimals: typeof info.decimals === "number" ? info.decimals : null,
    supply: info.supply ?? null,
  };
}

export interface RawWalletHolding {
  mint: string;
  uiAmount: number;
}

export async function fetchSolanaWalletAccounts(
  env: WorkerEnv,
  walletAddress: string
): Promise<{ solBalance: number; holdings: RawWalletHolding[] }> {
  const balRes = await rpcCall<{ value?: number }>(
    env,
    "getBalance",
    [walletAddress],
    60_000
  );

  const splRes = await rpcCall<{
    value?: Array<{
      account?: {
        data?: {
          parsed?: {
            info?: {
              mint?: string;
              tokenAmount?: { uiAmount?: number | null };
            };
          };
        };
      };
    }>;
  }>(
    env,
    "getTokenAccountsByOwner",
    [walletAddress, { programId: SPL_TOKEN_PROGRAM }, { encoding: "jsonParsed" }],
    60_000
  );

  const spl22Res = await rpcCall<{
    value?: Array<{
      account?: {
        data?: {
          parsed?: {
            info?: {
              mint?: string;
              tokenAmount?: { uiAmount?: number | null };
            };
          };
        };
      };
    }>;
  }>(
    env,
    "getTokenAccountsByOwner",
    [
      walletAddress,
      { programId: SPL_TOKEN_2022_PROGRAM },
      { encoding: "jsonParsed" },
    ],
    60_000
  );

  const solBalance = (balRes?.value ?? 0) / 1_000_000_000;

  const aggregated = new Map<string, number>();
  for (const res of [splRes, spl22Res]) {
    for (const row of res?.value ?? []) {
      const info = row.account?.data?.parsed?.info;
      const mint = info?.mint;
      const amount = info?.tokenAmount?.uiAmount ?? 0;
      if (!mint || !amount || amount <= 0) continue;
      aggregated.set(mint, (aggregated.get(mint) ?? 0) + amount);
    }
  }

  const holdings: RawWalletHolding[] = Array.from(aggregated.entries()).map(
    ([mint, uiAmount]) => ({ mint, uiAmount })
  );

  return { solBalance, holdings };
}
