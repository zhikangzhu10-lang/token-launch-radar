// Token launch radar, model "radar-2".
//
// The board ranks protocols that record no token yet, by the value a token
// would carry if the protocol's record stayed as it is. It never claims a
// protocol has no token: the snapshot only records what DefiLlama carries, so
// every row is described as "records no token" in the dashboard.
//
// Coverage: every slug in the snapshot's own watchlist (the floor, never a
// ceiling), plus the early rows the radar exists to find — pre-token protocols
// below the watchlist floor that pass the field-visible exclusions. Live-token
// protocols are kept apart in a separate live set and are never ranked.
//
// The model ("radar-2") scores each protocol from the snapshot's own figures
// only — never from a hardcoded list of names:
//
//   implied_value_usd = TVL x category multiple x growth factor
//                       x maturity factor x breadth factor
//
//   category multiple — three tiers by what the category does with money:
//     HIGH  0.60  fee-earning market venues, where a token would most
//                 plausibly capture protocol revenue: Dexs, Derivatives,
//                 Lending, Yield, Yield Aggregator, Basis Trading,
//                 Leveraged Farming, Liquidity Manager, Prediction Market,
//                 CDP, Risk Curators, Onchain Capital Allocator, Options,
//                 Options Vault, Interest Rate Derivatives, Collateral
//                 Markets, Uncollateralized Lending, Farm, Decentralized
//                 BTC, Anchor BTC, Restaking, Staking Pool.
//     MID   0.40  asset issuance and infrastructure, where value accrues
//                 more slowly or indirectly: RWA, Stablecoin Issuer,
//                 Algo-Stables, Dual-Token Stablecoin, Stablecoin Wrapper,
//                 CeDeFi, Launchpad, Indexes, Token Locker, Governance
//                 Incentives, DOR, Collateral Management, CDP Manager,
//                 Insurance, Payments, Crypto Card Issuer, OTC Marketplace,
//                 NFT Marketplace, Chain, AI Agents, Decentralized AI,
//                 Privacy, Synthetics, Reserve Currency.
//     LOW   0.25  every other category, and a null category: the model
//                 knows least about how value would accrue there.
//   growth factor   = 1 + clamp(change_7d, -50, 200) / 100 x 0.3
//                     (change_7d null counts as 0: no growth signal)
//   maturity factor = 0.7 + 0.3 x min(age_days, 1095) / 1095
//                     (listed_at null counts as 365 days of age)
//   breadth factor  = 1 + 0.05 x min(chains - 1, 4)
//   The product is rounded to a whole dollar, floored at $1, and capped at
//   twice the protocol's TVL, so no row ever claims more than 2x TVL.
//   The four factors are recorded per row in `breakdown`.
//
// A farm plan is generated per row from the protocol's own record (name,
// category, primary chain, TVL tier, age). Plans run 5 steps for low-tier
// rows, 6 for mid-tier and 7 for high-tier rows, and every plan carries an
// entry step, a deposit step, a hold step, a points/eligibility step and an
// exit step, each with a cost and a time.

/** One protocol entry: exactly the ten fields the sealed input carries. */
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

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-2';

/** How many live-token protocols the live panel carries, by market cap. */
export const LIVE_ROWS = 24;

/** The four factors behind one row's implied value, for the dashboard. */
export interface ValueBreakdown {
  multiple: number;
  growth_factor: number;
  maturity_factor: number;
  breadth_factor: number;
  base_value_usd: number;
}

/** One row of the ranked board. */
export interface BoardRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number;
  implied_value_usd: number;
  rank: number;
  farm_steps: string[];
  breakdown: ValueBreakdown;
}

