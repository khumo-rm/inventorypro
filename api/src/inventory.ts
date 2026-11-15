export type ImportProduct = {
  name: string
  sku: string
  category: string
  price: number
  quantity: number
  reorderAt: number
  barcode?: string
}

export type ImportIssue = {
  row: number
  sku: string
  reason: string
}

export function inspectImport(
  rows: ImportProduct[],
  existingSkus: string[],
  existingBarcodes: string[] = [],
  currency: string | null = null,
): ImportIssue[] {
  const issues: ImportIssue[] = []
  const seen = new Set(existingSkus.map(normalizeSku))
  const seenBarcodes = new Set(existingBarcodes.map(normalizeBarcode))
  const priceDigits = currency ? currencyDigits(currency) : 4

  rows.forEach((row, index) => {
    const rowNumber = index + 1
    const sku = typeof row.sku === 'string' ? row.sku.trim() : ''
    const normalizedSku = normalizeSku(sku)
    if (!row.name?.trim()) issues.push({ row: rowNumber, sku, reason: 'Product name is required.' })
    if (!sku) issues.push({ row: rowNumber, sku, reason: 'SKU is required.' })
    else if (seen.has(normalizedSku)) issues.push({ row: rowNumber, sku, reason: 'SKU duplicates an existing product or another import row.' })
    if (!Number.isFinite(row.price) || row.price < 0) issues.push({ row: rowNumber, sku, reason: 'Price must be a non-negative number.' })
    else if (row.price > 999999999999) issues.push({ row: rowNumber, sku, reason: 'Price exceeds the supported maximum.' })
    else if (Number(row.price.toFixed(priceDigits)) !== row.price) {
      issues.push({ row: rowNumber, sku, reason: `Price supports up to ${priceDigits} decimal places${currency ? ` for ${currency}` : ''}.` })
    }
    if (!Number.isInteger(row.quantity) || row.quantity < 0) issues.push({ row: rowNumber, sku, reason: 'Quantity must be a whole number of zero or more.' })
    if (!Number.isInteger(row.reorderAt) || row.reorderAt < 0) issues.push({ row: rowNumber, sku, reason: 'Reorder point must be a whole number of zero or more.' })
    if (row.barcode !== undefined && !row.barcode.trim()) issues.push({ row: rowNumber, sku, reason: 'Barcode must not be blank when supplied.' })
    if (row.barcode?.trim()) {
      const barcode = normalizeBarcode(row.barcode)
      if (seenBarcodes.has(barcode)) issues.push({ row: rowNumber, sku, reason: 'Barcode duplicates an existing product or another import row.' })
      seenBarcodes.add(barcode)
    }
    if (normalizedSku) seen.add(normalizedSku)
  })
  return issues
}

function normalizeSku(sku: string): string {
  return sku.trim().toUpperCase()
}

function normalizeBarcode(barcode: string): string {
  return barcode.trim().toUpperCase()
}

function currencyDigits(currency: string): number {
  const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits
  if (digits === undefined) throw new Error(`Unable to determine decimal precision for ${currency}.`)
  return digits
}
