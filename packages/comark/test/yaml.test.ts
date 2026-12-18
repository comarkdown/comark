import { describe, expect, it } from 'vitest'
import { YAMLException } from 'js-yaml'
import { parseMarkdown } from '../src/index'
import { parseYaml, stringifyYaml } from '../src/utils/yaml'

describe('parseYaml', () => {
  describe('empty documents resolve to undefined', () => {
    it('returns undefined for an empty string', () => {
      expect(parseYaml('')).toBeUndefined()
    })

    it('returns undefined for spaces only', () => {
      expect(parseYaml('   ')).toBeUndefined()
    })

    it('returns undefined for a tab', () => {
      expect(parseYaml('\t')).toBeUndefined()
    })

    it('returns undefined for mixed whitespace', () => {
      expect(parseYaml('\t\n ')).toBeUndefined()
    })

    it('returns undefined for newlines only', () => {
      expect(parseYaml('\n\n')).toBeUndefined()
    })

    it('returns undefined for a single comment line', () => {
      expect(parseYaml('# only a comment')).toBeUndefined()
    })

    it('returns undefined for multiple comment lines', () => {
      expect(parseYaml('# first comment\n# second comment\n')).toBeUndefined()
    })
  })

  describe('valid YAML parses normally', () => {
    it('parses a flat mapping', () => {
      expect(parseYaml('a: 1\nb: two')).toEqual({ a: 1, b: 'two' })
    })

    it('parses nested objects and arrays', () => {
      const yaml = `title: Nested
meta:
  description: A description
  keywords:
    - one
    - two`
      expect(parseYaml(yaml)).toEqual({
        title: 'Nested',
        meta: {
          description: 'A description',
          keywords: ['one', 'two'],
        },
      })
    })
  })

  describe('falsy scalar documents are preserved, not coerced', () => {
    it('returns the number 0 for a bare "0" document', () => {
      expect(parseYaml('0')).toBe(0)
    })

    it('returns false for a bare "false" document', () => {
      expect(parseYaml('false')).toBe(false)
    })

    it('returns null for a bare "null" document', () => {
      expect(parseYaml('null')).toBeNull()
    })
  })

  describe('malformed YAML still throws', () => {
    it('throws on an unterminated flow sequence', () => {
      expect(() => parseYaml('foo: [1,2')).toThrow()
    })

    it('throws on a structural indentation error', () => {
      expect(() =>
        parseYaml(`foo:
  bar: 1
 baz: 2`)
      ).toThrow()
    })

    it('throws when the input contains more than one document', () => {
      expect(() => parseYaml('x: 1\n---\ny: 2')).toThrow()
    })
  })

  describe('YAML aliases are disabled', () => {
    const fanOut = (levels: number, width: number) => {
      let yaml = 'l0: &l0 { p: x }\n'
      for (let i = 1; i <= levels; i++) {
        const refs = Array.from({ length: width }, (_, j) => `a${j}: *l${i - 1}`).join(', ')
        yaml += `l${i}: &l${i} { ${refs} }\n`
      }
      return yaml
    }

    it('rejects a scalar alias', () => {
      expect(() => parseYaml('a: &s hello\nb: *s')).toThrow(YAMLException)
    })

    it('rejects an object alias', () => {
      expect(() => parseYaml('a: &a { x: 1 }\nb: *a')).toThrow(YAMLException)
    })

    it('rejects an array alias', () => {
      expect(() => parseYaml('a: &a [1, 2]\nb: *a')).toThrow(YAMLException)
    })

    it('rejects aliases in sequences', () => {
      expect(() => parseYaml('- &a { x: 1 }\n- *a')).toThrow(YAMLException)
    })

    it('rejects circular aliases', () => {
      expect(() => parseYaml('a: &a\n  self: *a')).toThrow(YAMLException)
      expect(() => parseYaml('&a\nself: *a')).toThrow(YAMLException)
      expect(() => parseYaml('a: &a [1, *a]')).toThrow(YAMLException)
      expect(() => parseYaml('a: &a { b: &b { c: &c { d: [*a] } } }')).toThrow(YAMLException)
    })

    it('rejects a billion-laughs style document quickly', () => {
      const yaml = [
        'a: &a ["lol","lol","lol","lol","lol","lol","lol","lol","lol"]',
        'b: &b [*a,*a,*a,*a,*a,*a,*a,*a,*a]',
        'c: &c [*b,*b,*b,*b,*b,*b,*b,*b,*b]',
        'd: &d [*c,*c,*c,*c,*c,*c,*c,*c,*c]',
        'e: &e [*d,*d,*d,*d,*d,*d,*d,*d,*d]',
        'f: &f [*e,*e,*e,*e,*e,*e,*e,*e,*e]',
        'g: &g [*f,*f,*f,*f,*f,*f,*f,*f,*f]',
        'h: &h [*g,*g,*g,*g,*g,*g,*g,*g,*g]',
        'i: &i [*h,*h,*h,*h,*h,*h,*h,*h,*h]',
      ].join('\n')
      const start = performance.now()
      expect(() => parseYaml(yaml)).toThrow(YAMLException)
      expect(performance.now() - start).toBeLessThan(500)
    })

    it('rejects a deep nested alias DAG quickly', () => {
      const start = performance.now()
      expect(() => parseYaml(fanOut(15, 9))).toThrow(YAMLException)
      expect(performance.now() - start).toBeLessThan(500)
    })

    it('rejects a wide fan-out of one large object quickly', () => {
      const big = Array.from({ length: 3000 }, (_, i) => `  k${i}: {x: 1}`).join('\n')
      const refs = Array.from({ length: 3000 }, (_, i) => `r${i}: *a`).join('\n')
      const start = performance.now()
      expect(() => parseYaml(`big: &a\n${big}\n${refs}`)).toThrow(YAMLException)
      expect(performance.now() - start).toBeLessThan(500)
    })

    it('still allows anchors that are never referenced', () => {
      expect(parseYaml('a: &a { x: 1 }\nb: { y: 2 }')).toEqual({ a: { x: 1 }, b: { y: 2 } })
    })

    it('parses large alias-free documents', () => {
      const items = Array.from({ length: 50_000 }, (_, i) => `- { id: ${i}, tags: [a, b] }`).join('\n')
      const result = parseYaml(`items:\n${items.replace(/^/gm, '  ')}`)!
      expect(result.items).toHaveLength(50_000)
    })
  })
})

