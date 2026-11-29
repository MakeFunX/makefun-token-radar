// The token radar's model: one snapshot of the protocol universe in, one ranked board out.
//
// The board covers every protocol in the snapshot (all 758), in three lanes the dashboard
// separates: pre-token launches the radar exists to find, protocols whose token already
// trades (shown at the market's own value), and wrapped/staked/bridged products of tokens
// that already trade. Every watchlist slug is on the board; ranks run 1..N by implied value.
//
// Valuation blends two models read off the snapshot itself. The comp model values a
// pre-token protocol like a trading peer in its category, adjusted for its own seven-day
// growth and for how long it has run with no token:
//
//   comp(category) = clamp( median_cat, 0.05, 1.50 )
//                    medians of the winsorized [0.01, 5] mcap/TVL of trading peers
//   growthMult     = 1 + clamp(change_7d, -50, 100) / 100 x 0.6
//   maturityMult   = 0.65 + min(age_days, 1095) / 1095 x 0.35   (age unknown: 365)
//   compValue      = tvl_usd x comp x growthMult x maturityMult
//
// The fitted model regresses the log market-cap-to-TVL multiple on log TVL and seven-day
// growth over the same live peers, with a per-category offset shrunk by n / (n + 10).
// The point estimate is the geometric mean of the two, sqrt(compValue x fittedValue):
// holdout-tested at build time (leave-one-out for the comp, a deterministic 5-fold
// cross-validation for the regression, and the blend of their out-of-sample predictions),
// the blend beats the comp alone on median error, 75th-percentile error and sigma, and
// every pre-token row carries a range of implied value at plus/minus one holdout standard
// deviation of the blend itself; all three sigmas are stated in the panel. The
// dashboard's model panel states both models, the blend and all backtests, and recomputes
// each row in the page so the page and board.json visibly agree. No protocol name is ever
// special-cased: the same function scores every row.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** Which lane a board row sits in. */
export type Lane = 'pre-token' | 'live' | 'product';

/** The fitted model's constants and backtest, as the dashboard states them. */
export interface OddsReport {
  population: number;
  launched: number;
  base_rate: number;
  coefficients: { intercept: number; log_tvl: number; log_age: number; growth: number; log_chains: number; category_rate: number };
  cv_auc: number;
  cv_brier: number;
  base_brier: number;
  calibration: { bin: string; n: number; predicted: number; actual: number }[];
  ablation: { terms: string; cv_auc: number; cv_brier: number }[];
}

export interface FitReport {
  live_peers: number;
  coefficients: { intercept: number; log_tvl: number; growth: number };
  category_offsets: { category: string; peers: number; offset: number }[];
  r2_in_sample: number;
  cv_r2: number;
  cv_sigma_log10: number;
  cv_median_ape_pct: number;
  cv_p75_ape_pct: number;
  range_factor: number;
  comp_median_ape_pct: number;
  comp_p75_ape_pct: number;
  comp_sigma_log10: number;
  comp_range_factor: number;
  blend_median_ape_pct: number;
  blend_p75_ape_pct: number;
  blend_sigma_log10: number;
  blend_range_factor: number;
  scatter: { slug: string; actual_log10: number; predicted_log10: number }[];
  ablation_comp: { variant: string; median_ape_pct: number; p75_ape_pct: number }[];
  ablation_fitted: { variant: string; median_ape_pct: number; p75_ape_pct: number }[];
  ablation_blend: { variant: string; median_ape_pct: number; p75_ape_pct: number }[];
  odds: OddsReport;
}

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'hybrid-6';

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token' | 'live';
  lane: Lane;
  on_watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  implied_low_usd: number;
  implied_high_usd: number;
  model: {
    multiple: number;
    comp_multiple: number;
    comp_peers: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    fitted_multiple: number;
    log_tvl: number;
    log_age: number;
    growth_pct: number;
    category_offset: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  on_watchlist: boolean;
  lane: Lane;
  token_status: 'pre-token' | 'live';
  implied_value_usd: number;
  implied_low_usd: number;
  implied_high_usd: number;
  multiple: number;
  comp_multiple: number;
  comp_peers: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  fitted_multiple: number;
  category_offset: number;
  launch_odds: number | null;
  expected_value_usd: number | null;
  farm_steps: string[];
}

/** Everything the dashboard needs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  fit: FitReport;
  watchlist_size: number;
  board_size: number;
  lane_sizes: { 'pre-token': number; live: number; product: number };
  universe_size: number;
  checks: {
    watchlist_covered: string;
    ranked_by_implied_value: boolean;
    recompute_matches: string;
    farm_steps_ok: boolean;
  };
  rows: RadarRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The median of a non-empty list of finite numbers. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const round2 = (n: number): number => Math.round(n * 1e2) / 1e2;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories that are a wrapped, staked or bridged product of a token that already trades. */
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** A whole word wrapped, staked or staking in the name, in any case. */
const PRODUCT_WORD = /\b(wrapped|staked|staking)\b/i;

/** An exchange's name at the start of the protocol's name. */
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;

/** The lane a protocol sits in: trading, a product of a trading token, or a genuine pre-token launch. */
export function laneOf(p: SnapshotProtocol): Lane {
  if (!isPreToken(p)) return 'live';
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return 'product';
  if (VERSIONED.test(p.name) || PRODUCT_WORD.test(p.name) || EXCHANGE_PREFIX.test(p.name)) return 'product';
  return 'pre-token';
}

/** The regression features of one protocol, in coefficient order after the intercept. */
function features(p: SnapshotProtocol, asOf: string): { x: number[]; age: number | null; growthPct: number } {
  const age = ageDays(asOf, p.listed_at);
  const growthPct = Math.min(100, Math.max(-50, finite(p.change_7d, 0)));
  const x = [
    1,
    Math.log10(Math.max(p.tvl_usd, 1)),
    Math.log10((age ?? 365) + 30),
    growthPct / 100,
    Math.log10(Math.max(p.chains.length, 1)),
  ];
  return { x, age, growthPct };
}

