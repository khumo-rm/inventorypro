import { describe, expect, it } from 'vitest'
import { inspectImport, type ImportProduct } from './inventory.js'

const validRow: ImportProduct = {
  name: 'Notebook',
  sku: 'note-001',
  category: 'Stationery',
  price: 4.25,
  quantity: 8,
  reorderAt: 2,
}

describe('local inventory import validation', () => {
  it('detects existing and within-file SKU duplicates case-insensitively', () => {
    const issues = inspectImport(
      [validRow, { ...validRow, sku: 'NOTE-001' }],
      ['bag-1'],
    )
    expect(issues).toEqual([
      { row: 2, sku: 'NOTE-001', reason: 'SKU duplicates an existing product or another import row.' },
    ])
  })

  it('rejects invalid price, fractional or negative stock, and blank identity fields', () => {
    const issues = inspectImport([{
      ...validRow,
      name: ' ',
      sku: '',
      price: -1,
      quantity: 1.5,
      reorderAt: -1,
      barcode: ' ',
    }], [])
    expect(issues.map((issue) => issue.reason)).toEqual([
      'Product name is required.',
      'SKU is required.',
      'Price must be a non-negative number.',
      'Quantity must be a whole number of zero or more.',
      'Reorder point must be a whole number of zero or more.',
      'Barcode must not be blank when supplied.',
    ])
  })

  it('accepts valid rows and checks normalized SKUs against existing products', () => {
    expect(inspectImport([{ ...validRow, sku: ' New-001 ' }], ['OTHER'])).toEqual([])
    expect(inspectImport([{ ...validRow, sku: ' Bag-1 ' }], ['BAG-1'])).toHaveLength(1)
  })

  it('detects duplicate retail barcodes separately from SKUs', () => {
    expect(inspectImport(
      [{ ...validRow, barcode: '01234' }, { ...validRow, sku: 'NOTE-002', barcode: '01234' }],
      [],
    )).toEqual([
      { row: 2, sku: 'NOTE-002', reason: 'Barcode duplicates an existing product or another import row.' },
    ])
    expect(inspectImport([{ ...validRow, barcode: '01234' }], [], ['01234'])).toHaveLength(1)
  })

  it('rejects prices that exceed the database precision and scale', () => {
    expect(inspectImport([{ ...validRow, price: 1000000000000 }], [])).toEqual([
      { row: 1, sku: 'note-001', reason: 'Price exceeds the supported maximum.' },
    ])
    expect(inspectImport([{ ...validRow, price: 1.12345 }], [])).toEqual([
      { row: 1, sku: 'note-001', reason: 'Price supports up to 4 decimal places.' },
    ])
  })

  it('uses the configured currency precision instead of assuming two decimals', () => {
    expect(inspectImport([{ ...validRow, price: 12.345 }], [], [], 'USD')).toEqual([
      { row: 1, sku: 'note-001', reason: 'Price supports up to 2 decimal places for USD.' },
    ])
    expect(inspectImport([{ ...validRow, price: 12.345 }], [], [], 'BHD')).toEqual([])
    expect(inspectImport([{ ...validRow, price: 12.5 }], [], [], 'JPY')).toEqual([
      { row: 1, sku: 'note-001', reason: 'Price supports up to 0 decimal places for JPY.' },
    ])
  })
})
