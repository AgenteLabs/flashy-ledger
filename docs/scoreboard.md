# The scoreboard — the five published figures, read rather than typed

The Flashy Rails plan publishes five figures with 90-day and 12-month targets.
Until 2026-12-31 the board had no baseline date for the 90 days, no "as of"
reading for any of the five, and no named source a reader could go and check —
so there was nothing to tell movement against, and re-deriving a figure meant a
person reading five different surfaces by hand.

Four of the five were recorded as **0**. That is the part that mattered: three
of those four zeros were not measurements. One was a count taken from a source
that answers a different question; two were counts over records that do not
exist.

```bash
node scripts/scoreboard.mjs            # print the reading
node scripts/scoreboard.mjs --json     # the same, as JSON
node scripts/scoreboard.mjs --write    # write scoreboard.reading.json
node scripts/scoreboard.mjs --check    # a fresh reading against the committed one
```

`scoreboard.config.json` is the board — the five figures, their targets and
their sources, hand-maintained, because a target is editorial.
`scoreboard.reading.json` is the dated reading and is **regenerated, never
hand-edited**. `tests/scoreboard.test.mjs` holds both.

## The four states, and why collapsing any two is a lie

| state | means | published as |
|---|---|---|
| `measured` | the source answered the question | the number |
| `floor` | the source answered a **weaker** question that bounds the answer from below | "at least *n*", never *n* |
| `unread` | we asked and could not read — network, credential, refusal, or a population too empty to compute over. A fact about **us** | no number at all |
| `absent` | nothing anywhere publishes the figure. A fact about the **estate** | no number at all, and never a zero |

"No reconciliation report exists" and "the reconciliation found no
differences" need opposite responses, and printing `0` for the first tells the
reader the second. The reader refuses a value on any state but the first two,
and the renderer refuses to put a digit on the head line of the other two.

## The reading, 2026-12-31

| figure | state | reading | 90 days | 12 months |
|---|---|---|---|---|
| `invariant-nights` | floor | **at least 1** night (latest run passed 04:34:57Z, drift 0 over 1,078 customers) | at least 7 | not stated |
| `rails-holders` | absent | — (beside it: the rail settlement log holds **1** entry, an `EARN` of 2026-09-07) | at least 100 | at least 800,000 |
| `reconciliation-differences` | absent | — | at most 0 | at most 0 |
| `rehearsal-clean-days` | absent | — | not stated | at least 30 |
| `fee-bearing-settlements` | measured | **0** of 12 sealed payloads | not stated | at least 100 |

**7 of 10 target cells are declared.** The three that are not each carry a
reason: they are cells the plan does not print, and this reader will not invent
a number and then measure against it. Filling them is a person's decision.

### What each state above rests on

- **`invariant-nights` is a floor and can never be more than one from a public
  surface.** `flashynetwork.com/api/v1/public/ledger/invariant/` publishes the
  *latest* run and no history, so a passing run establishes a streak of at least
  one and cannot establish seven. The streak itself lives in ClaimYour.Gold's
  `ledger_invariant_runs` collection, behind a read-only Mongo credential. **A
  seven-night target with no public seven-night reader is the gap**, and closing
  it is one route on flashynetwork.com that counts back from the newest run — not
  work this repository can do.
- **`rails-holders` is absent because the rail explorer answers a different
  question.** It was readable all along:
  `https://flashy-rails-ykprsw5hja-ew.a.run.app/v1/explorer`, the URL the one
  `railhead/1` leaf on the transparency log names in its `ref`, which
  flashy-network's own notes record as printed only to a deploy log. It answers
  200 with a head and content-free entries — a sequence number, a hash, a kind
  and a time — so no holder appears in it. The register's "holders: 0" was the
  settlement log's size standing in for a holder count. The reader reports the
  log size **beside** the figure, labelled as the different question it is.
- **`reconciliation-differences` is absent because rails-09 is outstanding.**
  Nothing anywhere produces a reconciliation report.
- **`rehearsal-clean-days` is absent because the record is a person's
  memory.** `flashyos docs/wallet/pilot-testnet-rehearsal.md` prescribes that
  each morning one person "writes one line in the org's memory". That is not a
  record a reader can count. rails-15 also reports the rehearsal as not started.
- **`fee-bearing-settlements` is a genuine measured zero.** The FlashyOS public
  settlement feed returns every sealed payload, so a fee would be visible; the
  twelve it returned carry `agents`, `initiativeId`, `name`, `outcome`,
  `participantOrgSlugs`, `resolvedAt`, `resolvedBy` and no fee key at all. A
  zero over **zero** settlements would be refused as `unread` rather than
  published — a count of none over an empty population reads exactly like a
  count of none over a thousand.

## The rules the tests hold

- Every figure names a source; every target cell is either a bound with a
  **basis** naming where it is published, or an explicit "not stated" with a
  reason of at least forty characters.
- A due date is **derived** from `window.since`, never asserted; a config that
  carries one is refused at load, as is one that declares a figure's value.
- A figure whose state is not `measured` or `floor` carries `value: null` and
  no `progress`, and its rendered head line carries no digit.
- `unread` and `absent` come from different causes and stay apart: a 404 or a
  refused redirect is `unread`; a figure with no source anywhere is `absent`.
- A redirect is refused rather than followed, and named — a redirect quietly
  changes which host answered, and the reading names the host. The invariant
  locator carries its trailing slash for exactly that reason: the bare path 308s.
- Progress is a share of a **named denominator**, never a bare count, and a
  floor's share is marked `atLeast` so one readable night is never mistaken for
  a counted one.
- The renderer emits **every** figure or throws. Nothing in a format stops a
  renderer showing only the flattering half of a document that has both.
- `--check` goes red on one thing only: a figure that was readable and no longer
  is. A number moving away from its target is news about the world; losing the
  ability to read it is a defect, and it is the one that looks like nothing.
- A run that reads nothing keeps the previous reading and exits 0. "The network
  was down" and "the figures went to zero" are opposite findings.

Nine mutations were applied to the reader and each one failed the suite: a zero
on `unread`/`absent`, `unread` collapsed into `absent`, the floor published as
the figure, the empty-feed guard dropped, the renderer showing only figures with
a number, `compare` ignoring a lost reader, the undeclared-target reason check
dropped, a floor's `atLeast` dropped, and an empty board accepted at load.

## What is owed, and by whom

1. **A public reader for the invariant streak** — one route that counts
   consecutive passing runs back from the newest. flashynetwork.com, not here.
2. **Three target cells** the plan does not print: `invariant-nights` at 12
   months, `rehearsal-clean-days` at 90 days, `fee-bearing-settlements` at 90
   days. An owner's numbers.
3. **The four figures below the first cannot move from this repository.** They
   are gated on rails-05 (the anchor job publishing), rails-09 (migration and
   the reconciliation report), rails-15 (a testnet environment with RPC egress)
   and rails-18 (a fee field, which needs the price signed off and counsel's
   scoping first). The scoreboard's job is to say so with a date on it.
