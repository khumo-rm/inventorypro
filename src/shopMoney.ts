export function currencyFractionDigits(currency: string): number {
  const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits
  if (digits === undefined) throw new Error(`Unable to determine currency precision for ${currency}.`)
  return digits
}

function minorUnits(value: string | number, digits: number): bigint {
  const text = String(value)
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text)
  if (!match) throw new Error(`Invalid monetary value: ${text}`)
  const fraction = (match[3] ?? '').padEnd(digits, '0')
  if (fraction.length > digits && /[1-9]/.test(fraction.slice(digits))) {
    throw new Error(`Value exceeds the configured currency precision: ${text}`)
  }
  const scale = 10n ** BigInt(digits)
  const amount = BigInt(match[2]) * scale + BigInt(fraction.slice(0, digits) || '0')
  return match[1] ? -amount : amount
}

function scaledPercent(value: string | number): bigint {
  return minorUnits(value, 2)
}

function roundRatio(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator / 2n) / denominator
}

export function calculateLineMinorUnits(
  price: string | number,
  discountPercent: string | number,
  quantity: number,
  currency: string,
): bigint {
  if (!Number.isInteger(quantity) || quantity < 0) throw new Error('Quantity must be a non-negative whole number.')
  const digits = currencyFractionDigits(currency)
  const priceMinor = minorUnits(price, digits)
  const discount = scaledPercent(discountPercent)
  return roundRatio(priceMinor * (10000n - discount) * BigInt(quantity), 10000n)
}

export function calculateBasketTotals(
  items: Array<{ price: string | number; discountPercent: string | number; quantity: number }>,
  currency: string,
  taxRate: string | number,
  taxMode: 'inclusive' | 'exclusive',
) {
  const digits = currencyFractionDigits(currency)
  const scale = 10n ** BigInt(digits)
  const gross = items.reduce((sum, item) => {
    return sum + calculateLineMinorUnits(item.price, item.discountPercent, item.quantity, currency)
  }, 0n)
  const taxRateScaled = minorUnits(taxRate, 4)
  const tax = taxMode === 'inclusive'
    ? roundRatio(gross * taxRateScaled, 1_000_000n + taxRateScaled)
    : roundRatio(gross * taxRateScaled, 1_000_000n)
  const subtotal = taxMode === 'inclusive' ? gross - tax : gross
  const total = taxMode === 'inclusive' ? gross : gross + tax
  return { subtotalMinor: subtotal, taxMinor: tax, totalMinor: total, scale }
}

export function formatMinorUnits(amount: bigint, currency: string, digits = currencyFractionDigits(currency)): string {
  const major = Number(amount) / (10 ** digits)
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(major)
}

export function formatDecimalAmount(value: string | number, currency: string): string {
  const digits = currencyFractionDigits(currency)
  return formatMinorUnits(minorUnits(value, digits), currency, digits)
}
