import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Shop from './Shop'
import BarcodeScanner from './BarcodeScanner'
import { formatMinorUnits } from './shopMoney'

vi.mock('qrcode', () => ({
  default: { toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,checkout-qr') },
}))

vi.mock('@zxing/browser', () => ({
  BrowserMultiFormatReader: class {
    async decodeFromVideoDevice() {
      throw new Error('Permission denied')
    }
  },
}))

const store = {
  storeId: '11111111-1111-4111-8111-111111111111',
  storeName: 'Central Store',
  businessId: '22222222-2222-4222-8222-222222222222',
  businessName: 'Test Business',
  currency: 'USD',
  taxRate: '10.0000',
  taxMode: 'exclusive' as const,
  salesEnabled: true,
}
const product = {
  productId: '33333333-3333-4333-8333-333333333333',
  name: 'Test Notebook',
  sku: 'BOOK-001',
  category: 'Stationery',
  price: '3.25',
  discountPercent: '0.00',
  quantity: 5,
  barcode: '0123456789',
  available: true,
}

function response(payload: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(payload),
  } as Response
}

function mockFetch(handler?: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (handler) return Promise.resolve(handler(url, init))
    if (url.endsWith('/v1/public/stores')) return Promise.resolve(response([store]))
    if (url.includes('/products?barcode=')) return Promise.resolve(
      new URL(url).searchParams.get('barcode') === product.barcode
        ? response(product)
        : response({ error: 'No product matches this barcode at the selected store.' }, 404),
    )
    if (url.includes('/products')) return Promise.resolve(response([product]))
    return Promise.resolve(response({ error: 'Unexpected request.' }, 404))
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

afterEach(() => {
  cleanup()
  window.localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('guest shopping', () => {
  it('manually looks up a barcode, edits quantities, removes items, and restores the saved basket', async () => {
    mockFetch()
    const user = userEvent.setup()
    const first = render(<Shop />)

    await screen.findByText('Test Notebook')
    await user.type(screen.getByLabelText('Enter product barcode'), product.barcode)
    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(await screen.findByText('1 items')).toBeInTheDocument()
    expect(screen.getByText('Estimated total').parentElement).toHaveTextContent(formatMinorUnits(358n, 'USD'))

    await user.click(screen.getByRole('button', { name: 'Increase Test Notebook' }))
    expect(screen.getByText('2 items')).toBeInTheDocument()
    expect(JSON.parse(window.localStorage.getItem(`inventorypro.shop.basket.${store.storeId}`) ?? '[]'))
      .toEqual([expect.objectContaining({ productId: product.productId, quantity: 2 })])

    first.unmount()
    render(<Shop />)
    await screen.findByText('Test Notebook')
    expect(screen.getByText('2 items')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Remove Test Notebook' }))
    expect(screen.getByText('Your basket is empty. Scan a barcode or add a product to begin.')).toBeInTheDocument()
  })

  it('shows an explicit unknown-barcode error and leaves the basket unchanged', async () => {
    mockFetch()
    const user = userEvent.setup()
    render(<Shop />)
    await screen.findByText('Test Notebook')
    await user.type(screen.getByLabelText('Enter product barcode'), 'unknown')
    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No product matches this barcode')
    expect(screen.getByText('Your basket is empty. Scan a barcode or add a product to begin.')).toBeInTheDocument()
  })

  it('keeps a tab-only basket visible and reports when browser storage fails', async () => {
    mockFetch()
    const user = userEvent.setup()
    render(<Shop />)
    await screen.findByText('Test Notebook')
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Storage is unavailable.')
    })

    await user.click(screen.getByRole('button', { name: 'Add item' }))

    expect(await screen.findByText('1 items')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Basket updated in this tab only')
  })

  it('creates a QR only after the server returns a checkout session', async () => {
    const customerToken = 'c'.repeat(43)
    const checkoutToken = 'q'.repeat(43)
    mockFetch((url, init) => {
      if (url.endsWith('/v1/public/stores')) return response([store])
      if (url.includes('/products?barcode=')) return response(product)
      if (url.includes('/products')) return response([product])
      if (url.endsWith('/v1/public/checkout-sessions')) {
        expect(JSON.parse(String(init?.body))).toEqual({
          storeId: store.storeId,
          items: [{ productId: product.productId, quantity: 1 }],
        })
        return response({
          id: '44444444-4444-4444-8444-444444444444',
          storeId: store.storeId,
          status: 'active',
          revision: 1,
          approvedRevision: null,
          currency: 'USD',
          taxRate: '10.0000',
          taxMode: 'exclusive',
          subtotal: '3.25',
          taxAmount: '0.33',
          total: '3.58',
          expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
          checkoutToken,
          customerToken,
          items: [{ productId: product.productId, name: product.name, sku: product.sku, quantity: 1, unitPrice: '3.25', discountPercent: '0.00', lineTotal: '3.25', availabilityStatus: 'available' }],
        }, 201)
      }
      return response({ error: 'Unexpected request.' }, 404)
    })
    const user = userEvent.setup()
    render(<Shop />)
    await screen.findByText('Test Notebook')
    await user.click(screen.getByRole('button', { name: 'Add item' }))
    await user.click(screen.getByRole('button', { name: 'Create checkout QR' }))
    expect(await screen.findByAltText(/not proof of payment/)).toHaveAttribute('src', 'data:image/png;base64,checkout-qr')
    expect(window.localStorage.getItem(`inventorypro.shop.customer.${store.storeId}`)).toBe(customerToken)
    expect(screen.getByText(/identifies a basket only/)).toBeInTheDocument()
  })

  it('reports camera permission failures and retains the manual-entry fallback', async () => {
    render(<BarcodeScanner title="Barcode scanner" onScan={vi.fn()} onClose={vi.fn()} />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Start camera' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Camera access failed')
    expect(screen.getByText(/enter the barcode manually/)).toBeInTheDocument()
  })
})
