// `trim()` also strips U+00A0 and the other Unicode spaces, which are content in
// Markdown: a raw one is kept as the boundary before an inline component
// (`\u00a0:badge`). These trim only the ASCII whitespace Markdown ignores.

function isAsciiSpace(code: number): boolean {
  return code === 0x20 || (code >= 0x09 && code <= 0x0d)
}

/** Remove leading and trailing ASCII whitespace. */
export function trimAscii(text: string): string {
  let start = 0
  while (start < text.length && isAsciiSpace(text.charCodeAt(start))) start++
  let end = text.length
  while (end > start && isAsciiSpace(text.charCodeAt(end - 1))) end--
  return start === 0 && end === text.length ? text : text.slice(start, end)
}

/** Remove trailing ASCII whitespace. */
export function trimEndAscii(text: string): string {
  let end = text.length
  while (end > 0 && isAsciiSpace(text.charCodeAt(end - 1))) end--
  return end === text.length ? text : text.slice(0, end)
}