/** One live-token protocol for the dashboard's separate live panel. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  symbol: string | null;
}

/** Everything the dashboard renders, from the snapshot. */
export interface RadarData {
  meta: {
    competition: string;
    model: string;
    as_of: string;
    floor_usd: number;
    watchlist_count: number;
    board_rows: number;
    live_count: number;
  };
  rows: BoardRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const MATURITY_DAYS = 1095;
const UNKNOWN_AGE_DAYS = 365;

/** Categories whose token would most plausibly capture protocol revenue. */
const HIGH_CATEGORIES = new Set([
  'Dexs', 'Derivatives', 'Lending', 'Yield', 'Yield Aggregator', 'Basis Trading',
  'Leveraged Farming', 'Liquidity Manager', 'Prediction Market', 'CDP',
  'Risk Curators', 'Onchain Capital Allocator', 'Options', 'Options Vault',
  'Interest Rate Derivatives', 'Collateral Markets', 'Uncollateralized Lending',
  'Farm', 'Decentralized BTC', 'Anchor BTC', 'Restaking', 'Staking Pool',
]);

/** Categories where value accrues more slowly or indirectly. */
const MID_CATEGORIES = new Set([
  'RWA', 'Stablecoin Issuer', 'Algo-Stables', 'Dual-Token Stablecoin',
  'Stablecoin Wrapper', 'CeDeFi', 'Launchpad', 'Indexes', 'Token Locker',
  'Governance Incentives', 'DOR', 'Collateral Management', 'CDP Manager',
  'Insurance', 'Payments', 'Crypto Card Issuer', 'OTC Marketplace',
  'NFT Marketplace', 'Chain', 'AI Agents', 'Decentralized AI', 'Privacy',
  'Synthetics', 'Reserve Currency',
]);

const MULTIPLE_HIGH = 0.6;
const MULTIPLE_MID = 0.4;
const MULTIPLE_LOW = 0.25;

/** The category multiple: high, mid, or low for anything else (or null). */
export function categoryMultiple(category: string | null): number {
  if (category !== null && HIGH_CATEGORIES.has(category)) return MULTIPLE_HIGH;
  if (category !== null && MID_CATEGORIES.has(category)) return MULTIPLE_MID;
  return MULTIPLE_LOW;
}

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Whole days from `listedAt` to `asOf`, clamped at zero; null when absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** The implied value and its four factors for one protocol. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
): { implied: number; age: number; breakdown: ValueBreakdown } {
  const age = ageDays(asOf, protocol.listed_at) ?? UNKNOWN_AGE_DAYS;
  const multiple = categoryMultiple(protocol.category);
  const growthPct = Math.min(200, Math.max(-50, finite(protocol.change_7d, 0)));
  const growthFactor = 1 + (growthPct / 100) * 0.3;
  const maturityFactor = 0.7 + 0.3 * (Math.min(age, MATURITY_DAYS) / MATURITY_DAYS);
  const breadthFactor = 1 + 0.05 * Math.min(Math.max(protocol.chains.length - 1, 0), 4);
  const base = protocol.tvl_usd * multiple;
  const raw = base * growthFactor * maturityFactor * breadthFactor;
  const implied = Math.max(1, Math.min(Math.round(raw), protocol.tvl_usd * 2));
  return {
    implied,
    age,
    breakdown: {
      multiple,
      growth_factor: round4(growthFactor),
      maturity_factor: round4(maturityFactor),
      breadth_factor: round4(breadthFactor),
      base_value_usd: Math.round(base),
    },
  };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** A whole word wrapped, staked or staking, in any case. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/** Exchange names a protocol name must not begin with. */
const EXCHANGE_NAMES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** Categories that mark a wrapped, staked or bridged product of another protocol. */
const EXCLUDED_CATEGORIES = new Set([
  'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX',
]);

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

/**
 * Whether a pre-token protocol below the floor is an early row: it passes
 * every exclusion the snapshot's fields can show — not an excluded category,
 * not a versioned name, no wrapped/staked/staking word, not exchange-named.
 */
export function isEarlyRow(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (EXCHANGE_NAMES.some((e) => p.name.startsWith(e))) return false;
  return true;
}

/** The snapshot's protocols by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The first chain a protocol names, or a neutral phrase when it names none. */
function primaryChain(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** The capital one farm position uses, from the protocol's own TVL tier. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 1_000_000_000) return 500;
  if (p.tvl_usd >= 100_000_000) return 250;
  if (p.tvl_usd >= 10_000_000) return 100;
  return 50;
}

/** How long to hold, in days: younger protocols get the longer qualifying window. */
function holdDaysFor(age: number): number {
  if (age < 180) return 90;
  if (age < 365) return 60;
  if (age < 730) return 45;
  return 30;
}

/** The deposit step's action, written for the protocol's category. */
function depositAction(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) {
    return `Supply $${capital} of USDC to ${name} on ${chain}, then borrow a small amount against it so both sides of the position are live.`;
  }
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm') || c.includes('liquidity manager')) {
    return `Add $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position in range for the whole hold.`;
  }
  if (c.includes('derivative') || c.includes('perpetual') || c.includes('options') || c.includes('synthetic')) {
    return `Deposit $${capital} of USDC as margin on ${name} and open one small hedged trade, then close it once it is filled.`;
  }
  if (c.includes('rwa')) {
    return `Mint $${capital} of ${name}'s yield-bearing asset on ${chain} and hold it in the farming wallet.`;
  }
  if (c.includes('stable') || c.includes('algo-stable')) {
    return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and leave it staked in the protocol.`;
  }
  if (c.includes('prediction')) {
    return `Fund $${capital} on ${name} and take one small position in a market that settles inside the hold window.`;
  }
  if (c.includes('insurance')) {
    return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active for the whole hold.`;
  }
  if (c.includes('launchpad')) {
    return `Commit $${capital} to the next sale ${name} runs on ${chain} and keep the allocation until it settles.`;
  }
  if (c.includes('restak') || c.includes('staking')) {
    return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token in the farming wallet.`;
  }
  if (c.includes('index')) {
    return `Buy $${capital} of ${name}'s index token on ${chain} and hold it for the whole qualifying window.`;
  }
  if (c.includes('payment') || c.includes('card')) {
    return `Route $${capital} of spending through ${name} on ${chain} over the next month, keeping every receipt.`;
  }
  if (c.includes('curator') || c.includes('allocator') || c.includes('vault')) {
    return `Deposit $${capital} into a ${name} vault on ${chain} and keep the vault shares until the hold ends.`;
  }
  return `Deposit $${capital} of USDC into ${name}'s main vault on ${chain} and keep the position open for the whole hold.`;
}

