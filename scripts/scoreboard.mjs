// scoreboard/1 — the five published figures of the Flashy Rails plan, read
// rather than typed.
//
// WHY THIS EXISTS
// ───────────────
// The plan publishes five figures with 90-day and 12-month targets. Until this
// file there was no baseline date for the 90 days, no "as of" reading for any
// of the five, and no named source a reader could go and check — so there was
// nothing to tell movement against, and the figures could only be re-derived by
// a person reading five different surfaces by hand. Four of the five were
// recorded as "0", which is the part that matters: three of those four zeros
// were not measurements at all. One was a count over a source that answers a
// different question, and two were counts over records that do not exist.
//
// THE FOUR STATES, AND WHY COLLAPSING ANY TWO IS A LIE
// ───────────────────────────────────────────────────
//   measured  the source answered the question. A value stands behind it.
//   floor     the source answered a WEAKER question that bounds the answer
//             from below. Published as "at least n", never as "n" — the
//             invariant route publishes one run and no history, so a passing
//             run establishes a streak of at least one and can never
//             establish seven.
//   unread    we asked and could not read: the network, a credential, a
//             refusal, or a population too empty to compute over. A fact
//             about US, never about the figure, and it enters no ratio.
//   absent    nothing anywhere publishes the figure. A fact about the ESTATE.
//             Never a zero: "no reconciliation report exists" and "the
//             reconciliation found no differences" need opposite responses,
//             and printing 0 for the first tells the reader the second.
//
// NOTHING HERE PRINTS A NUMBER IT DID NOT READ. A figure whose state is not
// `measured` or `floor` carries `value: null`, and `render` refuses to put a
// digit beside it.
//
// Dependency-free: node: builtins only, and `fetch` is injected so the whole
// thing is testable with no network. It is a FLOOR, never a gate — a run that
// reaches nothing keeps the previous reading and exits 0, because "the network
// was down" and "the figures went to zero" are opposite findings.

import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const KIND = 'scoreboard/1'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
export const CONFIG_PATH = join(ROOT, 'scoreboard.config.json')
export const READING_PATH = join(ROOT, 'scoreboard.reading.json')

/** The four states a figure can be in. Ordered worst-known-first. */
export const STATES = ['absent', 'unread', 'floor', 'measured']

/** A state that carries a number. Everything else carries `value: null`. */
const NUMERIC = new Set(['measured', 'floor'])

/**
 * The shortest a reason may be.
 *
 * Every register in this estate names its exclusions with a reason of at least
 * forty characters, for the same cause: "n/a" and "TBD" are indistinguishable
 * from a gap somebody forgot, and the two need opposite answers.
 */
export const MIN_REASON = 40

const FETCH_TIMEOUT_MS = 20_000
const MAX_BYTES = 8_000_000
const PREFIX_CAP = 80

class SourceUnread extends Error {}

/** Why `absent` is reported per figure, from the figure's own declaration. */
const absent = (figure) => ({
  state: 'absent',
  value: null,
  reason: figure.source.absentBecause,
})

const unread = (reason) => ({ state: 'unread', value: null, reason })

// ── the one fetch ───────────────────────────────────────────────────────────
// https only, a redirect refused and named, a byte cap and a timeout. A
// redirect is refused rather than followed because the thing a redirect would
// quietly change is WHICH host answered, and this reading names the host.
/**
 * A short, escaped prefix of what a source actually served.
 *
 * flashyid's status probe keeps this helper for the same reason: a finding that
 * needs a second manual step is half a finding. Everything outside printable
 * ASCII is escaped, so a byte-order mark shows up visibly rather than vanishing
 * — a cause worth telling apart from an HTML fallback — and a mis-encoded body
 * cannot smuggle escape sequences into a commit message. Capped, because this
 * travels into a committed file. Every locator here is public and
 * unauthenticated, so the prefix carries nothing that was not already served to
 * anyone who asked; NEVER point it at an authenticated response.
 */
function served(body) {
  return [...String(body).slice(0, PREFIX_CAP)]
    .map((ch) => (ch >= ' ' && ch <= '~' ? ch : `\\u${ch.codePointAt(0).toString(16).padStart(4, '0')}`))
    .join('')
}

