import type { State } from 'comark/render'
import type { ElementNode } from 'comark'
import { inlineTags } from './html.ts'

/**
 * Make a comment body safe to place between `<!--` and `-->` per the HTML spec.
 * The serializer is the hard floor: a body must never end the comment early
 * (`-->`, `--!>`) nor merge with a delimiter into a malformed one (`<!--->`
 * from a leading `-`, `--->` from a trailing `-`). Runs of `--` are broken up in
 * one pass, so no two consecutive hyphens survive; ordinary comments such as
 * `' hello '` stay byte-identical.
 */
export function escapeCommentBody(body: string): string {
  let result = body
  if (body.includes('--')) {
    let out = ''
    for (let i = 0; i < body.length; i++) {
      if (body.charCodeAt(i) === 45 /* - */ && body.charCodeAt(i - 1) === 45 /* - */) out += ' '
      out += body[i]
    }
    result = out
  }
  const first = result.charCodeAt(0)
  // A leading `>` or `-` forms `<!-->` / `<!--->`, which close before the body starts.
  if (first === 62 /* > */ || first === 45 /* - */) result = ' ' + result
  // A trailing `-` merges with the closing `-->` into `--->`.
  if (result.charCodeAt(result.length - 1) === 45 /* - */) result += ' '
  return result
}

export function comment(node: ElementNode, state: State, parent?: ElementNode) {
  if (node[0] === null) {
    const inline =
      state.context.inline === true ||
      parent?.[0] === 'p' ||
      (parent?.some(
        (child, index) =>
          index > 1 && (typeof child === 'string' || (Array.isArray(child) && inlineTags.has(child[0] as string)))
      ) ??
        false)
    // A comment's body is a string; anything else (a plugin-added child) is dropped.
    const body = typeof node[2] === 'string' ? node[2] : ''
    return `<!--${escapeCommentBody(body)}-->` + (inline ? '' : state.context.blockSeparator)
  }

  // Comments have a `null` tag; an element named `comment` is a component.
  // (Not via `./component.ts`: `comark/render/html` imports this file and must
  // stay free of the other handlers. It never reaches here with an element.)
  return state.context.format === 'markdown/comark'
    ? state.handlers.mdc(node, state, parent)
    : state.handlers.html(node, state, parent)
}
