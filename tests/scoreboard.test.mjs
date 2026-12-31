// scoreboard/1 — held to the one thing it exists to do: never publish a number
// nobody read.
//
// Four states, and the suite below is written against the three ways they get
// collapsed, because each collapse is a sentence that reads as a measurement:
//
//   absent  → 0   "no reconciliation report exists" becomes "the
//                  reconciliation found no differences"
//   unread  → 0   "the host did not answer" becomes "the figure fell to zero"
//   floor   → n   "one readable night" becomes "a streak of one", and then
//                  "1 of 7" becomes a progress bar over a number that was
//                  never counted
//
// Every case runs OFFLINE: `fetch` is injected, so the suite proves the reader
// and never the network. `node --test tests/scoreboard.test.mjs`.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  CONFIG_PATH,
  MIN_REASON,
  READING_PATH,
  STATES,
  compare,
  dueBy,
  loadConfig,
  progressOf,
  readScoreboard,
  render,
} from '../scripts/scoreboard.mjs'

const COMMITTED = loadConfig(CONFIG_PATH)
const HORIZONS = ['in90Days', 'in12Months']

const clone = () => JSON.parse(readFileSync(CONFIG_PATH, 'utf8'))
const at = (id) => COMMITTED.figures.findIndex((f) => f.id === id)

/** A fetch that answers one body for every URL. */
const answering = (body, status = 200) => () =>
  Promise.resolve({ ok: status >= 200 && status < 300, status, text: () => Promise.resolve(JSON.stringify(body)) })

/** A fetch that answers per URL, and refuses anything not in the table. */
const answeringEach = (table) => (url) => {
  const key = Object.keys(table).find((k) => url.includes(k))
  if (key === undefined) return Promise.reject(new Error(`no stand-in for ${url}`))
  const { body, status = 200 } = table[key]
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    text: () => Promise.resolve(typeof body === 'string' ? body : JSON.stringify(body)),
  })
}

const PASSING_RUN = {
  never_run: false,
  last_run: '2026-12-31T04:34:57.859Z',
  result: 'pass',
  drift_minor: '0',
  customers_scanned: 1078,
}
const RAIL = { head: { size: 1, root: '0xabc' }, entries: [{ seq: 0, kind: 'EARN', occurredAt: '2026-09-07T15:33:18.531Z' }] }
const FEED = {
  settlements: [
    { settlementPayload: JSON.stringify({ initiativeId: 'a', outcome: 'done', resolvedAt: '2026-08-27T16:16:16.981Z' }) },
    { settlementPayload: JSON.stringify({ initiativeId: 'b', outcome: 'done', resolvedAt: '2026-09-01T00:00:00.000Z' }) },
  ],
  nextCursor: null,
}
const ALL = answeringEach({
  '/ledger/invariant': { body: PASSING_RUN },
  '/v1/explorer': { body: RAIL },
  '/public/settlements': { body: FEED },
})

const readWith = (fetch, config = COMMITTED) =>
  readScoreboard({ config, fetch, now: () => new Date('2027-01-01T00:00:00.000Z') })

const byId = (reading, id) => reading.figures.find((f) => f.id === id)

/** The head line a reader's eye lands on, for one figure. */
const headLine = (text, id) => text.split('\n').find((l) => l.startsWith(`${id}:`))

// ───────────────────────────────────────────────────────────── the population

test('the committed board carries five figures, and the suite fails loudly if it ever carries none', () => {
  // The vacuity guard. Every assertion below walks this population; a walk
  // over an empty one reports a clean board and reads exactly like one.
  assert.ok(COMMITTED.figures.length >= 5, `expected at least five figures, found ${COMMITTED.figures.length}`)
  assert.equal(new Set(COMMITTED.figures.map((f) => f.id)).size, COMMITTED.figures.length)
})

test('every figure names a source, and every target cell is a bound or an explained absence', () => {
  let declared = 0
  for (const f of COMMITTED.figures) {
    assert.ok(f.source.name, `${f.id}: no named source`)
    assert.ok(f.question && f.unit, `${f.id}: no question or unit`)
    for (const h of HORIZONS) {
      const cell = f.targets[h]
      if (cell.stated === false) {
        assert.ok(cell.reason.length >= MIN_REASON, `${f.id}.${h}: reason is ${cell.reason.length} characters`)
      } else {
        declared += 1
        assert.ok(['least', 'most'].includes(cell.at), `${f.id}.${h}: no direction`)
        assert.ok(cell.basis, `${f.id}.${h}: a target with no basis is a number somebody typed`)
      }
    }
  }
  // A ratio of a stated denominator, never "at least seven cells": adding a
  // figure with two undeclared cells would satisfy a count and lower this.
  const share = declared / (COMMITTED.figures.length * 2)
  assert.ok(share >= 0.5, `only ${Math.round(share * 100)}% of target cells are declared`)
})