async function get(url, fetchImpl, seen) {
  if (!url.startsWith('https://')) throw new SourceUnread(`not https: ${url}`)
  const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS)
  let response
  try {
    response = await fetchImpl(url, { redirect: 'error', signal })
  } catch (error) {
    // The cause is the whole diagnostic: node's fetch reports every transport
    // failure as the same bare "fetch failed", so a refused redirect and a
    // dead host are indistinguishable from the message alone — and those need
    // opposite fixes (correct the locator, or wait for the host).
    const cause = error.cause?.message ?? ''
    if (/redirect/i.test(cause)) {
      throw new SourceUnread(
        'the source answered with a redirect, which this reader refuses rather than follows — ' +
          'a redirect quietly changes which host answered, and this reading names the host. Point the ' +
          'locator at the URL that answers 200 directly.',
      )
    }
    throw new SourceUnread(`the source did not answer (${cause || error.message || 'no reason given'})`)
  }
  const body = await response.text()
  // Recorded BEFORE any verdict, and on the refusal paths too. A transcript
  // written only when the read succeeded would leave the one state a reader
  // most wants explained — a figure that went unread — with nothing behind it.
  if (seen) seen.push({ locator: url, status: response.status, bytes: body.length, prefix: served(body) })
  if (!response.ok) throw new SourceUnread(`the source answered ${response.status}`)
  if (body.length > MAX_BYTES) throw new SourceUnread(`the body exceeded the ${MAX_BYTES}-byte cap`)
  try {
    return JSON.parse(body)
  } catch {
    throw new SourceUnread('the source answered with something that is not JSON')
  }
}

// ── the five readers ────────────────────────────────────────────────────────
// Keyed by the `reader` each figure names. A figure naming a reader this table
// does not hold is refused at load, rather than silently reading as absent.

export const READERS = {
  /**
   * Consecutive passing invariant nights.
   *
   * The route publishes the LATEST run and no history. So a passing run gives
   * a floor of one and nothing more; a failing run gives a measured zero,
   * because a streak ending in a failure is a streak of zero nights; and
   * never-run gives a measured zero, because we looked and nothing has run.
   */
  async invariantRun(figure, { fetch, seen }) {
    const doc = await get(figure.source.locator, fetch, seen)
    if (doc.never_run === true) {
      return { state: 'measured', value: 0, note: 'The source answered: no run has ever been recorded.' }
    }
    if (typeof doc.result !== 'string') {
      throw new SourceUnread('the source answered 200 but carried no run verdict')
    }
    if (doc.result !== 'pass') {
      return {
        state: 'measured',
        value: 0,
        note: `The latest run (${String(doc.last_run)}) was ${doc.result}, so no night currently stands.`,
      }
    }
    return {
      state: 'floor',
      value: 1,
      note:
        `The latest run (${String(doc.last_run)}) passed, with drift ${String(doc.drift_minor)} over ` +
        `${String(doc.customers_scanned)} customers. The route publishes one run and no history, so the ` +
        'streak itself is unreadable from any public surface — this is a floor, not the figure.',
    }
  },

  /**
   * Distinct holders on Flashy Rails.
   *
   * The rail's explorer answers, and answers a different question: its entries
   * are content-free, so no holder appears in any of them. That is `absent`
   * with a related reading beside it, never a holder count of zero — and the
   * related reading is labelled as the settlement count it is.
   */
  async railHolders(figure, { fetch, seen }) {
    const doc = await get(figure.source.locator, fetch, seen)
    const entries = Array.isArray(doc.entries) ? doc.entries : null
    const size = doc.head && typeof doc.head.size === 'number' ? doc.head.size : null
    if (entries === null || size === null) {
      throw new SourceUnread('the rail explorer answered 200 but carried no head and no entries')
    }
    const named = entries.filter((e) => e && (e.holder || e.holderId || e.identityId)).length
    if (named > 0) {
      return {
        state: 'measured',
        value: named,
        note: 'The rail explorer began naming holders; this reader counted the distinct ones it carried.',
      }
    }
    const oldest = entries.length > 0 ? String(entries[entries.length - 1].occurredAt) : null
    return {
      state: 'absent',
      value: null,
      reason: figure.source.absentBecause ??
        'No public surface publishes a holder count: the rail explorer answers with content-free entries only.',
      related: {
        figure: 'settlement-log-size',
        question: 'How many entries does the rail settlement log hold?',
        value: size,
        note:
          `A different question, reported beside this one and never as the holder count. ` +
          (oldest ? `The oldest entry the explorer returned occurred ${oldest}.` : 'The log is empty.'),
      },
    }
  },

  /** The daily reconciliation report, which does not exist. */
  async reconciliationReport(figure) {
    return absent(figure)
  },

  /** The rehearsal record, which is a line in a person's memory. */
  async rehearsalRecord(figure) {
    return absent(figure)
  },

  /**
   * Fee-bearing cross-org settlements.
   *
   * The feed carries each settlement's full sealed payload, so a fee is
   * visible if one is there. The vacuity guard is the point: a count of zero
   * over zero settlements vouches for nothing and reads exactly like a count
   * of zero over a thousand, so an empty feed is `unread`.
   */
  async feeBearingSettlements(figure, { fetch, seen }) {
    const doc = await get(figure.source.locator, fetch, seen)
    const rows = Array.isArray(doc.settlements) ? doc.settlements : null
    if (rows === null) throw new SourceUnread('the feed answered 200 but carried no settlements array')
    if (rows.length === 0) {
      return unread(
        'The feed answered with no settlements at all, so a fee-bearing count over it would be a zero ' +
          'computed over an empty population — which reads exactly like a zero over a full one.',
      )
    }
    let bearing = 0
    let payloadsRead = 0
    const keys = new Set()
    for (const row of rows) {
      let payload
      try {
        payload = JSON.parse(String(row.settlementPayload))
      } catch {
        continue
      }
      payloadsRead += 1
      for (const key of Object.keys(payload)) keys.add(key)
      if (Object.keys(payload).some((key) => /fee/i.test(key))) bearing += 1
    }
    if (payloadsRead === 0) {
      throw new SourceUnread(`the feed returned ${rows.length} settlement(s) and not one parseable payload`)
    }
    return {
      state: 'measured',
      value: bearing,
      note:
        `${bearing} of ${payloadsRead} sealed payload(s) carry a key naming a fee. The keys the payloads ` +
        `do carry are: ${[...keys].sort().join(', ')}.`,
      denominator: payloadsRead,
    }
  },
}

