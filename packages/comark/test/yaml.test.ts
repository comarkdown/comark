import { describe, expect, it } from 'vitest'
import { YAMLException } from 'js-yaml'
import { parseMarkdown } from '../src/index'
import { parseYaml } from '../src/utils/yaml'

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

  describe('alias hardening', () => {
    const fanOut = (levels: number, width: number) => {
      let yaml = 'l0: &l0 { p: x }\n'
      for (let i = 1; i <= levels; i++) {
        const refs = Array.from({ length: width }, (_, j) => `a${j}: *l${i - 1}`).join(', ')
        yaml += `l${i}: &l${i} { ${refs} }\n`
      }
      return yaml
    }

    describe('circular aliases', () => {
      it('rejects an object that references itself', () => {
        expect(() => parseYaml('a: &a\n  self: *a')).toThrow(YAMLException)
        expect(() => parseYaml('a: &a\n  self: *a')).toThrow(/circular/i)
      })

      it('rejects a root object that references itself', () => {
        expect(() => parseYaml('&a\nself: *a')).toThrow(/circular/i)
      })

      it('rejects an array that contains itself', () => {
        expect(() => parseYaml('a: &a [1, *a]')).toThrow(YAMLException)
      })

      it('rejects a self-reference under an array-index-like key', () => {
        expect(() => parseYaml('a: &a\n  b: 1\n  "0": *a')).toThrow(/circular/i)
        expect(() => parseYaml('a: &a\n  "0": *a\n  b: 1')).toThrow(/circular/i)
      })

      it('rejects mutual cycles between objects', () => {
        expect(() => parseYaml('a: &a\n  b: &b\n    back: *a')).toThrow(YAMLException)
      })

      it('rejects mutual cycles between an object and an array', () => {
        expect(() => parseYaml('a: &a\n  list: &l [1, *a]')).toThrow(YAMLException)
      })

      it('rejects a deep indirect cycle', () => {
        expect(() => parseYaml('a: &a { b: &b { c: &c { d: [*a] } } }')).toThrow(/circular/i)
      })
    })

    describe('alias expansion cap', () => {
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
        expect(() => parseYaml(yaml)).toThrow(/alias expansion/i)
        expect(performance.now() - start).toBeLessThan(500)
      })

      it('rejects a deep nested alias DAG quickly', () => {
        const start = performance.now()
        expect(() => parseYaml(fanOut(15, 9))).toThrow(/alias expansion/i)
        expect(performance.now() - start).toBeLessThan(500)
      })

      it('rejects a wide fan-out of one large object', () => {
        const big = Array.from({ length: 3000 }, (_, i) => `  k${i}: {x: 1}`).join('\n')
        const refs = Array.from({ length: 3000 }, (_, i) => `r${i}: *a`).join('\n')
        expect(() => parseYaml(`big: &a\n${big}\n${refs}`)).toThrow(/alias expansion/i)
      })

      it('counts values nested inside the aliased subtree', () => {
        // Each alias expands 1 container + 5 scalars = 6 values.
        const yaml = 'a: &a [1, 2, 3, 4, 5]\nb: *a\nc: *a'
        expect(parseYaml(yaml, { maxAliasExpansion: 12 })).toBeDefined()
        expect(() => parseYaml(yaml, { maxAliasExpansion: 11 })).toThrow(YAMLException)
      })

      it('honors a custom cap', () => {
        const yaml = 'a: &a [1, 2, 3]\nb: *a'
        expect(() => parseYaml(yaml, { maxAliasExpansion: 2 })).toThrow(/alias expansion/i)
        expect(parseYaml(yaml, { maxAliasExpansion: 100 })).toEqual({ a: [1, 2, 3], b: [1, 2, 3] })
      })

      it('allows a larger expansion when the cap is raised', () => {
        const big = Array.from({ length: 3000 }, (_, i) => `  k${i}: 1`).join('\n')
        const yaml = `big: &a\n${big}\nr1: *a\nr2: *a\nr3: *a\nr4: *a`
        expect(() => parseYaml(yaml)).toThrow(YAMLException)
        const result = parseYaml(yaml, { maxAliasExpansion: 100_000 })!
        expect(Object.keys(result.r4 as object)).toHaveLength(3000)
      })

      it('does not count scalar-only documents or alias-free values', () => {
        const items = Array.from({ length: 50_000 }, (_, i) => `- { id: ${i}, tags: [a, b] }`).join('\n')
        const result = parseYaml(`items:\n${items.replace(/^/gm, '  ')}`)!
        expect(result.items).toHaveLength(50_000)
      })

      it('does not count a cap of zero against alias-free documents', () => {
        expect(parseYaml('a: [1, 2]\nb: { c: 1 }', { maxAliasExpansion: 0 })).toEqual({ a: [1, 2], b: { c: 1 } })
      })
    })

    describe('independent clones', () => {
      it('clones aliased objects', () => {
        const result = parseYaml('a: &a\n  x: 1\nb: *a')!
        expect(result.a).toEqual({ x: 1 })
        expect(result.b).toEqual({ x: 1 })
        expect(result.a).not.toBe(result.b)
        ;(result.b as any).x = 2
        expect(result.a).toEqual({ x: 1 })
      })

      it('clones aliased arrays', () => {
        const result = parseYaml('a: &a [1, 2]\nb: *a')!
        expect(result.a).not.toBe(result.b)
        ;(result.b as unknown[]).push(3)
        expect(result.a).toEqual([1, 2])
      })

      it('clones nested aliased structures at every level', () => {
        const result = parseYaml('a: &a\n  inner: &i [1]\n  list: [*i]\nb: *a')! as any
        expect(result.b).toEqual({ inner: [1], list: [[1]] })
        expect(result.b.inner).not.toBe(result.a.inner)
        expect(result.b.list[0]).not.toBe(result.b.inner)
        expect(result.a.list[0]).not.toBe(result.a.inner)
      })

      it('clones when the alias key sorts before its anchor in JS key order', () => {
        // Integer-like keys iterate first, so the alias is visited before the anchor.
        const result = parseYaml('z: &a\n  x: 1\n"0": *a')! as any
        expect(result['0']).toEqual({ x: 1 })
        expect(result.z).toEqual({ x: 1 })
        expect(result['0']).not.toBe(result.z)
      })

      it('clones aliases in sequences', () => {
        const result = parseYaml('- &a { x: 1 }\n- *a\n- *a') as any
        expect(result[0]).not.toBe(result[1])
        expect(result[1]).not.toBe(result[2])
      })

      it('keeps `__proto__` keys as own data properties when cloning', () => {
        const result = parseYaml('a: &a\n  "__proto__": { polluted: true }\n  x: 1\nb: *a')! as any
        expect(Object.getPrototypeOf(result.b)).toBe(Object.prototype)
        expect(Object.prototype.hasOwnProperty.call(result.b, '__proto__')).toBe(true)
        expect(result.b.polluted).toBeUndefined()
        expect(({} as any).polluted).toBeUndefined()
        expect(Object.keys(result.b)).toEqual(['__proto__', 'x'])
      })

      it('clones a deeply nested aliased structure without stack overflow', () => {
        const depth = 5000
        const yaml = `a: &a ${'['.repeat(depth)}1${']'.repeat(depth)}\nb: *a`
        let result: any
        try {
          result = parseYaml(yaml, { maxAliasExpansion: 100_000 })
        } catch (error) {
          // js-yaml itself recurses on flow collections; only fail if our code overflowed.
          expect(String(error)).not.toMatch(/call stack/i)
          return
        }
        let node = result.b
        for (let i = 0; i < depth; i++) node = node[0]
        expect(node).toBe(1)
      })
    })

    describe('legitimate aliases', () => {
      it('keeps scalar aliases untouched', () => {
        expect(parseYaml('a: &s hello\nb: *s')).toEqual({ a: 'hello', b: 'hello' })
      })

      it('resolves small object and array aliases', () => {
        expect(parseYaml('base: &base { a: 1, b: [1, 2] }\nx: *base\ny: *base')).toEqual({
          base: { a: 1, b: [1, 2] },
          x: { a: 1, b: [1, 2] },
          y: { a: 1, b: [1, 2] },
        })
      })

      it('allows the same anchor to be reused in different branches', () => {
        const result = parseYaml('a: &a { x: 1 }\nlist:\n  - *a\n  - { nested: *a }')
        expect(result).toEqual({ a: { x: 1 }, list: [{ x: 1 }, { nested: { x: 1 } }] })
      })
    })
  })
})

