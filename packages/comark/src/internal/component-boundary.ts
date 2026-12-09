const ASCII_BOUNDARY = new Set([' ', '\t', '\n', '\v', '\f', '\r', '(', '[', '"', "'", '*', '_', ']', '}', ')', '>'])
const UNICODE_BOUNDARY = /[\s\p{Ps}\p{Quotation_Mark}]/u

// The Unicode boundary classes currently contain only BMP characters.
export function isInlineComponentBoundary(previous: string | undefined): boolean {
  if (previous === undefined) return true

  // The ASCII set excludes '{', which opens an attribute block.
  return previous.charCodeAt(0) < 128 ? ASCII_BOUNDARY.has(previous) : UNICODE_BOUNDARY.test(previous)
}