// ── config ──────────────────────────────────────────────────────────────────

/**
 * Load and REFUSE a config this reader cannot honestly publish.
 *
 * Refusing at load is the whole point: a figure with no source, a target cell
 * that is neither a bound nor an explicit "not stated" with a reason, or a
 * derived field somebody has asserted, are each a thing that would otherwise
 * be published as though it had been checked.
 */
export function loadConfig(path = CONFIG_PATH) {
  const config = JSON.parse(readFileSync(path, 'utf8'))
  if (config.scoreboard !== '1') throw new Error(`not a ${KIND} document`)
  if (!Array.isArray(config.figures) || config.figures.length === 0) {
    throw new Error('a scoreboard with no figures is not a scoreboard')
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(config.window?.since ?? '')) {
    throw new Error('window.since must be the day the 90-day clock starts')
  }
  if ((config.window?.whySince ?? '').length < MIN_REASON) {
    throw new Error(`window.whySince must be at least ${MIN_REASON} characters`)
  }
  if ('dueBy' in (config.window ?? {})) {
    throw new Error('window.dueBy is derived from since and days; a caller that could write it could claim a date nothing computed')
  }
  const seen = new Set()
  for (const figure of config.figures) {
    const where = `figure ${figure.id ?? '(unnamed)'}`
    if (!figure.id) throw new Error('every figure needs an id')
    if (seen.has(figure.id)) throw new Error(`${where}: declared twice`)
    seen.add(figure.id)
    if (!figure.question || !figure.unit) throw new Error(`${where}: needs a question and a unit`)
    if (!figure.source?.name) throw new Error(`${where}: needs a named source`)
    if (!(figure.reader in READERS)) throw new Error(`${where}: names reader "${figure.reader}", which does not exist`)
    if ('value' in figure || 'progress' in figure) {
      throw new Error(`${where}: a figure's value is read, never declared`)
    }
    if (figure.source.kind === 'http') {
      if (!String(figure.source.locator ?? '').startsWith('https://')) {
        throw new Error(`${where}: an http source needs an https locator`)
      }
      if ((figure.source.answers ?? '').length < MIN_REASON) {
        throw new Error(`${where}: an http source must say what it answers, in at least ${MIN_REASON} characters`)
      }
    } else if (figure.source.kind === 'none') {
      if (figure.source.locator !== null) throw new Error(`${where}: a source of kind "none" has no locator`)
      if ((figure.source.absentBecause ?? '').length < MIN_REASON) {
        throw new Error(`${where}: a figure with no source must say why, in at least ${MIN_REASON} characters`)
      }
    } else {
      throw new Error(`${where}: source.kind must be "http" or "none"`)
    }
    for (const horizon of ['in90Days', 'in12Months']) {
      const cell = figure.targets?.[horizon]
      if (!cell) throw new Error(`${where}: no ${horizon} target cell — a missing cell and an undeclared one are different facts`)
      if (cell.stated === false) {
        if ((cell.reason ?? '').length < MIN_REASON) {
          throw new Error(`${where}: an undeclared ${horizon} target needs a reason of at least ${MIN_REASON} characters`)
        }
      } else {
        if (!['least', 'most'].includes(cell.at)) throw new Error(`${where}: ${horizon}.at must be "least" or "most"`)
        if (!Number.isFinite(cell.value)) throw new Error(`${where}: ${horizon}.value must be a number`)
        if (!cell.basis) throw new Error(`${where}: ${horizon} needs a basis naming where the target is published`)
      }
    }
  }
  return config
}

