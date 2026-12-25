import { describe, expect, it } from 'vitest'
import { parseMarkdown } from '../src/index'
import punctuation from '../src/plugins/punctuation'

describe('punctuation plugin', () => {
  it('should convert straight double quotes to smart quotes', async () => {
    const md = 'She said "hello world" to him.'
    const tree = await parseMarkdown(md, { plugins: [punctuation()] })

    const text = flattenText(tree.nodes)
    expect(text).toContain('\u201C') // left double quote
    expect(text).toContain('\u201D') // right double quote
    expect(text).not.toContain('"')
  })

  it('should convert straight single quotes to smart quotes', async () => {
    const md = "She said 'hello' to him."
    const tree = await parseMarkdown(md, { plugins: [punctuation()] })

    const text = flattenText(tree.nodes)
    expect(text).toContain('\u2018') // left single quote
    expect(text).toContain('\u2019') // right single quote
  })

  it('should handle apostrophes in contractions', async () => {
    const md = "don't won't can't"
    const tree = await parseMarkdown(md, { plugins: [punctuation()] })

    const text = flattenText(tree.nodes)
    // Apostrophes should become right single quote
    expect(text).toContain('don\u2019t')
    expect(text).toContain('won\u2019t')
    expect(text).toContain('can\u2019t')
  })

  it('should convert -- to en-dash', async () => {
    const md = 'pages 10--20'
    const tree = await parseMarkdown(md, { plugins: [punctuation()] })

    const text = flattenText(tree.nodes)
    expect(text).toContain('\u2013') // en-dash
    expect(text).not.toContain('--')
  })

  it('should convert --- to em-dash', async () => {
    const md = 'hello --- world'
    const tree = await parseMarkdown(md, { plugins: [punctuation()] })

    const text = flattenText(tree.nodes)
    expect(text).toContain('\u2014') // em-dash
  })

  it('should convert ... to ellipsis', async () => {
    const md = 'wait for it...'
    const tree = await parseMarkdown(md, { plugins: [punctuation()] })

    const text = flattenText(tree.nodes)
    expect(text).toContain('\u2026') // ellipsis
    expect(text).not.toContain('...')
  })

  it('should normalize multiple dots to ellipsis', async () => {
    const md = 'hmm..... really.......'
    const tree = await parseMarkdown(md, { plugins: [punctuation()] })

    const text = flattenText(tree.nodes)
    // Any run of 2+ dots becomes ellipsis
    expect(text).toBe('hmm\u2026 really\u2026')
  })

  it('should collapse ?.... to ?..', async () => {
    const md = 'what?.... really!....'
    const tree = await parseMarkdown(md, { plugins: [punctuation()] })

    const text = flattenText(tree.nodes)
    expect(text).toContain('what?..') // ? followed by ..
    expect(text).toContain('really!..') // ! followed by ..
  })

  it('should convert (c) to copyright symbol', async () => {
    const md = 'Copyright (c) 2024'
    const tree = await parseMarkdown(md, { plugins: [punctuation()] })

    const text = flattenText(tree.nodes)
    expect(text).toContain('\u00A9')
  })

  it('should convert (r) to registered symbol', async () => {
    const md = 'Product(r) name'
    const tree = await parseMarkdown(md, { plugins: [punctuation()] })

    const text = flattenText(tree.nodes)
    expect(text).toContain('\u00AE')
  })

  it('should convert (tm) to trademark symbol', async () => {
    const md = 'Brand(tm) value'
    const tree = await parseMarkdown(md, { plugins: [punctuation()] })

    const text = flattenText(tree.nodes)
    expect(text).toContain('\u2122')
  })

  it('should convert +- to plus-minus symbol', async () => {
    const md = 'tolerance: +-5%'
    const tree = await parseMarkdown(md, { plugins: [punctuation()] })

    const text = flattenText(tree.nodes)
    expect(text).toContain('\u00B1')
  })

  it('should NOT transform text inside code elements', async () => {
    const md = 'text `"hello" -- world...` more text'
    const tree = await parseMarkdown(md, { plugins: [punctuation()] })

    const code = findNode(tree.nodes, 'code')
    expect(code).toBeTruthy()
    const codeText = flattenText([code])
    expect(codeText).toContain('"')
    expect(codeText).toContain('--')
    expect(codeText).toContain('...')
  })

  it('should NOT transform text inside pre elements', async () => {
    const md = '```\n"hello" -- world...\n```'
    const tree = await parseMarkdown(md, { plugins: [punctuation()] })

    const pre = findNode(tree.nodes, 'pre')
    expect(pre).toBeTruthy()
    const preText = flattenText([pre])
    expect(preText).toContain('"')
    expect(preText).toContain('--')
  })

  it('should respect disabled options', async () => {
    const md = '"hello" -- world... (c)'
    const tree = await parseMarkdown(md, {
      plugins: [punctuation({ quotes: false, dashes: false, ellipsis: false, symbols: false })],
    })

    const text = flattenText(tree.nodes)
    expect(text).toContain('"')
    expect(text).toContain('--')
    expect(text).toContain('...')
    expect(text).toContain('(c)')
  })

  it('should normalize repeated question marks', async () => {
    const md = 'what???? really????'
    const tree = await parseMarkdown(md, { plugins: [punctuation()] })

    const text = flattenText(tree.nodes)
    expect(text).toBe('what??? really???')
  })

  it('should normalize repeated exclamation marks', async () => {
    const md = 'wow!!!!! amazing!!!!!'
    const tree = await parseMarkdown(md, { plugins: [punctuation()] })

    const text = flattenText(tree.nodes)
    expect(text).toBe('wow!!! amazing!!!')
  })

  it('should collapse repeated commas', async () => {
    const md = 'one,, two,,, three'
    const tree = await parseMarkdown(md, { plugins: [punctuation()] })

    const text = flattenText(tree.nodes)
    expect(text).toBe('one, two, three')
  })

  it('should not normalize 3 or fewer repeated punctuation', async () => {
    const md = 'what??? really!!! ok'
    const tree = await parseMarkdown(md, { plugins: [punctuation()] })

    const text = flattenText(tree.nodes)
    expect(text).toBe('what??? really!!! ok')
  })

  it('should face quotes by the text before them across inline elements', async () => {
    const cases: [string, string][] = [
      ['She said "**hello**" twice', 'She said \u201Chello\u201D twice'],
      ['"[link](https://a.b)"', '\u201Clink\u201D'],
      ["'`a`'", '\u2018a\u2019'],
      ["**Anna**'s book", 'Anna\u2019s book'],
      ['"***hello***"', '\u201Chello\u201D'],
      ['*a* "b"', 'a \u201Cb\u201D'],
      ['**"hello"**', '\u201Chello\u201D'],
      ['"![logo](/a.png)" "b"', '\u201C\u201D \u201Cb\u201D'],
      ['`a\u00A0`"b"', 'a\u00A0\u201Cb\u201D'],
      ['before <div>x</div>\n"after"', 'before x\u201Cafter\u201D'],
    ]
    for (const [md, expected] of cases) {
      const tree = await parseMarkdown(md, { plugins: [punctuation()] })
      expect(flattenText(tree.nodes)).toBe(expected)
    }
  })

  it('should support locale-aware quotes with string', async () => {
    const md = '"Hello" and \'world\''
    const tree = await parseMarkdown(md, { plugins: [punctuation({ quotes: '\u00AB\u00BB\u201E\u201C' })] })

    const text = flattenText(tree.nodes)
    expect(text).toContain('\u00AB') // «
    expect(text).toContain('\u00BB') // »
    expect(text).toContain('\u201E') // „
  })

  it('should support locale-aware quotes with array (French with nbsp)', async () => {
    const md = '"Hello"'
    const tree = await parseMarkdown(md, {
      plugins: [punctuation({ quotes: ['\u00AB\u00A0', '\u00A0\u00BB', '\u2039\u00A0', '\u00A0\u203A'] })],
    })

    const text = flattenText(tree.nodes)
    expect(text).toContain('\u00AB\u00A0') // « + nbsp
    expect(text).toContain('\u00A0\u00BB') // nbsp + »
  })

  it('should allow disabling normalize independently', async () => {
    const md = 'what???? test,, end'
    const tree = await parseMarkdown(md, { plugins: [punctuation({ normalize: false })] })

    const text = flattenText(tree.nodes)
    expect(text).toContain('????')
    expect(text).toContain(',,')
  })

  it('should handle mixed content with formatting', async () => {
    const md = '"Hello **bold** world"'
    const tree = await parseMarkdown(md, { plugins: [punctuation()] })

    const text = flattenText(tree.nodes)
    expect(text).toContain('\u201C')
    expect(text).toContain('\u201D')
  })
})

function flattenText(nodes: any[]): string {
  let text = ''
  for (const node of nodes) {
    if (typeof node === 'string') {
      text += node
    } else if (Array.isArray(node) && node.length > 2) {
      text += flattenText(node.slice(2))
    }
  }
  return text
}

function findNode(nodes: any[], tag: string): any {
  for (const node of nodes) {
    if (Array.isArray(node) && node[0] === tag) return node
    if (Array.isArray(node) && node.length > 2) {
      const found = findNode(node.slice(2), tag)
      if (found) return found
    }
  }
  return null
}
