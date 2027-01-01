import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The prose that describes this package, held to the package.
 *
 * `invariants.test.ts` keeps docs/INVARIANTS.md honest about the suite and
 * `releases.test.ts` keeps RELEASES.md honest about package.json. Nothing held
 * the README or the CHANGELOG, which is how two things came to be said that the
 * tree contradicts:
 *
 *  - README told readers "Six guarantees" are numbered in docs/INVARIANTS.md,
 *    which numbers more than six.
 *  - CHANGELOG stopped at 0.8.0 while package.json declared 1.0.0, so the one
 *    place a consumer looks for "what changed" omitted the release that added
 *    the runtime Minor check, the chain-head guard and SELF_TRANSFER.
 *
 * Every figure below is derived from the tree. None is typed here.
 */

const root = join(__dirname, '..')
const read = (...p: string[]) => readFileSync(join(root, ...p), 'utf8')

const WORDS: Readonly<Record<string, number>> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
}

describe('README: the invariants', () => {
  it('states no count of the numbered invariants other than the number docs/INVARIANTS.md actually numbers', () => {
    const numbered = [...read('docs', 'INVARIANTS.md').matchAll(/^## I-\d+ · /gm)].length
    expect(numbered, 'docs/INVARIANTS.md numbers no invariants').toBeGreaterThan(0)

    const paragraphs = read('README.md').split(/\n\s*\n/).filter((p) => p.includes('INVARIANTS.md'))
    expect(paragraphs.length, 'README no longer points at docs/INVARIANTS.md').toBeGreaterThan(0)

    for (const paragraph of paragraphs) {
      for (const match of paragraph.matchAll(/\b(\d+|[A-Za-z]+) (?:guarantees|invariants)\b/g)) {
        const claimed = /^\d+$/.test(match[1] ?? '') ? Number(match[1]) : WORDS[(match[1] ?? '').toLowerCase()]
        if (claimed === undefined) continue
        expect(claimed, `README says "${match[0]}" but docs/INVARIANTS.md numbers ${numbered}`).toBe(numbered)
      }
    }
  })
})

describe('CHANGELOG', () => {
  it('has a section for the version package.json declares', () => {
    const { version } = JSON.parse(read('package.json')) as { version: string }
    const heading = new RegExp(`^## \\[${version.replaceAll('.', '\\.')}\\]`, 'm')
    expect(heading.test(read('CHANGELOG.md')), `CHANGELOG.md has no "## [${version}]" section`).toBe(true)
  })

  it('has a section for every version RELEASES.md records, so no release goes unexplained', () => {
    const recorded = [...read('RELEASES.md').matchAll(/^\|\s*(\d+\.\d+\.\d+)\s*\|/gm)].map((m) => m[1] ?? '')
    expect(recorded.length, 'RELEASES.md records no versions').toBeGreaterThan(0)

    const changelog = read('CHANGELOG.md')
    const missing = recorded.filter(
      (v) => !new RegExp(`^## \\[${v.replaceAll('.', '\\.')}\\]`, 'm').test(changelog),
    )
    expect(missing, `CHANGELOG.md has no section for: ${missing.join(', ')}`).toEqual([])
  })
})

/**
 * The package's own name, held to the documents that state it.
 *
 * This package has been renamed three times — @flashy, @flashylabs, @flashyos,
 * @flashynetwork — and on the third rename `package.json` moved and the prose
 * did not. CLAUDE.md went on titling the package `@flashyos/ledger` for weeks
 * after `@flashynetwork/ledger@2.0.0` was on the registry, and nothing went
 * red, because a rename has no code path that fails: a stale name in prose
 * just quietly tells every adopter the wrong thing.
 *
 * It is checked HERE, in the file that holds prose to the tree, and not by
 * widening `tests/package-scope.test.ts`'s text sweep, which is the obvious
 * move and the wrong one. That sweep forbids the old scope's text outright and
 * keeps an allowlist of the files permitted to say it. CLAUDE.md, RELEASES.md
 * and CHANGELOG.md all now carry the rename trail ON PURPOSE — dated rows
 * naming every prior scope — so sweeping them would fail a file for explaining
 * the very thing the sweep is about. A test that reads prose punishes an
 * explanation; this estate has nine recorded instances of that mistake and
 * does not need a tenth.
 *
 * So the assertions below are narrow, structural, and derived from
 * `package.json` rather than typed:
 *
 *  - an H1 is a document's IDENTITY claim. If it names a package whose
 *    basename is ours, it must name ours exactly. A heading naming no package
 *    passes; a heading naming a genuinely different package (`@flashyos/verify`
 *    on the roadmap, say) passes.
 *  - an `npm install` inside a fenced block is BEHAVIOUR a reader copies. If it
 *    installs a package whose basename is ours, it must install ours exactly.
 *
 * Rename the package in `package.json` and both fail until the documents
 * follow, which is the half that was missing.
 */
describe("the package's own name", () => {
  const { name: packageName } = JSON.parse(read('package.json')) as { name: string }
  const basename = packageName.slice(packageName.lastIndexOf('/') + 1)
  expect(basename, 'package.json declares no name').toBeTruthy()

  /** Any `@scope/<our basename>`, with an optional `@version` suffix. */
  const sameBasename = new RegExp(`@[A-Za-z0-9._-]+/${basename}(?![A-Za-z0-9._-])`, 'g')

  // Generated files are excluded: DEVLOG.md is derived from commit history by
  // vendor-shiplog and docs/README.md by estate-doc-index, so a failure in
  // either could only be fixed by rewriting history or by hand-editing an
  // output the next run discards.
  const GENERATED = new Set(['DEVLOG.md', join('docs', 'README.md')])
  const SKIP_DIRS = new Set(['node_modules', 'dist', 'dist-cjs', 'coverage', '.git'])

  function markdownFiles(dir: string = root): string[] {
    const found: string[] = []
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) found.push(...markdownFiles(join(dir, entry.name)))
      } else if (entry.name.endsWith('.md')) {
        const rel = relative(root, join(dir, entry.name))
        if (!GENERATED.has(rel)) found.push(rel)
      }
    }
    return found
  }

  const docs = markdownFiles().map((rel) => ({ rel, text: read(...rel.split(sep)) }))

  it('is what every document that titles itself after the package says it is', () => {
    expect(docs.length, 'found no markdown documents to read').toBeGreaterThan(5)

    const titled: string[] = []
    const wrong: string[] = []
    for (const { rel, text } of docs) {
      const h1 = /^#[ \t]+(.+)$/m.exec(text)?.[1]
      if (!h1) continue
      for (const [named] of h1.matchAll(sameBasename)) {
        titled.push(rel)
        if (named !== packageName) wrong.push(`${rel}: "${h1.trim()}" names ${named}`)
      }
    }

    // A rotted regex reads exactly like a repository whose titles are all
    // correct, so the floor is asserted rather than assumed.
    expect(titled.length, 'no document titles itself after this package at all').toBeGreaterThan(0)
    expect(wrong, `package.json declares ${packageName}; these titles disagree:\n${wrong.join('\n')}`).toEqual([])
  })

  it('is what every documented install command installs', () => {
    const installs: string[] = []
    const wrong: string[] = []
    for (const { rel, text } of docs) {
      for (const [, args] of text.matchAll(/\bnpm (?:install|i|add)\b([^\n]*)/g)) {
        for (const arg of (args ?? '').split(/\s+/).filter(Boolean)) {
          const bare = arg.replace(/^["'`]|["'`]$/g, '')
          if (!sameBasename.test(bare)) continue
          sameBasename.lastIndex = 0
          const withoutVersion = bare.replace(/(?<=.)@[^@/]*$/, '')
          installs.push(`${rel}: npm install ${bare}`)
          if (withoutVersion !== packageName) {
            wrong.push(`${rel}: "npm install ${bare}" does not install ${packageName}`)
          }
        }
      }
    }

    expect(installs.length, 'no document shows how to install this package').toBeGreaterThan(0)
    expect(wrong, `these install commands name the wrong package:\n${wrong.join('\n')}`).toEqual([])
  })
})