/** The day a horizon falls due. Derived from `since`; never read from the config. */
export function dueBy(since, days) {
  const at = new Date(`${since}T00:00:00.000Z`)
  at.setUTCDate(at.getUTCDate() + days)
  return at.toISOString().slice(0, 10)
}

/**
 * How far a reading has come, as a share of a stated denominator.
 *
 * Never a bare count: "at least N" is satisfied by growing the population
 * while the share falls, so every figure that has a target reports the share
 * and names the target it is a share OF. A floor reports `atLeast`, so a
 * share of 0.14 from one readable night is never mistaken for a share of 0.14
 * that was counted.
 */
export function progressOf(reading, cell) {
  if (!NUMERIC.has(reading.state)) return null
  if (cell.stated === false) return null
  if (cell.at === 'most') {
    return { of: cell.value, within: reading.value <= cell.value, atLeast: reading.state === 'floor' }
  }
  if (cell.value === 0) return { of: 0, share: 1, atLeast: reading.state === 'floor' }
  return {
    of: cell.value,
    share: Number((reading.value / cell.value).toFixed(6)),
    atLeast: reading.state === 'floor',
  }
}

// ── the reading ─────────────────────────────────────────────────────────────

/**
 * Read every figure. One figure's failure never fails another's: a reader that
 * throws is that figure's `unread`, with the reason it threw.
 */