/** Keep a step inside the gate's 20..600 characters once trimmed. */
function fitStep(text: string): string {
  const s = text.trim();
  if (s.length > 600) return `${s.slice(0, 597).trimEnd()}...`;
  if (s.length < 20) return `${s} Keep the receipt and check the protocol's own page before you act.`;
  return s;
}

/**
 * A protocol's farm plan, built from its own record. Every plan carries an
 * entry step, a deposit step, a hold step, a points step and an exit step;
 * low-tier rows run 5 steps, mid-tier 6 (adds a weekly action) and high-tier
 * 7 (adds a second position on another chain, or a governance action).
 */
export function farmSteps(p: SnapshotProtocol, age: number): string[] {
  const chain = primaryChain(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const multiple = categoryMultiple(p.category);
  const secondChain = p.chains.length > 1 ? p.chains[1]! : null;
  const steps: string[] = [];

  steps.push(
    chain === 'Ethereum'
      ? `Set up a fresh wallet that holds only the funds you plan to farm, then swap $${capital} of ETH for USDC on ${chain}'s main DEX so the capital is ready. Cost: about $3 to $6 of gas for the swap. Time: 10 minutes.`
      : `Set up a fresh wallet that holds only the funds you plan to farm, then bridge $${capital} of USDC from Ethereum to ${chain} with the official bridge and wait for the transfer to confirm. Cost: about $4 to $8 of gas plus the bridge fee. Time: 15 to 25 minutes.`,
  );

  steps.push(
    `${depositAction(p, capital, chain)} Cost: $${capital} of capital and about $2 to $5 of gas. Time: 15 minutes to set up.`,
  );

  if (multiple >= MULTIPLE_MID) {
    steps.push(
      `Do one qualifying action each week — a deposit, a swap, a borrow or a vote — so the wallet shows steady use instead of a single deposit. Cost: about $2 of gas a week. Time: 10 minutes a week.`,
    );
  }

  steps.push(
    `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot, and check the position's health once a week. Cost: the $${capital} stays locked in the position. Time: ${hold} days.`,
  );

  steps.push(
    `Once a week, open ${p.name}'s own points or eligibility page from the link it publishes and record your points, rank and any tasks it lists, so nothing is missed. Cost: no fee to check, and never pay to claim. Time: 10 minutes a week.`,
  );

  if (multiple >= MULTIPLE_HIGH) {
    steps.push(
      secondChain !== null
        ? `Open a second, smaller position of $${Math.round(capital / 2)} on ${secondChain} through ${p.name} so the wallet is active on two of its chains. Cost: $${Math.round(capital / 2)} of capital and about $3 of gas. Time: 15 minutes.`
        : `Vote in ${p.name}'s next governance proposal, or join its community call, so the wallet shows a second kind of activity beyond the deposit. Cost: about $1 of gas to vote. Time: 15 minutes.`,
    );
  }

  steps.push(
    `To exit, unwind in reverse order: claim any points or rewards only from the link ${p.name} publishes, withdraw the $${capital}, and keep a small dust position so the wallet's history stays intact. Cost: about $3 to $6 of gas to withdraw. Time: 20 minutes.`,
  );

  return steps.map(fitStep);
}

/** The ranked board: every watchlist slug plus every early row, by implied value. */
export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug it names, as it names them.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: pre-token protocols below the floor that pass every
  // field-visible exclusion. Never a replacement for a watchlist row.
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && p.tvl_usd < snapshot.floor_usd && isEarlyRow(p)) {
      chosen.set(p.slug, p);
    }
  }

  const scored = [...chosen.values()].map((p) => {
    const { implied, age, breakdown } = impliedValue(p, snapshot.as_of);
    return { p, implied, age, breakdown };
  });
  scored.sort(
    (a, b) =>
      b.implied - a.implied ||
      b.p.tvl_usd - a.p.tvl_usd ||
      (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0),
  );
  return scored.map((s, i) => ({
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    listed_at: s.p.listed_at,
    age_days: s.age,
    implied_value_usd: s.implied,
    rank: i + 1,
    farm_steps: farmSteps(s.p, s.age),
    breakdown: s.breakdown,
  }));
}