test('the due dates are derived, never asserted', () => {
  assert.equal(dueBy('2026-12-31', 90), '2027-03-31')
  assert.equal(dueBy('2026-12-31', 365), '2027-12-31')
  // A caller that could write a due date could claim a deadline nothing computed.
  assert.ok(!readFileSync(CONFIG_PATH, 'utf8').includes('dueBy'), 'the config asserts a dueBy')
})

// ──────────────────────────────────────────── the config this reader refuses

const refusals = {
  'a board with no figures': (c) => { c.figures = [] },
  'a figure with no named source': (c) => { delete c.figures[0].source.name },
  'a figure naming a reader that does not exist': (c) => { c.figures[0].reader = 'wishfulThinking' },
  'a figure whose value is declared rather than read': (c) => { c.figures[0].value = 7 },
  'an http source with a locator that is not https': (c) => { c.figures[at('rails-holders')].source.locator = 'http://rails.invalid/x' },
  'a sourceless figure that does not say why': (c) => { c.figures[at('reconciliation-differences')].source.absentBecause = 'none' },
  'a missing target cell': (c) => { delete c.figures[0].targets.in12Months },
  'an undeclared target with a thin reason': (c) => { c.figures[0].targets.in12Months = { stated: false, reason: 'TBD' } },
  'a declared target with no basis': (c) => { c.figures[0].targets.in12Months = { at: 'least', value: 7 } },
  'a baseline with no date': (c) => { c.window.since = 'soon' },
  'a baseline with no reason': (c) => { c.window.whySince = 'because' },
  'an asserted due date': (c) => { c.window.dueBy = '2027-03-31' },
}

for (const [what, break_] of Object.entries(refusals)) {
  test(`loadConfig refuses ${what}`, () => {
    const c = clone()
    break_(c)
    assert.throws(() => loadConfig(fixture(c)), Error, `${what} was accepted`)
  })
}

/** Write a broken config somewhere loadConfig will read it from. */
function fixture(body) {
  const dir = mkdtempSync(join(tmpdir(), 'scoreboard-'))
  const path = join(dir, 'scoreboard.config.json')
  writeFileSync(path, JSON.stringify(body))
  return path
}

// ───────────────────────────────────────────────────── absent is never a zero

test('an absent figure carries no value, and its head line carries no digit', async () => {
  const reading = await readWith(ALL)
  const absent = reading.figures.filter((f) => f.state === 'absent')
  assert.ok(absent.length > 0, 'no absent figure to check — the fixture has stopped exercising this')
  const text = render(reading)
  for (const f of absent) {
    assert.equal(f.value, null, `${f.id}: an absent figure carries a value`)
    assert.equal(f.progress.in90Days, null, `${f.id}: an absent figure carries progress`)
    assert.equal(f.progress.in12Months, null, `${f.id}: an absent figure carries progress`)
    const head = headLine(text, f.id)
    assert.ok(head, `${f.id}: missing from the render`)
    assert.ok(!/\d/.test(head), `${f.id}: a digit beside an absent figure — "${head}"`)
    assert.ok(/ABSENT/.test(head) && /not a zero/.test(head), `${f.id}: absent is not said — "${head}"`)
    assert.ok((f.reason ?? '').length >= MIN_REASON, `${f.id}: absent with no reason`)
  }
})

test('absent and unread come from different causes and stay apart', async () => {
  // Every source refused: the two sourceless figures stay absent (a fact about
  // the estate) and every sourced figure becomes unread (a fact about us).
  const reading = await readWith(() => Promise.reject(new Error('econnrefused')))
  for (const f of reading.figures) {
    assert.equal(f.state, f.source.locator === null ? 'absent' : 'unread', `${f.id}: wrong state when nothing answered`)
    assert.equal(f.value, null, `${f.id}: a value survived a refusal`)
  }
  assert.equal(reading.summary.reachedNothing, true, 'a run that read nothing did not say so')
  assert.match(render(reading), /THIS RUN READ NOTHING/)
})