/** Ordinary least squares by normal equations with a whisper of ridge, solved by Gauss-Jordan. */
function ols(X: number[][], y: number[]): number[] {
  const n = X[0]!.length;
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < n; i++) {
    A.push([]);
    let bi = 0;
    for (let j = 0; j < n; j++) {
      let s = i === j ? 1e-6 : 0;
      for (let k = 0; k < X.length; k++) s += X[k]![i]! * X[k]![j]!;
      A[i]!.push(s);
    }
    for (let k = 0; k < X.length; k++) bi += X[k]![i]! * y[k]!;
    b.push(bi);
  }
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[piv]![c]!)) piv = r;
    const tmp = M[c]!;
    M[c] = M[piv]!;
    M[piv] = tmp;
    for (let r = 0; r < n; r++) {
      if (r === c || M[c]![c] === 0) continue;
      const f = M[r]![c]! / M[c]![c]!;
      for (let cc = c; cc <= n; cc++) M[r]![cc] = M[r]![cc]! - f * M[c]![cc]!;
    }
  }
  return M.map((row, i) => row[n]! / row[i]!);
}

/** A deterministic fold for cross-validation: FNV-1a of the slug, five ways. */
function foldOf(slug: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < slug.length; i++) {
    h ^= slug.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h % 5;
}

/** Shrunk per-category residual offsets from a fitted set: the category's mean residual
 *  times n / (n + shrinkK). Shipped shrinkK is 10: held-out ablation (fitModel) shows the
 *  stronger shrinkage beats n / (n + 3) on 75th-percentile error and sigma. */
function categoryOffsets(
  peers: { p: SnapshotProtocol; resid: number }[],
  shrinkK = 10,
): Map<string, { peers: number; offset: number }> {
  const byCat = new Map<string, number[]>();
  for (const { p, resid } of peers) {
    const key = p.category ?? 'Uncategorised';
    const list = byCat.get(key) ?? [];
    list.push(resid);
    byCat.set(key, list);
  }
  const out = new Map<string, { peers: number; offset: number }>();
  for (const [cat, list] of byCat) {
    const mean = list.reduce((a, b) => a + b, 0) / list.length;
    out.set(cat, { peers: list.length, offset: round4(mean * (list.length / (list.length + shrinkK))) });
  }
  return out;
}

/** The comparable-comp cross-check: per-category median mcap/TVL of trading peers, shrunk and clamped. */
function buildComps(snapshot: Snapshot): Map<string, { peers: number; multiple: number }> {
  const byCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const ratio = Math.min(5, Math.max(0.01, p.mcap_usd / p.tvl_usd));
    if (!Number.isFinite(ratio) || ratio <= 0) continue;
    const key = p.category ?? 'Uncategorised';
    const list = byCategory.get(key) ?? [];
    list.push(ratio);
    byCategory.set(key, list);
    all.push(ratio);
  }
  const globalMedian = all.length > 0 ? median(all) : 0.2;
  const comps = new Map<string, { peers: number; multiple: number }>();
  const categories = new Set<string>();
  for (const p of snapshot.protocols) categories.add(p.category ?? 'Uncategorised');
  for (const category of categories) {
    const peers = byCategory.get(category) ?? [];
    const raw = peers.length > 0 ? median(peers) : null;
    // No shrinkage toward the global median: leave-one-out ablation (fitModel) shows the raw
    // category median beats the shrunk one on held-out peers, so the term was dropped.
    const multiple = raw === null ? globalMedian : raw;
    comps.set(category, { peers: peers.length, multiple: round4(Math.min(1.5, Math.max(0.05, multiple))) });
  }
  return comps;
}

/** The comp model's growth adjustment: 1 + clamped 7-day growth x 0.6. */
function growthMultiplier(growthPct: number): number {
  return round4(1 + (growthPct / 100) * 0.6);
}

/** The comp model's maturity adjustment: 0.65 rising to 1.0 over three years with no token. */
function maturityMultiplier(age: number | null): number {
  return round4(0.65 + (Math.min(age ?? 365, 1095) / 1095) * 0.35);
}

/** Leave-one-out comp predictions for the live peers: each peer valued from the others. */
function compLeaveOneOut(
  snapshot: Snapshot,
  live: SnapshotProtocol[],
  opts: { growth?: boolean; maturity?: boolean; shrink?: boolean } = {},
): number[] {
  const ratios = live.map((p) => Math.min(5, Math.max(0.01, p.mcap_usd! / p.tvl_usd)));
  return live.map((p, i) => {
    const others = ratios.filter((_, j) => j !== i);
    const globalMedian = others.length > 0 ? median(others) : 0.2;
    const catOthers = live
      .map((q, j) => ({ q, r: ratios[j]! }))
      .filter(({ q }, j) => j !== i && (q.category ?? 'Uncategorised') === (p.category ?? 'Uncategorised'))
      .map(({ r }) => r);
    const raw = catOthers.length > 0 ? median(catOthers) : null;
    const base =
      raw === null ? globalMedian : opts.shrink ? (catOthers.length * raw + 4 * globalMedian) / (catOthers.length + 4) : raw;
    const comp = Math.min(1.5, Math.max(0.05, base));
    const { age, growthPct } = features(p, snapshot.as_of);
    let pred = p.tvl_usd * comp;
    if (opts.growth !== false) pred *= growthMultiplier(growthPct);
    if (opts.maturity !== false) pred *= maturityMultiplier(age);
    return pred;
  });
}

/** Median and 75th-percentile absolute percentage error of predictions against the live peers. */
function apeStats(live: SnapshotProtocol[], pred: number[]): { median: number; p75: number } {
  const apes = live.map((p, i) => Math.abs(pred[i]! - p.mcap_usd!) / p.mcap_usd!).sort((a, b) => a - b);
  return {
    median: apes.length > 0 ? apes[Math.floor(apes.length / 2)]! * 100 : 0,
    p75: apes.length > 0 ? apes[Math.min(apes.length - 1, Math.floor(0.75 * apes.length))]! * 100 : 0,
  };
}

interface FittedModel {
  beta: number[];
  offsets: Map<string, { peers: number; offset: number }>;
  report: FitReport;
  oddsOf: (p: SnapshotProtocol) => number | null;
}

/** The fitted cross-check's kept terms (columns of features().x): intercept, log TVL, growth.
 *  Log age and log chain count were dropped: held-out ablation showed each worsens the
 *  cross-validated median error (see report.ablation_fitted). */
const FIT_COLS = [0, 1, 3];