export async function readScoreboard({ config, fetch, readers = READERS, now = () => new Date() } = {}) {
  const cfg = config ?? loadConfig()
  const figures = []
  for (const figure of cfg.figures) {
    let reading
    // One transcript per figure. The reader pushes what each locator actually
    // served — status, bytes and a short escaped prefix — and the gates below
    // require it wherever the figure claims a number.
    const seen = []
    try {
      const reader = readers[figure.reader]
      if (!reader) throw new Error(`${figure.id}: names reader "${figure.reader}", which this board has none of`)
      reading = await reader(figure, { fetch, seen })
    } catch (error) {
      reading = unread(
        error instanceof SourceUnread
          ? `${figure.source.name}: ${error.message}`
          : `${figure.source.name}: the reader threw (${error.message || 'no reason given'})`,
      )
    }
    if (!STATES.includes(reading.state)) throw new Error(`${figure.id}: reader returned state "${reading.state}"`)
    if (!NUMERIC.has(reading.state) && reading.value !== null) {
      throw new Error(`${figure.id}: a ${reading.state} figure may not carry a value`)
    }
    if (NUMERIC.has(reading.state) && !Number.isFinite(reading.value)) {
      throw new Error(`${figure.id}: a ${reading.state} figure must carry a number`)
    }
    if (reading.state === 'absent' && (reading.reason ?? '').length < MIN_REASON) {
      throw new Error(`${figure.id}: an absent figure must say why, in at least ${MIN_REASON} characters`)
    }

    // ── The gap an adversarial reader found, and the one this cannot close ──
    //
    // Everything above holds the reader. Nothing held the committed READING,
    // and a verifier proved it the obvious way: it hand-typed
    // `rails-holders` from `absent/null` to `measured`, value 48213, with a
    // note reading "Flashy Rails now serves 48,213 distinct holders", and the
    // whole suite stayed green — 31 scoreboard tests, 78 standalone, 301
    // vitest, lint clean. A number nobody read, in the published artifact, on
    // the one item whose entire purpose is that a figure is read and not typed.
    //
    // What can be held offline: a figure may not CLAIM a number without a
    // transcript of the source answering, and a figure whose config says
    // nothing publishes it may not carry one at all. That does not prove the
    // number — only the source can, and only at the moment it was asked. It
    // makes a fabricated one require a forged transcript beside it, which is a
    // different and far more visible act than editing one digit.
    const hasLocator = figure.source.locator !== null && figure.source.locator !== undefined
    if (NUMERIC.has(reading.state) && hasLocator && seen.length === 0) {
      throw new Error(
        `${figure.id}: claims a ${reading.state} value and carries no transcript of its source answering — ` +
          'a figure read from an https locator records what that locator served, or it is a typed number',
      )
    }
    if (!hasLocator && seen.length > 0) {
      throw new Error(`${figure.id}: has no locator and yet recorded ${seen.length} answer(s) — one of the two is wrong`)
    }
    figures.push({
      id: figure.id,
      question: figure.question,
      unit: figure.unit,
      source: {
        name: figure.source.name,
        locator: figure.source.locator,
        // Null rather than absent for a figure nothing publishes, so the
        // difference between "asked and recorded" and "there was nothing to
        // ask" is a value a reader can see rather than a missing key.
        answered: seen.length ? seen : null,
      },
      ...reading,
      targets: {
        in90Days: { ...figure.targets.in90Days, dueBy: dueBy(cfg.window.since, cfg.window.days.in90Days) },
        in12Months: { ...figure.targets.in12Months, dueBy: dueBy(cfg.window.since, cfg.window.days.in12Months) },
      },
      progress: {
        in90Days: progressOf(reading, figure.targets.in90Days),
        in12Months: progressOf(reading, figure.targets.in12Months),
      },
    })
  }

  const count = (state) => figures.filter((f) => f.state === state).length
  const sourced = figures.filter((f) => f.source.locator !== null)
  const cells = figures.length * 2
  const declared = figures.reduce(
    (n, f) => n + ['in90Days', 'in12Months'].filter((h) => f.targets[h].stated !== false).length,
    0,
  )
  return {
    scoreboard: '1',
    property: cfg.property,
    plan: cfg.plan,
    takenAt: now().toISOString(),
    window: {
      since: cfg.window.since,
      in90DaysDueBy: dueBy(cfg.window.since, cfg.window.days.in90Days),
      in12MonthsDueBy: dueBy(cfg.window.since, cfg.window.days.in12Months),
    },
    summary: {
      figures: figures.length,
      measured: count('measured'),
      floor: count('floor'),
      unread: count('unread'),
      absent: count('absent'),
      // A ratio, never a count: "seven targets declared" is satisfied by
      // adding figures while the share of declared cells falls.
      targetCellsDeclared: { of: cells, share: Number((declared / cells).toFixed(6)) },
      // The vacuity guard, and it counts only the figures that HAVE a source.
      // An absent figure is settled from the config without a fetch, so
      // counting it as "something we reached" would let a run with no network
      // at all publish a board that looks read. The question is narrower:
      // did any source answer?
      reachedNothing: sourced.length > 0 && sourced.every((f) => f.state === 'unread'),
    },
    figures,
  }
}

// ── rendering ───────────────────────────────────────────────────────────────

/**
 * Both halves or nothing.
 *
 * A format can require every figure to name who has to act for it to move;
 * nothing in a format stops a RENDERER showing only the flattering half of a
 * document that has both. So this one asserts, against its own output, that
 * every figure it was handed is in it — and throws rather than print a board
 * that is missing one.
 */