test('a source that answers 404 is unread, not absent and not zero', async () => {
  const reading = await readWith(answering({}, 404))
  const f = byId(reading, 'fee-bearing-settlements')
  assert.equal(f.state, 'unread')
  assert.equal(f.value, null)
  assert.match(f.reason, /answered 404/)
})

test('a source that answers 200 with the wrong document is unread, not zero', async () => {
  const reading = await readWith(answering({ something: 'else' }))
  for (const id of ['invariant-nights', 'rails-holders', 'fee-bearing-settlements']) {
    const f = byId(reading, id)
    assert.equal(f.state, 'unread', `${id}: a 200 with no figure in it was not unread`)
    assert.equal(f.value, null, `${id}: a value was invented from a 200`)
  }
})

test('a redirect is refused and named, because a redirect changes which host answered', async () => {
  const redirecting = () => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: new Error('unexpected redirect') }))
  const reading = await readWith(redirecting)
  const f = byId(reading, 'invariant-nights')
  assert.equal(f.state, 'unread')
  assert.match(f.reason, /redirect/)
  assert.match(f.reason, /answers 200 directly/)
})

// ──────────────────────────────────────────────── the vacuity guard in a reader

test('a fee count over an empty feed is unread, not a measured zero', async () => {
  const reading = await readWith(answeringEach({
    '/ledger/invariant': { body: PASSING_RUN },
    '/v1/explorer': { body: RAIL },
    '/public/settlements': { body: { settlements: [] } },
  }))
  const f = byId(reading, 'fee-bearing-settlements')
  assert.equal(f.state, 'unread', 'a zero over an empty population was published')
  assert.equal(f.value, null)
  assert.match(f.reason, /empty population/)
})

test('a fee count over a real feed is measured, with its denominator', async () => {
  const reading = await readWith(ALL)
  const f = byId(reading, 'fee-bearing-settlements')
  assert.equal(f.state, 'measured')
  assert.equal(f.value, 0)
  assert.equal(f.denominator, 2)
  assert.match(f.note, /0 of 2/)
})

test('a fee a payload really carried is counted', async () => {
  const withFee = {
    settlements: [
      { settlementPayload: JSON.stringify({ initiativeId: 'a', feeMinor: 500 }) },
      { settlementPayload: JSON.stringify({ initiativeId: 'b' }) },
    ],
  }
  const reading = await readWith(answeringEach({
    '/ledger/invariant': { body: PASSING_RUN },
    '/v1/explorer': { body: RAIL },
    '/public/settlements': { body: withFee },
  }))
  const f = byId(reading, 'fee-bearing-settlements')
  assert.equal(f.state, 'measured')
  assert.equal(f.value, 1)
})

// ───────────────────────────────────────────── a floor is not the figure

test('a passing run is a floor of one night and is never published as the streak', async () => {
  const reading = await readWith(ALL)
  const f = byId(reading, 'invariant-nights')
  assert.equal(f.state, 'floor')
  assert.equal(f.value, 1)
  assert.equal(f.progress.in90Days.atLeast, true, 'a floor was reported as a counted figure')
  assert.match(headLine(render(reading), 'invariant-nights'), /at least 1 night/)
  assert.match(f.note, /publishes one run and no history/)
})

test('a failing run and a never-run are measured zeros, not unread', async () => {
  for (const run of [{ ...PASSING_RUN, result: 'fail' }, { never_run: true }]) {
    const reading = await readWith(answeringEach({
      '/ledger/invariant': { body: run },
      '/v1/explorer': { body: RAIL },
      '/public/settlements': { body: FEED },
    }))
    const f = byId(reading, 'invariant-nights')
    assert.equal(f.state, 'measured', 'a read verdict was reported as unread')
    assert.equal(f.value, 0)
    assert.equal(f.progress.in90Days.atLeast, false)
  }
})

test('the rail explorer answers a different question, reported beside the figure and never as it', async () => {
  const reading = await readWith(ALL)
  const f = byId(reading, 'rails-holders')
  assert.equal(f.state, 'absent')
  assert.equal(f.value, null)
  assert.equal(f.related.value, 1, 'the settlement log size was not read')
  assert.notEqual(f.related.figure, f.id)
  assert.match(f.related.question, /settlement log/)
})