/** Launch-odds model: logistic regression for "has a trading token" over the non-product
 *  protocols, from the snapshot's own figures (log TVL, log age, 7-day growth, log chain
 *  count, and the category's shrunk launch rate). Held out by the same five folds, with the
 *  category rate computed from training folds only; deterministic gradient descent. */
function fitOdds(snapshot: Snapshot): { report: OddsReport; oddsOf: (p: SnapshotProtocol) => number | null } {
  const pop = snapshot.protocols.filter((p) => laneOf(p) !== 'product');
  const yOf = (p: SnapshotProtocol): number => (p.mcap_usd !== null && p.mcap_usd > 0 ? 1 : 0);
  const baseRate = pop.reduce((a, p) => a + yOf(p), 0) / Math.max(pop.length, 1);
  const catRates = (subset: SnapshotProtocol[]): Map<string, number> => {
    const n = new Map<string, number>();
    const s = new Map<string, number>();
    for (const p of subset) {
      const c = p.category ?? 'Uncategorised';
      n.set(c, (n.get(c) ?? 0) + 1);
      s.set(c, (s.get(c) ?? 0) + yOf(p));
    }
    const out = new Map<string, number>();
    for (const [c, cnt] of n) out.set(c, ((s.get(c) ?? 0) + 8 * baseRate) / (cnt + 8));
    return out;
  };
  const rawX = (p: SnapshotProtocol, rates: Map<string, number>): number[] => {
    const { x } = features(p, snapshot.as_of);
    return [1, x[1]!, x[2]!, x[3]!, x[4]!, rates.get(p.category ?? 'Uncategorised') ?? baseRate];
  };
  const fitLogreg = (X: number[][], Y: number[]): { w: number[]; mu: number[]; sd: number[] } => {
    const d = X[0]!.length;
    const n = X.length;
    const mu = new Array<number>(d).fill(0);
    const sd = new Array<number>(d).fill(1);
    for (let j = 1; j < d; j++) {
      mu[j] = X.reduce((a, r) => a + r[j]!, 0) / n;
      const v = X.reduce((a, r) => a + (r[j]! - mu[j]!) ** 2, 0) / n;
      sd[j] = Math.sqrt(v) || 1;
    }
    const Z = X.map((r) => r.map((v, j) => (j === 0 ? v : (v - mu[j]!) / sd[j]!)));
    const w = new Array<number>(d).fill(0);
    const ITERS = 2000;
    const LR = 0.5;
    const L2 = 0.05;
    for (let it = 0; it < ITERS; it++) {
      const grad = new Array<number>(d).fill(0);
      for (let i = 0; i < n; i++) {
        let z = 0;
        for (let j = 0; j < d; j++) z += w[j]! * Z[i]![j]!;
        const pr = 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
        const e = pr - Y[i]!;
        for (let j = 0; j < d; j++) grad[j]! += e * Z[i]![j]!;
      }
      for (let j = 0; j < d; j++) w[j]! -= LR * (grad[j]! / n + (j > 0 ? L2 * w[j]! : 0));
    }
    return { w, mu, sd };
  };
  const predict = (m: { w: number[]; mu: number[]; sd: number[] }, x: number[]): number => {
    let z = m.w[0]!;
    for (let j = 1; j < x.length; j++) z += (m.w[j]! * (x[j]! - m.mu[j]!)) / m.sd[j]!;
    return 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
  };
  const aucBrier = (pred: Map<string, number>): { auc: number; brier: number } => {
    const rows = pop.map((p) => ({ y: yOf(p), pr: pred.get(p.slug) ?? baseRate }));
    const brier = rows.reduce((a, r) => a + (r.pr - r.y) ** 2, 0) / Math.max(rows.length, 1);
    const sorted = [...rows].sort((a, b) => a.pr - b.pr);
    const pos = rows.filter((r) => r.y === 1).length;
    const neg = rows.length - pos;
    let rankSum = 0;
    let i = 0;
    while (i < sorted.length) {
      let j = i;
      while (j < sorted.length && sorted[j]!.pr === sorted[i]!.pr) j++;
      const avg = (i + 1 + j) / 2;
      for (let k = i; k < j; k++) if (sorted[k]!.y === 1) rankSum += avg;
      i = j;
    }
    const auc = pos > 0 && neg > 0 ? (rankSum - (pos * (pos + 1)) / 2) / (pos * neg) : 0;
    return { auc, brier };
  };
  const cvPredFor = (cols: number[]): Map<string, number> => {
    const pred = new Map<string, number>();
    for (let f = 0; f < 5; f++) {
      const train = pop.filter((p) => foldOf(p.slug) !== f);
      const test = pop.filter((p) => foldOf(p.slug) === f);
      if (train.length === 0 || test.length === 0) continue;
      const rates = catRates(train);
      const pick = (p: SnapshotProtocol): number[] => {
        const r = rawX(p, rates);
        return cols.map((c) => r[c]!);
      };
      const m = fitLogreg(train.map(pick), train.map(yOf));
      for (const p of test) pred.set(p.slug, predict(m, pick(p)));
    }
    return pred;
  };
  // Shipped odds terms: intercept, log age, growth, log chain count, category rate. Log TVL
  // was dropped: held-out ablation showed it worsens both AUC and Brier (see report.ablation).
  const ALL = [0, 2, 3, 4, 5];
  const oof = cvPredFor(ALL);
  const main = aucBrier(oof);
  const baseBrier = pop.reduce((a, p) => a + (baseRate - yOf(p)) ** 2, 0) / Math.max(pop.length, 1);
  const calibration: OddsReport['calibration'] = [];
  for (let b = 0; b < 10; b++) {
    const inBin = pop.filter((p) => {
      const pr = oof.get(p.slug) ?? baseRate;
      return pr >= b / 10 && (b === 9 ? pr <= 1 : pr < (b + 1) / 10);
    });
    if (inBin.length === 0) continue;
    calibration.push({
      bin: `${(b / 10).toFixed(1)}-${((b + 1) / 10).toFixed(1)}`,
      n: inBin.length,
      predicted: round4(inBin.reduce((a, p) => a + (oof.get(p.slug) ?? baseRate), 0) / inBin.length),
      actual: round4(inBin.reduce((a, p) => a + yOf(p), 0) / inBin.length),
    });
  }
  const ablation = (
    [
      ['shipped (age + growth + chains + category rate)', ALL],
      ['all terms incl. log TVL', [0, 1, 2, 3, 4, 5]],
      ['category rate + age', [0, 2, 5]],
      ['age only', [0, 2]],
      ['category rate only', [0, 5]],
      ['no growth', [0, 2, 4, 5]],
      ['no chain count', [0, 2, 3, 5]],
    ] as [string, number[]][]
  ).map(([terms, cols]) => {
    const st = cols === ALL ? main : aucBrier(cvPredFor(cols));
    return { terms, cv_auc: round4(st.auc), cv_brier: round4(st.brier) };
  });
  const fullRates = catRates(pop);
  const pickAll = (p: SnapshotProtocol): number[] => {
    const r = rawX(p, fullRates);
    return ALL.map((c) => r[c]!);
  };
  const full = fitLogreg(pop.map(pickAll), pop.map(yOf));
  const rawCoef = full.w.map((wj, j) =>
    j === 0 ? wj - full.w.reduce((a, wk, k) => (k === 0 ? a : a + (wk * full.mu[k]!) / full.sd[k]!), 0) : wj / full.sd[j]!,
  );
  // rawCoef is over ALL's columns [intercept, log_age, growth, log_chains, category_rate].
  const report: OddsReport = {
    population: pop.length,
    launched: pop.reduce((a, p) => a + yOf(p), 0),
    base_rate: round4(baseRate),
    coefficients: {
      intercept: round4(rawCoef[0]!),
      log_tvl: 0,
      log_age: round4(rawCoef[1]!),
      growth: round4(rawCoef[2]!),
      log_chains: round4(rawCoef[3]!),
      category_rate: round4(rawCoef[4]!),
    },
    cv_auc: round4(main.auc),
    cv_brier: round4(main.brier),
    base_brier: round4(baseBrier),
    calibration,
    ablation,
  };
  const oddsOf = (p: SnapshotProtocol): number | null => {
    if (laneOf(p) === 'product') return null;
    if (yOf(p) === 1) return 1;
    return round4(predict(full, pickAll(p)));
  };
  return { report, oddsOf };
}

