import { test } from 'vitest'
import { autoCloseMarkdown } from 'comark'
import { linkSyntaxMarkdown, toStreamChunks } from './fixtures.ts'

// Hoisted so the benchmark loop does not pay a module export getter per call.
const autoClose = autoCloseMarkdown
const linksDoc = linkSyntaxMarkdown

const linkChunks = toStreamChunks(linksDoc, 24)

/**
 * A destination opened and never closed, for every `](` in the document, so each
 * scan runs into its nesting bound until the document's scan budget is spent.
 */
const unclosedDestinations = (n: number): string => '[a](b_('.repeat(n)

/** Replays a stream from scratch: every chunk runs auto-close on a longer prefix. */
function replay(chunks: string[]): void {
  for (const chunk of chunks) autoClose(chunk, { dropTrailingOpeners: true })
}

// Warm the scanners and the JIT at module load so samples measure steady state.
autoClose(linksDoc)
replay(linkChunks)
for (const n of [250, 1000, 4000]) autoClose(unclosedDestinations(n))

test('auto-close link destinations', async ({ bench }) => {
  await bench.compare(
    // Complete links: nothing to heal, but every `](` still scans its
    // destination, which is the cost the CommonMark-aware scan adds to a
    // document that is already finished.
    bench('complete links', () => {
      autoClose(linksDoc)
    }),
    // Streaming: each prefix ends inside a link, so the tail is healed, or left
    // alone until its `)` arrives.
    bench('streamed link document', () => {
      replay(linkChunks)
    }),
    // A document that is nothing but unclosed destinations: the scan budget is
    // what keeps this from rescanning the same text once per `](`.
    bench('unclosed destinations', () => {
      autoClose(unclosedDestinations(1000))
    })
  )
})

test('auto-close link scan scaling', async ({ bench }) => {
  // Destination scanning is charged against a per-document budget, so 4x the
  // input must stay close to 4x the time. A quadratic scan shows up as a jump
  // between these three.
  await bench.compare(
    bench('unclosed destinations x250', () => {
      autoClose(unclosedDestinations(250))
    }),
    bench('unclosed destinations x1000', () => {
      autoClose(unclosedDestinations(1000))
    }),
    bench('unclosed destinations x4000', () => {
      autoClose(unclosedDestinations(4000))
    })
  )
})