/** The live-token protocols, by market cap, for the dashboard's live panel. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => p.mcap_usd !== null && p.category !== 'CEX')
    .sort((a, b) => b.mcap_usd! - a.mcap_usd! || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      symbol: p.symbol,
    }));
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const radar: RadarData = {
    meta: {
      competition: 'token-radar-01',
      model: MODEL_VERSION,
      as_of: snapshot.as_of,
      floor_usd: snapshot.floor_usd,
      watchlist_count: snapshot.watchlist.length,
      board_rows: board.length,
      live_count: live.length,
    },
    rows: board,
    live,
  };
  return { board, radar, early };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new SnapshotError('snapshot.json is not a JSON object');
  }
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) {
    throw new SnapshotError('snapshot.json has no as_of date');
  }
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) {
    throw new SnapshotError('snapshot.json has no floor_usd');
  }
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) {
    throw new SnapshotError('snapshot.json has no watchlist of slugs');
  }
  const seen = new Set<string>();
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    }
    const p = v as Record<string, unknown>;
    if (
      typeof p.slug !== 'string' ||
      p.slug.length === 0 ||
      typeof p.name !== 'string' ||
      p.name.length === 0 ||
      typeof p.tvl_usd !== 'number' ||
      !Number.isFinite(p.tvl_usd) ||
      p.tvl_usd < 0
    ) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    if (seen.has(p.slug)) throw new SnapshotError(`snapshot.json repeats slug ${p.slug}`);
    seen.add(p.slug);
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

/**
 * Why a board is not one the gate will take, or null: row count, unique
 * slugs that are all in the snapshot, full watchlist coverage, ranks exactly
 * 1..N, implied values positive whole dollars, non-rising with rank and not
 * all equal, and farm steps 3..12 each 20..600 characters once trimmed.
 */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) {
    return `the board holds ${board.length} rows, outside the gate's 100 to 4000`;
  }
  const inSnapshot = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  for (const r of board) {
    if (!inSnapshot.has(r.slug)) return `row ${r.slug} is not one of the snapshot's protocols`;
    if (seen.has(r.slug)) return `slug ${r.slug} appears twice on the board`;
    seen.add(r.slug);
  }
  const missing = snapshot.watchlist.filter((s) => !seen.has(s));
  if (missing.length > 0) {
    return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  }
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) {
    if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  }
  for (let i = 1; i < board.length; i++) {
    if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) {
      return `row ${i + 1} (${board[i]!.slug}) outranks row ${i} on implied value`;
    }
  }
  if (board.length >= 2 && board.every((r) => r.implied_value_usd === board[0]!.implied_value_usd)) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) {
      return `${r.slug} has implied value ${r.implied_value_usd}`;
    }
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) {
      return `${r.slug} has ${r.farm_steps.length} farm steps`;
    }
    for (const s of r.farm_steps) {
      const len = s.trim().length;
      if (len < 20 || len > 600) return `${r.slug} has a farm step of ${len} characters`;
    }
  }
  return null;
}

/** The dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