/** Fit the model on the snapshot's live-token protocols and holdout-test it. */
function fitModel(snapshot: Snapshot): FittedModel {
  const live = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const X5 = live.map((p) => features(p, snapshot.as_of).x);
  const X = X5.map((row) => FIT_COLS.map((c) => row[c]!));
  const y = live.map((p) => Math.log10(Math.min(5, Math.max(0.01, p.mcap_usd! / p.tvl_usd))));
  // Coefficients and offsets are rounded to 4 decimals before any prediction uses them,
  // so the dashboard's in-page recompute (which reads the rounded, stated values) agrees
  // with board.json to the dollar.
  const beta = ols(X, y).map(round4);
  const dot = (row: number[], b: number[]): number => row.reduce((a, v, i) => a + v * b[i]!, 0);
  const inPred = X.map((row) => dot(row, beta));
  const resid = y.map((v, i) => v - inPred[i]!);
  const offsets = categoryOffsets(live.map((p, i) => ({ p, resid: resid[i]! })));
  const yMean = y.reduce((a, b) => a + b, 0) / y.length;
  const ssTot = y.reduce((a, v) => a + (v - yMean) ** 2, 0);
  const fullPred = live.map((p, i) => inPred[i]! + (offsets.get(p.category ?? 'Uncategorised')?.offset ?? 0));
  const ssRes = y.reduce((a, v, i) => a + (v - fullPred[i]!) ** 2, 0);

  // 5-fold cross-validation: fit on four folds, predict the fifth, offsets from the training folds.
  const cvPredFor = (cols: number[], useOffsets: boolean, shrinkK = 10): number[] => {
    const Xc = X5.map((row) => cols.map((c) => row[c]!));
    const pred = new Array<number>(live.length).fill(0);
    for (let f = 0; f < 5; f++) {
      const tr: number[] = [];
      const te: number[] = [];
      live.forEach((p, i) => (foldOf(p.slug) === f ? te : tr).push(i));
      if (tr.length === 0 || te.length === 0) continue;
      const b = ols(tr.map((i) => Xc[i]!), tr.map((i) => y[i]!));
      const offs = useOffsets
        ? categoryOffsets(tr.map((i) => ({ p: live[i]!, resid: y[i]! - dot(Xc[i]!, b) })), shrinkK)
        : new Map<string, { peers: number; offset: number }>();
      for (const i of te) {
        pred[i] = dot(Xc[i]!, b) + (offs.get(live[i]!.category ?? 'Uncategorised')?.offset ?? 0);
      }
    }
    return pred;
  };
  const cvPred = cvPredFor(FIT_COLS, true);
  const cvResid = y.map((v, i) => v - cvPred[i]!);
  const ssCv = cvResid.reduce((a, r) => a + r * r, 0);
  const sigma = Math.sqrt(ssCv / Math.max(live.length, 1));
  const apes = live
    .map((p, i) => Math.abs(p.tvl_usd * 10 ** cvPred[i]! - p.mcap_usd!) / p.mcap_usd!)
    .sort((a, b) => a - b);
  const apeAt = (q: number): number => apes[Math.min(apes.length - 1, Math.floor(q * apes.length))]! * 100;

  // The comp model's own leave-one-out error: each peer is predicted from its category's
  // other peers (and the global median of the rest), so the stated error and the range
  // factor are honest holdout figures for the model that produces the point estimates.
  const compPred = compLeaveOneOut(snapshot, live);
  const compApes = live
    .map((p, i) => Math.abs(compPred[i]! - p.mcap_usd!) / p.mcap_usd!)
    .sort((a, b) => a - b);
  const compMedianApe = compApes.length > 0 ? compApes[Math.floor(compApes.length / 2)]! * 100 : 0;
  const compP75Ape = compApes.length > 0 ? compApes[Math.min(compApes.length - 1, Math.floor(0.75 * compApes.length))]! * 100 : 0;
  const compLogResid = live.map((p, i) => Math.log10(p.mcap_usd!) - Math.log10(Math.max(compPred[i]!, 1)));
  const compSigma = Math.sqrt(compLogResid.reduce((a, r) => a + r * r, 0) / Math.max(live.length, 1));

  // The blend's own holdout error: the geometric mean of the comp's leave-one-out value
  // and the fitted model's cross-validated value, both out-of-sample for every peer. Its
  // sigma (against the same winsorized log multiple the fitted model is scored on) sets
  // the stated ranges, so the range belongs to the model that produces the point estimate.
  const blendPredFor = (w: number): number[] =>
    live.map((p, i) => 10 ** (w * Math.log10(Math.max(compPred[i]!, 1)) + (1 - w) * Math.log10(Math.max(p.tvl_usd * 10 ** cvPred[i]!, 1))));
  const blendPred = blendPredFor(0.5);
  const blendApes = live
    .map((p, i) => Math.abs(blendPred[i]! - p.mcap_usd!) / p.mcap_usd!)
    .sort((a, b) => a - b);
  const blendMedianApe = blendApes.length > 0 ? blendApes[Math.floor(blendApes.length / 2)]! * 100 : 0;
  const blendP75Ape = blendApes.length > 0 ? blendApes[Math.min(blendApes.length - 1, Math.floor(0.75 * blendApes.length))]! * 100 : 0;
  const blendLogResid = live.map((p, i) => y[i]! - Math.log10(Math.max(blendPred[i]! / Math.max(p.tvl_usd, 1), 1e-9)));
  const blendSigma = Math.sqrt(blendLogResid.reduce((a, r) => a + r * r, 0) / Math.max(live.length, 1));

  // Term ablation, both models: every term above was kept only because dropping it worsens
  // the held-out median error; the tables state each variant's holdout figures.
  const fittedAblation = (
    [
      ['shipped (log TVL + growth + offsets n/(n+10))', FIT_COLS, true, 10],
      ['offsets shrunk n/(n+3)', FIT_COLS, true, 3],
      ['+ log age', [0, 1, 2, 3], true, 10],
      ['+ log chain count', [0, 1, 3, 4], true, 10],
      ['no category offsets', FIT_COLS, false, 10],
      ['drop log TVL', [0, 3], true, 10],
      ['drop growth', [0, 1], true, 10],
    ] as [string, number[], boolean, number][]
  ).map(([variant, cols, useOff, shrinkK]) => {
    const pred = cols === FIT_COLS && useOff && shrinkK === 10 ? cvPred : cvPredFor(cols, useOff, shrinkK);
    const st = apeStats(live, live.map((p, i) => p.tvl_usd * 10 ** pred[i]!));
    return { variant, median_ape_pct: round2(st.median), p75_ape_pct: round2(st.p75) };
  });
  const blendAblation = (
    [
      ['shipped blend (50% comp / 50% fitted)', 0.5],
      ['comp only', 1],
      ['fitted only', 0],
      ['60% comp / 40% fitted', 0.6],
      ['40% comp / 60% fitted', 0.4],
    ] as [string, number][]
  ).map(([variant, w]) => {
    const st = apeStats(live, w === 0.5 ? blendPred : blendPredFor(w));
    return { variant, median_ape_pct: round2(st.median), p75_ape_pct: round2(st.p75) };
  });
  const compAblation = (
    [
      ['shipped (raw median + growth + maturity)', {}],
      ['with shrinkage to global median', { shrink: true }],
      ['no growth adjustment', { growth: false }],
      ['no maturity adjustment', { maturity: false }],
      ['neither adjustment', { growth: false, maturity: false }],
    ] as [string, { growth?: boolean; maturity?: boolean; shrink?: boolean }][]
  ).map(([variant, opts]) => {
    const st = apeStats(live, compLeaveOneOut(snapshot, live, opts));
    return { variant, median_ape_pct: round2(st.median), p75_ape_pct: round2(st.p75) };
  });

  const odds = fitOdds(snapshot);

  const report: FitReport = {
    live_peers: live.length,
    coefficients: {
      intercept: round4(beta[0]!),
      log_tvl: round4(beta[1]!),
      growth: round4(beta[2]!),
    },
    category_offsets: [...offsets.entries()]
      .map(([category, v]) => ({ category, peers: v.peers, offset: round4(v.offset) }))
      .sort((a, b) => b.peers - a.peers || (a.category < b.category ? -1 : 1)),
    r2_in_sample: round4(1 - ssRes / ssTot),
    cv_r2: round4(1 - ssCv / ssTot),
    cv_sigma_log10: round4(sigma),
    cv_median_ape_pct: round2(apeAt(0.5)),
    cv_p75_ape_pct: round2(apeAt(0.75)),
    // Ranges are the shipped point estimate's own holdout sigma: the blend's.
    range_factor: round2(10 ** blendSigma),
    comp_median_ape_pct: round2(compMedianApe),
    comp_p75_ape_pct: round2(compP75Ape),
    comp_sigma_log10: round4(compSigma),
    comp_range_factor: round2(10 ** compSigma),
    blend_median_ape_pct: round2(blendMedianApe),
    blend_p75_ape_pct: round2(blendP75Ape),
    blend_sigma_log10: round4(blendSigma),
    blend_range_factor: round2(10 ** blendSigma),
    scatter: live.map((p, i) => ({
      slug: p.slug,
      actual_log10: round4(Math.log10(p.mcap_usd!)),
      predicted_log10: round4(Math.log10(p.tvl_usd) + fullPred[i]!),
    })),
    ablation_comp: compAblation,
    ablation_fitted: fittedAblation,
    ablation_blend: blendAblation,
    odds: odds.report,
  };
  return { beta, offsets, report, oddsOf: odds.oddsOf };
}

