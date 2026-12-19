/**
 * A workflow may not commit under an address GitHub binds to somebody else.
 *
 * `<word>@users.noreply.github.com` is not an unclaimed placeholder. GitHub
 * binds that form to whoever owns that exact username, so a workflow
 * committing under `shiplog@users.noreply.github.com` has its commits
 * attributed to the real, unrelated account called `shiplog` — and anything
 * reading commit authorship downstream reads that stranger as a collaborator.
 *
 * This estate has already paid for it. flashy-network's `notary.yml` committed
 * under that shape; Vercel's GitHub integration read the attribution and
 * auto-invited the account to the team, once per commit — 22 invite codes to
 * one external address over five days — and Vercel's collaboration protection
 * then BLOCKED every production deployment for those five days. Nothing was
 * red: the fold ran correctly every six hours the whole time, and the site
 * served a deployment from before the first invite.
 *
 * The safe identity is `41898282+github-actions[bot]@users.noreply.github.com`:
 * the numbered Actions bot, tied to the bot app's fixed numeric id. A GitHub
 * username cannot contain `[` or `]`, so no human account can ever be issued
 * that address.
 *
 * ── What is asserted, and what is deliberately not ──────────────────────────
 *
 * Only a place that SETS a committer identity. The bare words still appear,
 * correctly, in the registers that have to go on recognising the addresses
 * already-sealed commits were made under, and the tests of those registers
 * carry the addresses as data. A grep for the string would fail all of them —
 * which is this estate's own rule that a test reading prose punishes an
 * explanation, pointed one field over. The last test below pins that
 * distinction.
 *
 * The population is derived from the tree rather than listed, so a workflow
 * added later is covered without a second edit, and each half carries a floor
 * that FAILS rather than passes when the count drops: a walk that finds
 * nothing reports a clean repository and reads exactly like one.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Build output, vendored trees and caches carry copies nobody edits. */
const PRUNE = new Set(['node_modules', 'dist', 'dist-cjs', '.next', 'coverage', '.git', 'out', 'vendor'])

/** Every source file under `dir` that could configure a committer. */
function walk(dir, exts) {
  const found = []
  let entries
  try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return found }
  for (const e of entries) {
    if (e.isDirectory()) {
      if (PRUNE.has(e.name)) continue
      found.push(...walk(join(dir, e.name), exts))
      continue
    }
    if (exts.some((x) => e.name.endsWith(x))) found.push(join(dir, e.name))
  }
  return found
}

/**
 * Every address any file in this repository sets as a commit identity.
 *
 * Three ways to set one, all of them counted: `git config user.email`,
 * `git -c user.email=`, and the environment variables git reads
 * (`GIT_AUTHOR_EMAIL` / `GIT_COMMITTER_EMAIL`). A workflow that reaches for a
 * fourth is a workflow this check cannot see, which is why the floors below
 * fail rather than pass when the count drops.
 */
const SETTERS = [
  /git\s+config\s+(?:--\w+\s+)*user\.email\s+["']?([^"'\s]+)/g,
  /git\s+-c\s+user\.email=["']?([^"'\s]+)/g,
  /GIT_(?:AUTHOR|COMMITTER)_EMAIL\s*[:=]\s*["']?([^"'\s]+)/g,
]

function identitiesIn(text) {
  const found = []
  for (const re of SETTERS) for (const m of text.matchAll(re)) found.push(m[1])
  return found
}

const FILES = [
  ...walk(join(ROOT, '.github', 'workflows'), ['.yml', '.yaml']),
  ...walk(join(ROOT, 'src'), ['.ts', '.mjs']),
  ...walk(join(ROOT, 'scripts'), ['.mjs', '.ts']),
]

/** `{ file, address }` for every identity set anywhere in the tree. */
const settings = FILES.flatMap((path) => {
  const text = readFileSync(path, 'utf8')
  return identitiesIn(text).map((address) => ({ file: relative(ROOT, path), address }))
})

/**
 * A `users.noreply.github.com` address GitHub can bind to a human account.
 *
 * Safe: a local part carrying `[bot]` (no GitHub username may contain a
 * bracket, so the address cannot be issued to a person) or one prefixed with
 * an account's own numeric id, which is what makes the owner's own
 * `121371508+…` addresses a deliberate self-attribution rather than a
 * collision. Anything else at that host is a username somebody may hold.
 */
export function collidesWithAnAccount(address) {
  const a = String(address).toLowerCase().trim()
  if (!a.endsWith('@users.noreply.github.com')) return false
  const local = a.slice(0, a.lastIndexOf('@'))
  if (local.includes('[bot]')) return false
  if (/^\d+\+/.test(local)) return false
  return true
}

test('the walk found the identities, so this cannot pass vacuously', () => {
  assert.ok(
    settings.length >= 2,
    `only ${settings.length} commit identities found across ${FILES.length} files — ` +
      `has the \`git config user.email\` shape moved? A check that finds nothing ` +
      `reports a clean repository and reads exactly like one.`,
  )
})

test('every half of the population is read, so none can rot out of the walk', () => {
  const workflows = settings.filter((s) => s.file.startsWith('.github/workflows/'))
  assert.ok(workflows.length >= 2, `only ${workflows.length} commit identities under .github/workflows/ — has the emitter shape moved?`)
})

for (const { file, address } of settings) {
  test(`${file} does not commit as a GitHub account it does not own (${address})`, () => {
    assert.ok(
      !collidesWithAnAccount(address),
      `${file} commits under ${address}.\n` +
        `GitHub binds <username>@users.noreply.github.com to whoever owns that ` +
        `exact username, so these commits are attributed to a real account this ` +
        `estate does not control — and a host's git integration reads that ` +
        `attribution as a collaborator to invite. flashy-network lost five days ` +
        `of production deploys to exactly this.\n` +
        `Commit as 41898282+github-actions[bot]@users.noreply.github.com instead: ` +
        `a username cannot contain a bracket, so that address can never be a ` +
        `person's.`,
    )
  })
}

test('the rule is about setting an identity, not about the string appearing', () => {
  // `.shiplog/config.json`'s `authors` map has to go on recognising the
  // addresses already-sealed commits were made under; a grep-shaped check
  // would fail it and the fix would be to forget the history.
  const register = readFileSync(join(ROOT, '.shiplog', 'config.json'), 'utf8')
  assert.match(
    register,
    /users\.noreply\.github\.com/,
    '.shiplog/config.json no longer names the addresses sealed commits were made under — history would re-attribute to a person',
  )
  assert.equal(
    identitiesIn(register).length,
    0,
    '.shiplog/config.json sets no commit identity, so it is correctly out of this rule\'s scope',
  )
})