describe('component block YAML props', () => {
  const block = (yaml: string) => `::box\n---\n${yaml}\n---\nhi\n::`

  it('serializes aliased arrays and objects as independent JSON bindings', async () => {
    const doc = await parseMarkdown(block('k: &k [1, 2]\nm: *k\no: &o { a: 1 }\np: *o'))
    expect(doc.nodes).toEqual([['box', { ':k': [1, 2], ':m': [1, 2], ':o': { a: 1 }, ':p': { a: 1 } }, 'hi']])
  })

  it('rejects a circular alias like other invalid block YAML', async () => {
    await expect(parseMarkdown(block('a: &a\n  self: *a'))).rejects.toThrow(/circular/i)
    await expect(parseMarkdown(block('a: &a [1, *a]'))).rejects.toThrow(/circular/i)
  })

  it('rejects excessive alias expansion instead of serializing it', async () => {
    const big = Array.from({ length: 200 }, (_, i) => `  k${i}: 1`).join('\n')
    const refs = Array.from({ length: 100 }, (_, i) => `r${i}: *a`).join('\n')
    const start = performance.now()
    await expect(parseMarkdown(block(`big: &a\n${big}\n${refs}`))).rejects.toThrow(/alias expansion/i)
    expect(performance.now() - start).toBeLessThan(500)
  })
})