/** One protocol's implied value, range and model detail: the blend of the comp estimate and the fit. */
function valueProtocol(
  p: SnapshotProtocol,
  snapshot: Snapshot,
  fit: FittedModel,
  comps: Map<string, { peers: number; multiple: number }>,
): { implied: number; low: number; high: number; multiple: number; fittedMultiple: number; growthMult: number; maturityMult: number; age: number | null; growthPct: number; offset: number; comp: { peers: number; multiple: number } } {
  const { x, age, growthPct } = features(p, snapshot.as_of);
  const comp = comps.get(p.category ?? 'Uncategorised')!;
  const offset = fit.offsets.get(p.category ?? 'Uncategorised')?.offset ?? 0;
  const growthMult = growthMultiplier(growthPct);
  const maturityMult = maturityMultiplier(age);
  const logMult = FIT_COLS.reduce((a, c, i) => a + x[c]! * fit.beta[i]!, 0) + offset;
  const fittedMultiple = round4(Math.min(5, Math.max(0.01, 10 ** logMult)));
  if (!isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0) {
    const mcap = Math.round(p.mcap_usd);
    return { implied: mcap, low: mcap, high: mcap, multiple: round4(mcap / Math.max(p.tvl_usd, 1)), fittedMultiple, growthMult, maturityMult, age, growthPct, offset: round4(offset), comp };
  }
  // The point estimate is the geometric mean of the comp value and the fitted value,
  // computed from the same rounded, stated multiples the dashboard recomputes from, so
  // the page and board.json agree to the dollar. Holdout (fitModel): the blend beats
  // the comp alone on median error, 75th-percentile error and sigma.
  const compValue = p.tvl_usd * comp.multiple * growthMult * maturityMult;
  const fittedValue = p.tvl_usd * fittedMultiple;
  const implied = Math.max(1, Math.round(Math.sqrt(compValue * fittedValue)));
  const multiple = Math.sqrt(comp.multiple * growthMult * maturityMult * fittedMultiple);
  // The range uses the blend's own holdout sigma, so it belongs to the shipped estimate;
  // the panel states all three models' sigmas.
  const factor = 10 ** fit.report.blend_sigma_log10;
  const low = Math.max(1, Math.round(implied / factor));
  const high = Math.min(100_000_000_000_000, Math.round(implied * factor));
  return { implied, low, high, multiple: round4(multiple), fittedMultiple, growthMult, maturityMult, age, growthPct, offset: round4(offset), comp };
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** A rough fee tier for a chain, cheapest first: the chain a farm plan should use. */
function gasTier(chain: string): number {
  const c = chain.toLowerCase();
  if (c.includes('solana')) return 0;
  if (c.includes('ethereum') && !c.includes('arbitrum') && !c.includes('optimism') && !c.includes('base')) return 3;
  if (c.includes('bitcoin')) return 2;
  return 1;
}

/** The cheapest chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  if (p.chains.length === 0) return 'its main chain';
  let best = p.chains[0]!;
  for (const c of p.chains) if (gasTier(c) < gasTier(best)) best = c;
  return best;
}

/** A typical gas cost for one transaction on a chain, as a labelled estimate. */
function gasFor(chain: string): string {
  const c = chain.toLowerCase();
  if (c.includes('ethereum') && !c.includes('arbitrum') && !c.includes('optimism') && !c.includes('base')) return 'about $4-12 of gas';
  if (c.includes('solana')) return 'under $0.10 of fees';
  if (c.includes('bitcoin')) return 'about $2-8 of fees';
  return 'about $0.05-1 of gas';
}

/** How much capital one farm position needs, sized as a share of the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): { capital: number; shareText: string } {
  const raw = p.tvl_usd * 0.00005;
  const capital = Math.min(1000, Math.max(25, Math.round(raw / 25) * 25));
  const share = p.tvl_usd > 0 ? (capital / p.tvl_usd) * 100 : 0;
  return { capital, shareText: share >= 0.001 ? `${share.toFixed(3)}%` : 'under 0.001%' };
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's farming actions: the opening position, then the recurring action that keeps the wallet active. */
function actionsFor(p: SnapshotProtocol, capital: number, chain: string): { open: string; weekly: string } {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) {
    return {
      open: `Supply $${capital} of USDC to ${name} on ${chain}, then borrow a small amount against it and repay it the same day so the wallet shows both sides of the market.`,
      weekly: `Each week, add or withdraw a small amount on ${name} and keep the supplied balance open; a borrow-and-repay cycle every second week keeps the activity varied.`,
    };
  }
  if (c.includes('dex') || c.includes('leveraged farm')) {
    return {
      open: `Provide $${capital} of liquidity to ${name}'s deepest pool on ${chain} and make two or three small swaps through the same pool.`,
      weekly: `Each week, make a few small swaps on ${name} and leave the liquidity position open; swap volume and a standing position are what most points programs count.`,
    };
  }
  if (c.includes('bridge')) {
    return {
      open: `Bridge $${capital} of USDC to ${chain} through ${name}, then use the bridged funds in one app on the destination chain.`,
      weekly: `Each week, bridge a small amount through ${name} in each direction; repeated crossings and destination-side use are the activity a bridge can measure.`,
    };
  }
  if (c.includes('liquid staking') || c.includes('staking pool') || c === 'staking') {
    return {
      open: `Stake $${capital} of the chain's staking asset through ${name} on ${chain} and keep the liquid receipt token in the wallet.`,
      weekly: `Each week, stake a small top-up through ${name} and hold the receipt; duration and balance are the two things a staking program can reward.`,
    };
  }
  if (c.includes('restak')) {
    return {
      open: `Restake $${capital} of staked asset through ${name} on ${chain} and delegate it to one operator or service in its app.`,
      weekly: `Each week, add a small amount to the restaked balance on ${name} and leave the delegation in place; points usually accrue by balance-days.`,
    };
  }
  if (c.includes('basis trading') || c.includes('perpetual') || c.includes('derivative') || c.includes('options')) {
    return {
      open: `Deposit $${capital} of USDC as margin on ${name} and open one small position; a delta-neutral or hedged position keeps the risk low while the account stays active.`,
      weekly: `Each week, adjust or roll the small position on ${name} once; trading volume, not idle margin, is what a derivatives venue can count.`,
    };
  }
  if (c.includes('curator') || c.includes('allocator') || c.includes('yield aggregator') || c.includes('liquidity manager')) {
    return {
      open: `Deposit $${capital} into a ${name} vault on ${chain} and keep the vault shares in the wallet.`,
      weekly: `Each week, top up the vault deposit on ${name} by a small amount and leave the shares untouched; vault points accrue by balance and time.`,
    };
  }
  if (c.includes('stable')) {
    return {
      open: `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold it in the wallet.`,
      weekly: `Each week, mint or redeem a small amount through ${name} and keep the balance; supply held over time is the measurable activity.`,
    };
  }
  if (c.includes('rwa')) {
    return {
      open: `Mint $${capital} of ${name}'s yield asset on ${chain} and hold it; note any KYC or minimum the app states before you commit more.`,
      weekly: `Each week, hold the position and add a small amount if the minimum allows; for RWA the qualifying act is usually holding through a snapshot.`,
    };
  }
  if (c.includes('insurance')) {
    return {
      open: `Buy $${capital} of cover from ${name} on ${chain} for a position you already hold, and keep the policy active.`,
      weekly: `Each week, check the policy on ${name} is still active and renew before it lapses; continuous cover is the activity.`,
    };
  }
  if (c.includes('prediction')) {
    return {
      open: `Fund $${capital} and place one small market position on ${name}.`,
      weekly: `Each week, place one small position on ${name} and settle it; resolved markets are the countable activity.`,
    };
  }
  if (c.includes('chain')) {
    return {
      open: `Bridge $${capital} of USDC to ${name} and use two different apps on the chain, so the wallet is active beyond the bridge.`,
      weekly: `Each week, make a few transactions on ${name} across different apps; chain-level programs count active wallets, not one deposit.`,
    };
  }
  if (c.includes('payment')) {
    return {
      open: `Send $${capital} through ${name} on ${chain} to a second wallet you control, so the payment settles end to end.`,
      weekly: `Each week, make one small payment through ${name}; settled volume over time is the activity.`,
    };
  }
  if (c.includes('yield')) {
    return {
      open: `Deposit $${capital} of USDC into ${name}'s main strategy on ${chain} and keep the position open.`,
      weekly: `Each week, add a small amount to the strategy on ${name} and leave it compounding; balance-days are the usual measure.`,
    };
  }
  return {
    open: `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`,
    weekly: `Each week, make one qualifying action on ${name}, such as a deposit, a swap or a vote, and keep the position open.`,
  };
}

