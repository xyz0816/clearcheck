export type RiskLevel = "safe" | "caution" | "danger";

export type CheckStatus = "pass" | "warn" | "fail" | "unknown";

export interface SafetyCheckItem {
  id:
    | "mint_authority"
    | "freeze_authority"
    | "liquidity_depth"
    | "holder_concentration"
    | "order_flow"
    | "coingecko_trust";
  question: string;
  label: string;
  status: CheckStatus;
  headline: string;
  detail: string;
  valueText: string;
  source: "solana_rpc" | "coingecko" | "both";
}

export interface HolderDistribution {
  count: number | null;
  top10: number | null;
  rank11To20: number | null;
  rank21To40: number | null;
  rest: number | null;
  developerPct: number | null;
}

export interface OrderFlowSummary {
  sampleCount: number;
  buyCount: number;
  sellCount: number;
  buyVolumeUsd: number;
  sellVolumeUsd: number;
  buyRatioPct: number;
  uniqueBuyers: number;
  uniqueSellers: number;
  largestSellUsd: number;
  largestBuyUsd: number;
  windowMinutes: number | null;
}

export interface OhlcvPoint {
  ts: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface PoolSummary {
  address: string;
  name: string;
  dex: string;
  reserveUsd: number;
  volume24hUsd: number;
  priceChange24hPct: number | null;
  createdAt: string | null;
  ageHours: number | null;
  buys24h: number;
  sells24h: number;
}

export interface TokenSafetyReport {
  address: string;
  name: string;
  symbol: string;
  decimals: number;
  imageUrl: string | null;
  coingeckoCoinId: string | null;
  priceUsd: number | null;
  priceChange24hPct: number | null;
  marketCapUsd: number | null;
  fdvUsd: number | null;
  totalLiquidityUsd: number;
  volume24hUsd: number;
  verdict: RiskLevel;
  verdictTitle: string;
  verdictSummary: string;
  score: number;
  gtScore: number | null;
  gtScoreDetails: {
    pool: number;
    transaction: number;
    creation: number;
    info: number;
    holders: number;
  } | null;
  gtVerified: boolean;
  isTokenizedStock: boolean;
  categories: string[];
  mintAuthority: {
    revoked: boolean | null;
    address: string | null;
    verifiedOnChain: boolean;
  };
  freezeAuthority: {
    revoked: boolean | null;
    address: string | null;
    verifiedOnChain: boolean;
  };
  isHoneypot: string | null;
  holders: HolderDistribution;
  topPool: PoolSummary | null;
  poolsCount: number;
  orderFlow: OrderFlowSummary | null;
  ohlcv: OhlcvPoint[];
  checks: SafetyCheckItem[];
  links: {
    geckoTerminal: string;
    coingecko: string | null;
    solscan: string;
    jupiter: string;
    website: string | null;
    twitter: string | null;
  };
  apiMode: "analyst" | "public_onchain";
  checkedAt: string;
}

export interface SearchTokenHit {
  address: string;
  name: string;
  symbol: string;
  imageUrl: string | null;
  priceUsd: number | null;
  reserveUsd: number | null;
  volume24hUsd: number | null;
  priceChange24hPct: number | null;
  poolAddress: string;
  poolCreatedAt: string | null;
  dex: string | null;
}

export interface WalletTokenItem {
  address: string;
  name: string;
  symbol: string;
  imageUrl: string | null;
  balance: number;
  priceUsd: number | null;
  valueUsd: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  category: "verified" | "caution" | "spam_risk";
  reason: string;
}

export interface JupiterQuoteCheck {
  inputAmountUsd: number;
  outputAmount: number;
  effectivePriceUsd: number;
  coingeckoPriceUsd: number | null;
  gapVsCoingeckoPct: number | null;
  priceImpactPct: number;
  routeLabels: string[];
  status: "fair" | "wide" | "danger";
  guidance: string;
}

export interface WalletScanReport {
  walletAddress: string;
  solBalance: number;
  solValueUsd: number | null;
  totalTrackedValueUsd: number;
  totalTokenAccounts: number;
  verifiedCount: number;
  cautionCount: number;
  spamRiskCount: number;
  tokens: WalletTokenItem[];
  apiMode: "analyst" | "public_onchain";
  scannedAt: string;
}
