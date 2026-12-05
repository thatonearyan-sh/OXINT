export type QueryMode = "smart" | "exact" | "raw";
export type KeyMode = "personal" | "app";

export interface SearchRequestBody {
  query: string | string[];
  limit?: number;
  lang?: string;
  mode?: QueryMode;
  keyMode?: KeyMode;
  bypassCache?: boolean;
  cliFreeOnly?: boolean;
}

export interface NormalizedDatabaseResult {
  database: string;
  infoLeak: string;
  count: number;
  records: Record<string, string>[];
}

export interface NormalizedQueryResult {
  query: string;
  effectiveQuery: string;
  totalDatabases: number;
  totalResults: number;
  upstreamPriceUsd: number;
  billedCostUsd: number;
  searchTimeSec: number;
  cached: boolean;
  empty: boolean;
  databases: NormalizedDatabaseResult[];
}

export interface SearchApiResponse {
  ok: true;
  count: number;
  results: NormalizedQueryResult[];
  totalCostUsd: number;
  totalTimeSec: number;
  cacheHits: number;
  keyMode: KeyMode;
  freeRequestsLeft?: number;
  appBalance?: number;
  remainingCreditsUsd?: number | null;
  dailyFreeRemaining?: number | null;
  dailyFreeLimit?: number | null;
}

export interface EstimateRequestBody {
  query: string | string[];
  limit?: number;
  mode?: QueryMode;
}

export interface EstimateItem {
  raw: string;
  effectiveQuery: string;
  wordCount: number;
  complexity: number;
  estimatedCostUsd: number;
  quotedCostUsd: number;
  potentialSavingsUsd: number;
}

export interface EstimateApiResponse {
  ok: true;
  count: number;
  limit: number;
  items: EstimateItem[];
  totalEstimatedCostUsd: number;
  totalPotentialSavingsUsd: number;
}