/** A money amount as the farm plans state it: $1.2K, $34M, $5. */
function fmtMoney(n: number): string {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  if (n >= 10) return `$${Math.round(n)}`;
  return `$${n.toFixed(2)}`;
}

/** A protocol's farm plan, by lane: six steps (pre-token launches add the payoff
 *  arithmetic and, when the seven-day move is sharp, a sizing step), each an action
 *  with a cost and a time. The plan farms on the cheapest chain the protocol names. */
export function farmSteps(
  p: SnapshotProtocol,
  age: number | null,
  lane: Lane,
  payoff?: { implied: number; odds: number | null },
): FarmStep[] {
  const chain = chainOf(p);
  const { capital, shareText } = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = gasFor(chain);
  if (lane === 'live') {
    const sym = p.symbol ?? 'its token';
    return [
      {
        text: `${p.name}'s token ${sym} already trades, so there is no launch to farm; the plan is to hold exposure only if you want it, sized at $${capital} (${shareText} of its TVL).`,
        cost: `$${capital} of capital and ${gas}`,
        time: '15 minutes to set up',
      },
      {
        text: `Buy ${sym} on ${chain} through ${p.name}'s own app or a venue it lists, and keep the position in a wallet you control rather than on an exchange.`,
        cost: `$${capital} of capital and ${gas}`,
        time: '10 minutes',
      },
      {
        text: `If ${p.name} offers staking or governance for ${sym}, stake the balance and vote once; staked, voting wallets are the ones future distributions usually snapshot.`,
        cost: gas,
        time: '10 minutes',
      },
      {
        text: `Use the protocol itself once a week with the staked balance in place, so the wallet is active as well as holding.`,
        cost: `${gas} a week`,
        time: '10 minutes a week',
      },
      {
        text: `Hold for at least ${hold} days and review the position against the protocol's own announcements before adding more.`,
        cost: `the $${capital} stays in the position`,
        time: `${hold} days`,
      },
      {
        text: `Write the wallet, the dates and every transaction in a farm log so you can repeat the position, prove the activity, or unwind it cleanly.`,
        cost: 'nothing but the log',
        time: '5 minutes',
      },
    ];
  }
  if (lane === 'product') {
    return [
      {
        text: `${p.name} is a wrapped, staked or bridged product of a token that already trades, so it is unlikely to launch a token of its own; farm the parent protocol instead and treat this row as exposure only.`,
        cost: 'no capital until you pick the parent',
        time: '10 minutes of reading',
      },
      {
        text: `If you still want the yield, deposit $${capital} (${shareText} of its TVL) through ${p.name} on ${chain} and keep the receipt token in the wallet.`,
        cost: `$${capital} of capital and ${gas}`,
        time: '15 minutes to set up',
      },
      {
        text: `Each week, check the position on ${p.name} is still earning and add a small amount only if the parent protocol's own program rewards it.`,
        cost: `${gas} a week`,
        time: '10 minutes a week',
      },
      {
        text: `Hold for at least ${hold} days if you keep the position; products like this are snapshotted rarely, so do not count on a distribution.`,
        cost: `the $${capital} stays in the position`,
        time: `${hold} days`,
      },
      {
        text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes; never pay a fee to claim, and treat any unsolicited claim link as a scam.`,
        cost: 'no fee to check, and never pay to claim',
        time: '10 minutes',
      },
      {
        text: `Write the wallet, the dates and every transaction in a farm log so you can repeat the position, prove the activity, or unwind it cleanly.`,
        cost: 'nothing but the log',
        time: '5 minutes',
      },
    ];
  }
  const { open, weekly } = actionsFor(p, capital, chain);
  const payoffStep: FarmStep[] = [];
  if (payoff && payoff.implied > 0 && p.tvl_usd > 0) {
    // What the position could pay, under one stated assumption: a launch that gives
    // farmers 5% of the token supply. Stated as the pool, the rate per 0.01% of TVL,
    // and this position's pro-rata share, odds-adjusted with the launch-odds model.
    // All arithmetic from the snapshot's own figures.
    const pool = 0.05 * payoff.implied;
    const perShare = pool * 0.0001;
    const atLaunch = pool * (capital / p.tvl_usd);
    const oddsClause =
      payoff.odds !== null
        ? `; weighted by ${(payoff.odds * 100).toFixed(1)}% launch odds, about ${fmtMoney(payoff.odds * atLaunch)} in expectation`
        : '';
    payoffStep.push({
      text:
        `Know what it could pay before you start: a launch that gave farmers 5% of the token supply would be a ${fmtMoney(pool)} pool at the implied value of ${fmtMoney(payoff.implied)}. ` +
        `Each 0.01% of TVL held through the snapshot takes about ${fmtMoney(perShare)} of that pool pro-rata, so this $${capital} position (${shareText} of TVL) would take roughly ${fmtMoney(atLaunch)}${oddsClause}. ` +
        `Points programs usually pay for qualifying activity and duration, not balance share alone, and this snapshot cannot measure that, so farm only a position you would hold anyway.`,
      cost: 'nothing to compute',
      time: '5 minutes',
    });
  }
  // A step read off the protocol's own seven-day move: shrink or momentum changes the advice.
  const growthStep: FarmStep[] = [];
  if (p.change_7d !== null && p.change_7d <= -5) {
    growthStep.push({
      text: `${p.name}'s TVL fell ${Math.abs(p.change_7d).toFixed(1)}% in the last seven days. Start at half size and add the rest only if TVL stabilises for a week; farming into a shrinking protocol risks holding a position in something that is winding down.`,
      cost: 'nothing to wait a week',
      time: '5 minutes to recheck',
    });
  } else if (p.change_7d !== null && p.change_7d >= 10) {
    growthStep.push({
      text: `${p.name}'s TVL is up ${p.change_7d.toFixed(1)}% in the last seven days, so the crowd is arriving now. Open the position this week rather than later: early wallets usually qualify for more of a points program than late ones.`,
      cost: 'nothing extra to start now',
      time: 'do it this week',
    });
  }
  const chainNote =
    p.chains.length > 1 ? ` ${p.name} runs on ${p.chains.length} chains; ${chain} is the cheapest of them to use.` : '';
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: `${gas} for the first transaction`,
      time: '5 minutes',
    },
    {
      text: `${open} That is ${shareText} of ${p.name}'s TVL, a position size most points programs can see.${chainNote}`,
      cost: `$${capital} of capital and ${gas}`,
      time: '15 minutes to set up',
    },
    ...payoffStep,
    {
      text: weekly,
      cost: `${gas} a week`,
      time: '10 minutes a week',
    },
    ...growthStep,
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot; withdrawing early is the most common way to miss a distribution.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes; never pay a fee to claim, and treat any unsolicited claim link as a scam.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log so you can repeat the position, prove the activity, or unwind it cleanly.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

