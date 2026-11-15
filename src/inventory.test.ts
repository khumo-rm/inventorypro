import { describe, expect, it } from 'vitest'
import { adjustStock, escapeCsvCell, formatPriceForExport, getStockStatus, loadStoredProducts, readProducts, saveProduct, seedProducts, validateProduct, type ProductInput } from './inventory'

const validInput: ProductInput = {
  name: 'New item', sku: 'NEW-001', category: 'Stationery', price: 4.5, quantity: 5, reorderAt: 2,
}

describe('inventory rules', () => {
  it('rejects blank names, invalid money, fractional stock, and duplicate SKUs case-insensitively', () => {
    expect(validateProduct({ ...validInput, name: '  ' }, [])).toMatch(/name/i)
    expect(validateProduct({ ...validInput, price: Number.NaN }, [])).toMatch(/price/i)
    expect(validateProduct({ ...validInput, quantity: 1.5 }, [])).toMatch(/whole number/i)
    expect(validateProduct({ ...validInput, sku: ' bag-1042 ' }, seedProducts)).toMatch(/already in use/i)
  })

  it('allows editing a product without treating its own SKU as a duplicate', () => {
    const current = seedProducts[0]
    expect(validateProduct({ name: current.name, sku: current.sku, category: current.category, price: current.price, quantity: current.quantity, reorderAt: current.reorderAt }, seedProducts, current.id)).toBeNull()
  })

  it('updates stock immutably and prevents negative or fractional adjustments', () => {
    const result = adjustStock(seedProducts, 'p-001', -3)
    expect(result[0].quantity).toBe(35)
    expect(seedProducts[0].quantity).toBe(38)
    expect(() => adjustStock(seedProducts, 'p-005', -1)).toThrow(/below zero/i)
    expect(() => adjustStock(seedProducts, 'p-001', 0.5)).toThrow(/whole number/i)
  })

  it('classifies zero as out, at-or-below reorder point as low, otherwise healthy', () => {
    expect(getStockStatus(seedProducts[4])).toBe('out')
    expect(getStockStatus(seedProducts[1])).toBe('low')
    expect(getStockStatus(seedProducts[0])).toBe('healthy')
  })

  it('preserves configured currency precision in exported prices', () => {
    expect(formatPriceForExport(12.3456, null)).toBe('12.3456')
    expect(formatPriceForExport(12.345, 'BHD')).toBe('12.345')
    expect(formatPriceForExport(12.34, 'USD')).toBe('12.34')
    expect(formatPriceForExport(12, 'JPY')).toBe('12')
  })

  it('escapes CSV cells and prevents spreadsheet formulas from being evaluated', () => {
    expect(escapeCsvCell('plain "text"')).toBe('"plain ""text"""')
    expect(escapeCsvCell(' =HYPERLINK("https://example.invalid")')).toBe(`"' =HYPERLINK(""https://example.invalid"")"`)
  })

  it('restores valid saved data and falls back to seed data for corrupt storage', () => {
    const saved = JSON.stringify([seedProducts[0]])
    expect(readProducts({ getItem: () => saved })).toEqual([seedProducts[0]])
    expect(readProducts({ getItem: () => '{broken' })).toEqual(seedProducts)
    expect(readProducts({ getItem: () => JSON.stringify([{ ...seedProducts[0], quantity: -9 }]) })).toEqual(seedProducts)
  })

  it('marks malformed saved products unsafe to persist', () => {
    expect(loadStoredProducts({ getItem: () => '{broken' }).canPersist).toBe(false)
    expect(loadStoredProducts({ getItem: () => JSON.stringify([{ ...seedProducts[0], price: -1 }]) }).canPersist).toBe(false)
    expect(loadStoredProducts({ getItem: () => JSON.stringify([seedProducts[0], { ...seedProducts[0], id: 'duplicate-id', sku: ' bag-1042 ' }]) }).canPersist).toBe(false)
    expect(loadStoredProducts({ getItem: () => null }).canPersist).toBe(true)
  })

  it('creates and edits products with normalized SKU and stable ids', () => {
    const created = saveProduct(validInput, seedProducts)
    expect(created[0].sku).toBe('NEW-001')
    const id = created[0].id
    const edited = saveProduct({ ...validInput, name: '  Renamed  ' }, created, id)
    expect(edited[0].id).toBe(id)
    expect(edited[0].name).toBe('Renamed')
    expect(edited).toHaveLength(seedProducts.length + 1)
  })
})