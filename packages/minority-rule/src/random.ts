/** A small, serializable, deterministic pseudo-random number generator. */
export class SeededRandom {
  private state: number

  public constructor(seed: string | number) {
    this.state = seedToUint32(seed)
  }

  public getState(): number {
    return this.state >>> 0
  }

  public nextUint32(): number {
    // Mulberry32. The unsigned arithmetic makes the sequence identical on
    // every JavaScript runtime.
    let value = (this.state + 0x6d2b79f5) | 0
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    this.state = (value ^ (value >>> 14)) >>> 0
    return this.state
  }

  public nextFloat(): number {
    return this.nextUint32() / 0x100000000
  }

  public integer(maxExclusive: number): number {
    if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) {
      throw new Error('maxExclusive must be a positive integer')
    }

    return Math.floor(this.nextFloat() * maxExclusive)
  }

  public boolean(probability = 0.5): boolean {
    if (probability < 0 || probability > 1) {
      throw new Error('probability must be between 0 and 1')
    }

    return this.nextFloat() < probability
  }

  public pick<T>(values: readonly T[]): T {
    if (values.length === 0) {
      throw new Error('cannot pick from an empty list')
    }

    return values[this.integer(values.length)] as T
  }
}

export function seedToUint32(seed: string | number): number {
  if (typeof seed === 'number') {
    if (!Number.isFinite(seed)) {
      throw new Error('seed must be finite')
    }

    return Math.trunc(seed) >>> 0
  }

  // FNV-1a gives string seeds a stable 32-bit value without relying on the
  // host's locale or hash implementation.
  let hash = 2166136261
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }

  return hash >>> 0
}

export function deriveSeed(seed: string | number, ...parts: readonly (string | number)[]): number {
  return seedToUint32([seed, ...parts].join(':'))
}
