import { describe, expect, it } from 'vitest'
import { get } from '../../src/utils/index.ts'

describe('get', () => {
  it('reads own nested properties by dot path', () => {
    expect(get({ frontmatter: { site: { name: 'Blog' } } }, 'frontmatter.site.name')).toBe('Blog')
  })

  it('indexes arrays by numeric path segment', () => {
    expect(get({ items: ['a', 'b'] }, 'items.0')).toBe('a')
    expect(get({ items: [{ name: 'x' }] }, 'items.0.name')).toBe('x')
  })

  it('does not resolve inherited prototype keys', () => {
    expect(get({}, 'constructor')).toBeUndefined()
    expect(get({ frontmatter: {} }, 'frontmatter.constructor')).toBeUndefined()
    expect(get({ frontmatter: {} }, 'frontmatter.toString')).toBeUndefined()
    expect(get({ frontmatter: {} }, 'frontmatter.__proto__')).toBeUndefined()
    expect(get({ frontmatter: {} }, 'frontmatter.__proto__.polluted')).toBeUndefined()
  })

  it('still resolves an own __proto__ key', () => {
    const data = Object.fromEntries([['__proto__', 'own-value']])
    expect(get({ frontmatter: data }, 'frontmatter.__proto__')).toBe('own-value')
  })

  it('returns undefined for a missing path segment', () => {
    expect(get({ a: 1 }, 'a.b')).toBeUndefined()
    expect(get({ a: 1 }, 'missing.x')).toBeUndefined()
  })
})