test('a rail explorer that began naming holders would be measured', async () => {
  const named = { head: { size: 2 }, entries: [{ seq: 1, holder: 'h1' }, { seq: 0, holder: 'h2' }] }
  const reading = await readWith(answeringEach({
    '/ledger/invariant': { body: PASSING_RUN },
    '/v1/explorer': { body: named },
    '/public/settlements': { body: FEED },
  }))
  const f = byId(reading, 'rails-holders')
  assert.equal(f.state, 'measured')
  assert.equal(f.value, 2)
})

// ─────────────────────────────────────────────────────────── progress is a ratio

test('progress is a share of a named denominator, and is null for anything unmeasured', () => {
  assert.equal(progressOf({ state: 'unread', value: null }, { at: 'least', value: 7 }), null)
  assert.equal(progressOf({ state: 'absent', value: null }, { at: 'least', value: 7 }), null)
  assert.equal(progressOf({ state: 'measured', value: 0 }, { stated: false, reason: 'x' }), null)
  assert.deepEqual(progressOf({ state: 'measured', value: 7 }, { at: 'least', value: 7 }), { of: 7, share: 1, atLeast: false })
  assert.deepEqual(progressOf({ state: 'floor', value: 1 }, { at: 'least', value: 7 }), { of: 7, share: 0.142857, atLeast: true })
  assert.deepEqual(progressOf({ state: 'measured', value: 0 }, { at: 'most', value: 0 }), { of: 0, within: true, atLeast: false })
  assert.deepEqual(progressOf({ state: 'measured', value: 3 }, { at: 'most', value: 0 }), { of: 0, within: false, atLeast: false })
})

// ────────────────────────────────────────────── the renderer shows both halves

test('the render carries every figure, not only the ones that have a number', async () => {
  const reading = await readWith(ALL)
  const text = render(reading)
  assert.equal(reading.summary.measured + reading.summary.floor, 2, 'the fixture no longer mixes measured and unmeasured figures')
  assert.ok(reading.summary.absent >= 1, 'the fixture no longer carries an unmeasured figure')
  for (const f of reading.figures) {
    assert.ok(headLine(text, f.id), `${f.id}: dropped from the render`)
    assert.ok(text.includes(f.question), `${f.id}: its question was dropped`)
    assert.ok(text.includes(f.source.name), `${f.id}: its source was dropped`)
  }
  assert.match(text, /baseline 2026-12-31 · 90 days due 2027-03-31/)
  assert.match(text, /target cells declared/)
})

// ─────────────────────────────────────────────────────────────── regression

test('losing a reader is a regression; gaining one and moving a number are not', () => {
  const before = { figures: [{ id: 'a', state: 'measured' }, { id: 'b', state: 'unread' }, { id: 'c', state: 'floor' }, { id: 'd', state: 'measured' }] }
  const after = { figures: [{ id: 'a', state: 'unread', reason: 'the host went away' }, { id: 'b', state: 'measured' }, { id: 'c', state: 'absent', reason: 'x' }] }
  const got = compare(before, after).map((r) => `${r.id}:${r.was}->${r.now}`).sort()
  assert.deepEqual(got, ['a:measured->unread', 'c:floor->absent', 'd:measured->dropped'])
  // A figure whose number moved away from its target is news, not a defect.
  assert.deepEqual(compare({ figures: [{ id: 'a', state: 'measured' }] }, { figures: [{ id: 'a', state: 'measured', value: 99 }] }), [])
})

// ────────────────────────────────────────────── the committed reading is honest

test('the committed reading answers the committed config, figure for figure', () => {
  const reading = JSON.parse(readFileSync(READING_PATH, 'utf8'))
  assert.equal(reading.scoreboard, '1')
  assert.ok(!Number.isNaN(Date.parse(reading.takenAt)), 'the reading carries no readable date')
  assert.equal(reading.figures.length, COMMITTED.figures.length)
  assert.ok(reading.figures.length > 0, 'the committed reading is empty')
  for (const f of COMMITTED.figures) {
    const row = reading.figures.find((r) => r.id === f.id)
    assert.ok(row, `${f.id}: no row in the committed reading`)
    assert.ok(STATES.includes(row.state), `${f.id}: unknown state ${row.state}`)
    assert.equal(row.source.name, f.source.name, `${f.id}: the reading names a source the config does not`)
    assert.equal(row.source.locator, f.source.locator ?? null)
    if (row.state === 'measured' || row.state === 'floor') {
      assert.ok(Number.isFinite(row.value), `${f.id}: a ${row.state} row with no number`)
    } else {
      assert.equal(row.value, null, `${f.id}: a ${row.state} row carries a number`)
      assert.equal(row.progress.in90Days, null)
      assert.equal(row.progress.in12Months, null)
    }
  }
  // The committed board is re-renderable: a reading nothing can print is a
  // reading nobody reads.
  assert.ok(render(reading).includes(reading.figures[0].id))
})

