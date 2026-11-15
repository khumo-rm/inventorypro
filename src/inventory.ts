export type Product = {
  id: string
  name: string
  sku: string
  category: string
  price: number
  quantity: number
  reorderAt: number
  updatedAt: string
}

export type ProductInput = Omit<Product, 'id' | 'updatedAt'>
export type StoredProducts = {
  products: Product[]
  canPersist: boolean
}

export const seedProducts: Product[] = [
  { id: 'p-001', name: 'Canvas Everyday Tote', sku: 'BAG-1042', category: 'Accessories', price: 24, quantity: 38, reorderAt: 12, updatedAt: '2026-10-14T08:30:00.000Z' },
  { id: 'p-002', name: 'Ceramic Pour-over Set', sku: 'HME-2081', category: 'Home goods', price: 42, quantity: 7, reorderAt: 10, updatedAt: '2026-10-13T15:12:00.000Z' },
  { id: 'p-003', name: 'Field Notes, Set of 3', sku: 'STA-3105', category: 'Stationery', price: 16, quantity: 64, reorderAt: 18, updatedAt: '2026-10-13T11:04:00.000Z' },
  { id: 'p-004', name: 'Insulated Travel Bottle', sku: 'OUT-4420', category: 'Outdoors', price: 32, quantity: 3, reorderAt: 8, updatedAt: '2026-10-12T16:45:00.000Z' },
  { id: 'p-005', name: 'Linen Market Apron', sku: 'HME-2074', category: 'Home goods', price: 36, quantity: 0, reorderAt: 6, updatedAt: '2026-10-11T09:20:00.000Z' },
  { id: 'p-006', name: 'Pocket Sketchbook', sku: 'STA-3112', category: 'Stationery', price: 12, quantity: 27, reorderAt: 10, updatedAt: '2026-10-10T13:18:00.000Z' },
]

export function validateProduct(input: ProductInput, products: Product[], excludeId?: string): string | null {
  if (!input.name.trim()) return 'Product name is required.'
  if (!input.sku.trim()) return 'SKU is required.'
  if (products.some((product) => product.sku.toLowerCase() === input.sku.trim().toLowerCase() && product.id !== excludeId)) {
    return 'That SKU is already in use.'
  }
  if (!Number.isFinite(input.price) || input.price < 0) return 'Price must be zero or more.'
  if (!Number.isInteger(input.quantity) || input.quantity < 0) return 'Quantity must be a whole number of zero or more.'
  if (!Number.isInteger(input.reorderAt) || input.reorderAt < 0) return 'Reorder point must be a whole number of zero or more.'
  return null
}

export function saveProduct(input: ProductInput, products: Product[], id?: string): Product[] {
  const error = validateProduct(input, products, id)
  if (error) throw new Error(error)
  const existing = id ? products.find((product) => product.id === id) : undefined
  const product: Product = {
    ...input,
    name: input.name.trim(),
    sku: input.sku.trim().toUpperCase(),
    category: input.category.trim() || 'Uncategorized',
    id: existing?.id ?? `p-${globalThis.crypto.randomUUID()}`,
    updatedAt: new Date().toISOString(),
  }
  return existing
    ? products.map((item) => item.id === id ? product : item)
    : [product, ...products]
}

export function adjustStock(products: Product[], id: string, change: number): Product[] {
  if (!Number.isInteger(change) || change === 0) throw new Error('Stock change must be a non-zero whole number.')
  const product = products.find((item) => item.id === id)
  if (!product) throw new Error('Product not found.')
  if (product.quantity + change < 0) throw new Error('Stock cannot be reduced below zero.')
  return products.map((item) => item.id === id
    ? { ...item, quantity: item.quantity + change, updatedAt: new Date().toISOString() }
    : item)
}

export function getStockStatus(product: Product): 'out' | 'low' | 'healthy' {
  if (product.quantity === 0) return 'out'
  if (product.quantity <= product.reorderAt) return 'low'
  return 'healthy'
}

export function formatPriceForExport(price: number, currency: string | null): string {
  const fractionDigits = currency
    ? new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 4
    : 4
  return price.toFixed(fractionDigits)
}

export function escapeCsvCell(value: string): string {
  const safeValue = /^\s*[=+\-@]/u.test(value) ? `'${value}` : value
  return `"${safeValue.replaceAll('"', '""')}"`
}

export function loadStoredProducts(storage: Pick<Storage, 'getItem'> | undefined): StoredProducts {
  if (!storage) return { products: seedProducts, canPersist: false }
  try {
    const saved = storage.getItem('inventorypro.products')
    if (saved === null) return { products: seedProducts, canPersist: true }
    const value: unknown = JSON.parse(saved)
    if (isProductList(value)) return { products: value, canPersist: true }
  } catch {
    return { products: seedProducts, canPersist: false }
  }
  return { products: seedProducts, canPersist: false }
}

export function readProducts(storage: Pick<Storage, 'getItem'> | undefined): Product[] {
  return loadStoredProducts(storage).products
}

function isProductList(value: unknown): value is Product[] {
  if (!Array.isArray(value) || !value.every(isProduct)) return false
  const ids = new Set<string>()
  const skus = new Set<string>()
  for (const product of value) {
    const sku = product.sku.trim().toUpperCase()
    if (ids.has(product.id) || skus.has(sku)) return false
    ids.add(product.id)
    skus.add(sku)
  }
  return true
}

function isProduct(value: unknown): value is Product {
  if (!value || typeof value !== 'object') return false
  const product = value as Record<string, unknown>
  return typeof product.id === 'string'
    && typeof product.name === 'string'
    && product.name.trim().length > 0
    && typeof product.sku === 'string'
    && product.sku.trim().length > 0
    && typeof product.category === 'string'
    && typeof product.price === 'number'
    && Number.isFinite(product.price)
    && product.price >= 0
    && typeof product.quantity === 'number'
    && Number.isInteger(product.quantity)
    && product.quantity >= 0
    && typeof product.reorderAt === 'number'
    && Number.isInteger(product.reorderAt)
    && product.reorderAt >= 0
    && typeof product.updatedAt === 'string'
}