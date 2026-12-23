import { describe, expect, it } from 'vitest'
import { NO_LIMIT, validTarget } from './target'

describe('validTarget', () => {
  it('accepts presets, custom numbers in range, and 0 from old saves', () => {
    for (const n of [500, 1000, NO_LIMIT, 0, 50, 750, 9999]) expect(validTarget(n)).toBe(true)
  })
  it('rejects everything else', () => {
    for (const n of [-2, 49, 10000, 12.5, NaN, '500', null, undefined]) expect(validTarget(n)).toBe(false)
  })
})