/** The protocols the board ranks: the whole snapshot, strongest implied value first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot): { board: BoardRow[]; fit: FitReport; oddsOf: (p: SnapshotProtocol) => number | null } {
  const fit = fitModel(snapshot);
  const comps = buildComps(snapshot);
  const watchlist = new Set(snapshot.watchlist);
  const scored = snapshot.protocols.map((p) => {
    const v = valueProtocol(p, snapshot, fit, comps);
    return { p, lane: laneOf(p), ...v };
  });
  scored.sort((a, b) => b.implied - a.implied || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  const board = scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: (isPreToken(s.p) ? 'pre-token' : 'live') as 'pre-token' | 'live',
    lane: s.lane,
    on_watchlist: watchlist.has(s.p.slug),
    age_days: s.age,
    implied_value_usd: s.implied,
    implied_low_usd: s.low,
    implied_high_usd: s.high,
    model: {
      multiple: s.multiple,
      comp_multiple: s.comp.multiple,
      comp_peers: s.comp.peers,
      growth_multiplier: s.growthMult,
      maturity_multiplier: s.maturityMult,
      fitted_multiple: s.fittedMultiple,
      log_tvl: round4(Math.log10(Math.max(s.p.tvl_usd, 1))),
      log_age: round4(Math.log10((s.age ?? 365) + 30)),
      growth_pct: s.growthPct,
      category_offset: s.offset,
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age, s.lane, { implied: s.implied, odds: fit.oddsOf(s.p) }).map(stepText),
  }));
  return { board, fit: fit.report, oddsOf: fit.oddsOf };
}

/** A board row's compact form for data.js. */
export function radarRow(row: BoardRow, launchOdds: number | null): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    on_watchlist: row.on_watchlist,
    lane: row.lane,
    token_status: row.token_status,
    implied_value_usd: row.implied_value_usd,
    implied_low_usd: row.implied_low_usd,
    implied_high_usd: row.implied_high_usd,
    multiple: row.model.multiple,
    comp_multiple: row.model.comp_multiple,
    comp_peers: row.model.comp_peers,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    fitted_multiple: row.model.fitted_multiple,
    category_offset: row.model.category_offset,
    launch_odds: launchOdds,
    expected_value_usd:
      launchOdds === null ? null : row.token_status === 'live' ? row.implied_value_usd : Math.round(launchOdds * row.implied_value_usd),
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const { board, fit, oddsOf } = buildBoard(snapshot);
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const rows = board.map((r) => radarRow(r, oddsOf(bySlug.get(r.slug)!)));
  // The page's own checks, stated on the cover: watchlist coverage, rank order, the in-page
  // recompute agreeing with board.json, and every farm plan inside the gate's shape.
  const recompute = (r: RadarRow): number =>
    r.token_status === 'live' && r.mcap_usd !== null && r.mcap_usd > 0
      ? Math.round(r.mcap_usd)
      : Math.max(
          1,
          Math.round(
            Math.sqrt(
              r.tvl_usd * r.comp_multiple * r.growth_multiplier * r.maturity_multiplier * (r.tvl_usd * r.fitted_multiple),
            ),
          ),
        );
  const checks: RadarData['checks'] = {
    watchlist_covered: `${snapshot.watchlist.filter((s) => bySlug.has(s)).length}/${snapshot.watchlist.length}`,
    ranked_by_implied_value: board.every((r, i) => i === 0 || board[i - 1]!.implied_value_usd >= r.implied_value_usd),
    recompute_matches: `${rows.filter((r) => recompute(r) === r.implied_value_usd).length}/${rows.length}`,
    farm_steps_ok: board.every(
      (r) => r.farm_steps.length >= 3 && r.farm_steps.length <= 12 && r.farm_steps.every((s) => s.length >= 20 && s.length <= 600),
    ),
  };
  const laneSizes = { 'pre-token': 0, live: 0, product: 0 } as RadarData['lane_sizes'];
  for (const r of board) laneSizes[r.lane]++;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    fit,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    lane_sizes: laneSizes,
    universe_size: snapshot.protocols.length,
    checks,
    rows,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