// ── The gap an adversarial reader found in this file's own first version ─────
//
// Every test above holds the READER. Nothing held the committed READING. A
// verifier proved it the obvious way: hand-typing `rails-holders` from
// `absent/null` to `measured`, value 48213, note "Flashy Rails now serves
// 48,213 distinct holders" — and the whole suite stayed green: 31 scoreboard
// tests, 78 standalone, 301 vitest, lint clean. A number nobody read, in the
// published artifact, on the one item whose purpose is that a figure is read
// and not typed.
//
// These cases close as much of it as can be closed offline. They do not prove
// a number — only the source can, and only when it was asked. They make a
// fabricated one require a forged transcript beside it.

test('a figure that claims a number carries a transcript of its source answering', () => {
  const reading = JSON.parse(readFileSync(READING_PATH, 'utf8'))
  let claimed = 0
  for (const row of reading.figures) {
    if (row.state !== 'measured' && row.state !== 'floor') continue
    claimed += 1
    assert.ok(
      Array.isArray(row.source.answered) && row.source.answered.length > 0,
      `${row.id}: claims a ${row.state} value of ${row.value} and records nothing its locator served. ` +
        'A figure read from an https locator carries what that locator answered, or it is a typed number.',
    )
    for (const answer of row.source.answered) {
      assert.equal(answer.locator, row.source.locator, `${row.id}: a transcript for a locator the row does not name`)
      assert.ok(Number.isInteger(answer.status) && answer.status >= 100, `${row.id}: a transcript with no status`)
      assert.ok(Number.isInteger(answer.bytes) && answer.bytes >= 0, `${row.id}: a transcript with no byte count`)
      assert.equal(typeof answer.prefix, 'string', `${row.id}: a transcript with no prefix of what was served`)
      // Printable ASCII only. A mis-encoded body must not smuggle escape
      // sequences into a committed file or a commit message.
      assert.doesNotMatch(answer.prefix, /[^\x20-\x7e]/, `${row.id}: an unescaped byte reached the transcript`)
    }
  }
  // The vacuity guard. This test's population is the figures claiming a number,
  // and a board where nothing is readable would make every assertion above
  // unreachable — which is a real state of the world and must not read the same
  // as a matcher that stopped finding them.
  assert.ok(claimed > 0, 'no figure in the committed reading claims a number — if that is true, say so here rather than passing silently')
})

test('a figure nothing publishes records no answer, because there was nothing to ask', () => {
  const reading = JSON.parse(readFileSync(READING_PATH, 'utf8'))
  const unsourced = reading.figures.filter((r) => r.source.locator === null)
  assert.ok(unsourced.length > 0, 'the committed board declares no unsourced figure — this case moves with it')
  for (const row of unsourced) {
    assert.equal(row.source.answered, null, `${row.id}: has no locator and yet recorded an answer`)
    assert.equal(row.value, null, `${row.id}: has no locator and yet carries a number`)
  }
})

test('the reader REFUSES the exact figure a verifier fabricated', async () => {
  // Driven, not asserted: the fabrication is pushed through `readScoreboard`
  // with a reader that returns a measured number and a fetch that is never
  // called, which is precisely the shape of a hand-typed value.
  const config = {
    scoreboard: '1',
    property: COMMITTED.property,
    plan: COMMITTED.plan,
    register: COMMITTED.register,
    window: COMMITTED.window,
    figures: [{ ...COMMITTED.figures.find((f) => f.id === 'rails-holders'), reader: 'fabricated' }],
  }
  const fetchNeverCalled = async () => {
    throw new Error('the fabricated reader must not reach the network')
  }
  await assert.rejects(
    readScoreboard({
      config,
      fetch: fetchNeverCalled,
      readers: { fabricated: async () => ({ state: 'measured', value: 48213, note: 'Flashy Rails now serves 48,213 distinct holders.' }) },
    }),
    /carries no transcript of its source answering/,
    'a measured number with nothing behind it was accepted',
  )
})
