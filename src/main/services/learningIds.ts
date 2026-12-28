import { createHash } from 'crypto'

/** Same input, same UUID-shaped id on every device, so concurrent creations merge into one row. */
export function stableId(...parts: (string | number | undefined)[]): string {
  const h = createHash('sha256')
    .update(parts.map((p) => (p === undefined ? '' : String(p))).join('\n'))
    .digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`
}