describe('stringifyYaml', () => {
  it('inlines shared references instead of emitting aliases', () => {
    const shared = { x: 1 }
    const list = [1, 2]
    const data = { a: shared, b: shared, c: list, d: list }
    const yaml = stringifyYaml(data)
    expect(yaml).not.toMatch(/[&*]ref_/)
    expect(parseYaml(yaml)).toEqual({ a: { x: 1 }, b: { x: 1 }, c: [1, 2], d: [1, 2] })
  })
})

describe('component block YAML props', () => {
  const block = (yaml: string) => `::box\n---\n${yaml}\n---\nhi\n::`

  it('rejects aliased props', async () => {
    await expect(parseMarkdown(block('k: &k [1, 2]\nm: *k'))).rejects.toThrow(YAMLException)
    await expect(parseMarkdown(block('o: &o { a: 1 }\np: *o'))).rejects.toThrow(YAMLException)
  })

  it('rejects a circular alias', async () => {
    await expect(parseMarkdown(block('a: &a\n  self: *a'))).rejects.toThrow(YAMLException)
    await expect(parseMarkdown(block('a: &a [1, *a]'))).rejects.toThrow(YAMLException)
  })

  it('rejects a large alias expansion quickly', async () => {
    const big = Array.from({ length: 200 }, (_, i) => `  k${i}: 1`).join('\n')
    const refs = Array.from({ length: 100 }, (_, i) => `r${i}: *a`).join('\n')
    const start = performance.now()
    await expect(parseMarkdown(block(`big: &a\n${big}\n${refs}`))).rejects.toThrow(YAMLException)
    expect(performance.now() - start).toBeLessThan(500)
  })

  it('still serializes alias-free arrays and objects as JSON bindings', async () => {
    const doc = await parseMarkdown(block('k: [1, 2]\no: { a: 1 }'))
    expect(doc.nodes).toEqual([['box', { ':k': [1, 2], ':o': { a: 1 } }, 'hi']])
  })
})