export function render(reading) {
  const lines = [
    `${KIND} — ${reading.property} — ${reading.plan}`,
    `read ${reading.takenAt} · baseline ${reading.window.since} · 90 days due ${reading.window.in90DaysDueBy} · 12 months due ${reading.window.in12MonthsDueBy}`,
    '',
  ]
  // "1 nights" reads as a bug in the reader, which costs the figure beside it
  // its credibility. The unit is declared plural, so one is the singular case.
  const plural = (n, unit) => (n === 1 ? unit.replace(/s$/, '') : unit)
  const say = (cell) =>
    cell.stated === false
      ? 'not stated by the plan'
      : `at ${cell.at} ${cell.value} by ${cell.dueBy}`
  for (const f of reading.figures) {
    const head =
      f.state === 'measured' ? `${f.value} ${plural(f.value, f.unit)}`
      : f.state === 'floor' ? `at least ${f.value} ${plural(f.value, f.unit)} — a floor, not the figure`
      : f.state === 'unread' ? 'UNREAD — a fact about this reader, not about the figure'
      : 'ABSENT — nothing publishes this figure; it is not a zero'
    lines.push(`${f.id}: ${head}`)
    lines.push(`  asks: ${f.question}`)
    lines.push(`  source: ${f.source.name}${f.source.locator ? ` — ${f.source.locator}` : ' — none'}`)
    lines.push(`  90 days: ${say(f.targets.in90Days)} · 12 months: ${say(f.targets.in12Months)}`)
    if (f.note) lines.push(`  note: ${f.note}`)
    if (f.reason) lines.push(`  why: ${f.reason}`)
    if (f.related) lines.push(`  beside it — ${f.related.question} ${f.related.value} (${f.related.note})`)
    lines.push('')
  }
  const s = reading.summary
  lines.push(
    `${s.measured} measured, ${s.floor} floor, ${s.unread} unread, ${s.absent} absent of ${s.figures}; ` +
      `${Math.round(s.targetCellsDeclared.share * 100)}% of ${s.targetCellsDeclared.of} target cells declared`,
  )
  if (s.reachedNothing) {
    lines.push('THIS RUN READ NOTHING. Every figure that has a source is unread, so this is a reading of the network and not of the plan.')
  }
  const out = lines.join('\n')
  const missing = reading.figures.filter((f) => !out.includes(`${f.id}:`))
  if (missing.length > 0) {
    throw new Error(`render dropped ${missing.length} figure(s): ${missing.map((f) => f.id).join(', ')}`)
  }
  return out
}

// ── regression ──────────────────────────────────────────────────────────────

/**
 * A figure that HAD a reader and no longer has one.
 *
 * This is the only thing `--check` goes red on. A value moving away from its
 * target is news about the world, not a defect; losing the ability to read the
 * value at all is a defect, and it is the one that looks like nothing.
 */
export function compare(previous, current) {
  const was = new Map((previous?.figures ?? []).map((f) => [f.id, f.state]))
  const regressions = []
  for (const f of current.figures) {
    const before = was.get(f.id)
    if (!before) continue
    if (NUMERIC.has(before) && !NUMERIC.has(f.state)) {
      regressions.push({ id: f.id, was: before, now: f.state, reason: f.reason ?? null })
    }
  }
  for (const id of was.keys()) {
    if (!current.figures.some((f) => f.id === id)) {
      regressions.push({ id, was: was.get(id), now: 'dropped', reason: 'the figure is no longer on the board' })
    }
  }
  return regressions
}

// ── cli ─────────────────────────────────────────────────────────────────────

const USAGE = `scoreboard/1 — read the five published figures of the Flashy Rails plan

  node scripts/scoreboard.mjs            print the reading
  node scripts/scoreboard.mjs --json     print it as JSON
  node scripts/scoreboard.mjs --write    write scoreboard.reading.json
  node scripts/scoreboard.mjs --check    compare the committed reading with a fresh one

exit 0 ok (a run that reached nothing is ok and keeps the previous reading)
exit 2 a figure that was readable no longer is
exit 1 usage, or a config this reader refuses to publish
`

async function main(argv) {
  const flags = new Set(argv)
  if (flags.has('--help') || flags.has('-h')) {
    process.stdout.write(USAGE)
    return 0
  }
  for (const a of argv) {
    if (!['--json', '--write', '--check'].includes(a)) {
      process.stderr.write(`unknown argument ${a}\n\n${USAGE}`)
      return 1
    }
  }
  let reading
  try {
    reading = await readScoreboard({ fetch: globalThis.fetch })
  } catch (error) {
    process.stderr.write(`refused: ${error.message}\n`)
    return 1
  }
  if (flags.has('--json')) process.stdout.write(`${JSON.stringify(reading, null, 2)}\n`)
  else process.stdout.write(`${render(reading)}\n`)

  let previous = null
  try {
    previous = JSON.parse(readFileSync(READING_PATH, 'utf8'))
  } catch {
    previous = null
  }
  const regressions = previous ? compare(previous, reading) : []
  for (const r of regressions) {
    process.stderr.write(`REGRESSION ${r.id}: was ${r.was}, now ${r.now} — ${r.reason ?? 'no reason given'}\n`)
  }

  if (flags.has('--write')) {
    if (reading.summary.reachedNothing) {
      process.stderr.write('read nothing; keeping the previous reading rather than publishing an empty board\n')
    } else {
      writeFileSync(READING_PATH, `${JSON.stringify(reading, null, 2)}\n`)
      process.stderr.write(`wrote ${READING_PATH}\n`)
    }
  }
  return regressions.length > 0 ? 2 : 0
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code })
}
