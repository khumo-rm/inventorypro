import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, Camera, Minus, Plus, ScanLine, ShoppingBag, Store, Trash2 } from 'lucide-react'
import { calculateBasketTotals, calculateLineMinorUnits, formatDecimalAmount, formatMinorUnits } from './shopMoney'
import { LoadingSkeleton, StatusPanel, friendlyError } from './StatusPanel'
import './shop.css'

const BarcodeScanner = lazy(() => import('./BarcodeScanner'))
type Store = {
  storeId: string
  storeName: string
  businessId: string
  businessName: string
  currency: string | null
  taxRate: string | null
  taxMode: 'inclusive' | 'exclusive' | null
  salesEnabled: boolean
}
type Product = {
  productId: string
  name: string
  sku: string
  category: string
  price: string
  discountPercent: string
  quantity: number
  barcode: string | null
  available: boolean
}
type BasketItem = Pick<Product, 'productId' | 'name' | 'sku' | 'price' | 'discountPercent'> & { quantity: number }
type SessionItem = {
  productId: string
  name: string
  sku: string
  quantity: number
  unitPrice: string
  discountPercent: string
  lineTotal: string
  availabilityStatus: 'available' | 'reduced' | 'unavailable'
}
type CheckoutSession = {
  id: string
  storeId: string
  status: 'active' | 'approval_required' | 'completed' | 'cancelled' | 'expired'
  revision: number
  approvedRevision: number | null
  currency: string
  taxRate: string
  taxMode: 'inclusive' | 'exclusive'
  subtotal: string
  taxAmount: string
  total: string
  expiresAt: string
  checkoutToken?: string
  customerToken?: string
  changes?: Array<{
    productId: string
    name: string
    previous: { quantity: number; unitPrice: string; discountPercent: string } | null
    current: { quantity: number; unitPrice: string; discountPercent: string; availabilityStatus: string }
  }>
  items: SessionItem[]
  receipt?: { id: string; createdAt: string; total: string; currency: string; items: SessionItem[] }
}

const apiBase = import.meta.env.VITE_API_BASE_URL?.replace(/\/$/, '')
  ?? (import.meta.env.MODE === 'test' ? 'https://inventorypro.test' : undefined)
const storeKey = 'inventorypro.shop.store'
const seenScans = new Map<string, number>()
const scanDeduplicationWindowMs = 1400

function basketKey(storeId: string) {
  return `inventorypro.shop.basket.${storeId}`
}

function customerKey(storeId: string) {
  return `inventorypro.shop.customer.${storeId}`
}

function readBasket(storeId: string): BasketItem[] {
  const saved = window.localStorage.getItem(basketKey(storeId))
  if (!saved) return []
  const value: unknown = JSON.parse(saved)
  if (!Array.isArray(value)) throw new Error('Saved basket data is invalid and was left unchanged.')
  return value.map((item) => {
    if (
      typeof item !== 'object' || item === null
      || !('productId' in item) || typeof item.productId !== 'string'
      || !('name' in item) || typeof item.name !== 'string'
      || !('sku' in item) || typeof item.sku !== 'string'
      || !('price' in item) || typeof item.price !== 'string'
      || !('discountPercent' in item) || typeof item.discountPercent !== 'string'
      || !('quantity' in item) || typeof item.quantity !== 'number'
      || !Number.isInteger(item.quantity) || item.quantity < 1
    ) throw new Error('Saved basket data is invalid and was left unchanged.')
    return {
      productId: item.productId,
      name: item.name,
      sku: item.sku,
      price: item.price,
      discountPercent: item.discountPercent,
      quantity: item.quantity,
    }
  })
}

function readStoredStore(): { storeId: string; customerToken: string; error: string; notice: string } {
  try {
    const storeId = window.localStorage.getItem(storeKey) ?? ''
    const customer = readCustomerToken(storeId)
    return { storeId, customerToken: customer.token, error: '', notice: customer.error }
  } catch {
    return {
      storeId: '',
      customerToken: '',
      error: 'Browser storage is unavailable. Your store selection will not survive a refresh.',
      notice: '',
    }
  }
}

function readCustomerToken(storeId: string): { token: string; error: string } {
  if (!storeId) return { token: '', error: '' }
  try {
    return { token: window.localStorage.getItem(customerKey(storeId)) ?? '', error: '' }
  } catch {
    return { token: '', error: 'Browser storage is unavailable. Your active checkout cannot be restored after a refresh.' }
  }
}

function readBasketState(storeId: string): { basket: BasketItem[]; error: string } {
  try {
    return { basket: storeId ? readBasket(storeId) : [], error: '' }
  } catch (reason) {
    return { basket: [], error: errorMessage(reason) }
  }
}

function writeStoredValue(key: string, value: string): boolean {
  try {
    window.localStorage.setItem(key, value)
    return true
  } catch {
    return false
  }
}

function removeStoredValue(key: string): boolean {
  try {
    window.localStorage.removeItem(key)
    return true
  } catch {
    return false
  }
}

function isRepeatedScan(barcode: string): boolean {
  const now = Date.now()
  for (const [seenBarcode, scannedAt] of seenScans) {
    if (now - scannedAt >= scanDeduplicationWindowMs) seenScans.delete(seenBarcode)
  }
  const lastScan = seenScans.get(barcode) ?? 0
  if (now - lastScan < scanDeduplicationWindowMs) return true
  seenScans.set(barcode, now)
  return false
}

function errorMessage(reason: unknown): string {
  return friendlyError(reason instanceof Error ? reason : new Error('The request failed. Check your connection and retry.'))
}

function sessionBasket(session: CheckoutSession): BasketItem[] {
  return session.items.filter((item) => item.quantity > 0).map((item) => ({
    productId: item.productId,
    name: item.name,
    sku: item.sku,
    price: item.unitPrice,
    discountPercent: item.discountPercent,
    quantity: item.quantity,
  }))
}

export default function Shop() {
  const [stores, setStores] = useState<Store[]>([])
  const [initialStore] = useState(readStoredStore)
  const [storeId, setStoreId] = useState(initialStore.storeId)
  const [initialBasket] = useState(() => readBasketState(initialStore.storeId))
  const [products, setProducts] = useState<Product[]>([])
  const [basket, setBasket] = useState(initialBasket.basket)
  const [session, setSession] = useState<CheckoutSession | null>(null)
  const [qrImageState, setQrImageState] = useState<{ token: string; image: string } | null>(null)
  const [barcode, setBarcode] = useState('')
  const [loadingStores, setLoadingStores] = useState(true)
  const [loadedCatalogStoreId, setLoadedCatalogStoreId] = useState('')
  const [cameraOpen, setCameraOpen] = useState(false)
  const [error, setError] = useState(initialStore.error || initialBasket.error)
  const [notice, setNotice] = useState(initialStore.notice)
  const [basketError, setBasketError] = useState('')
  const storeIdRef = useRef(storeId)
  const sessionRef = useRef<CheckoutSession | null>(null)
  const customerTokenRef = useRef(initialStore.customerToken)
  const basketWriteRef = useRef(false)
  const [shopTab, setShopTab] = useState<'shop' | 'scan' | 'basket'>('shop')
  const store = stores.find((item) => item.storeId === storeId)
  const loadingProducts = Boolean(storeId && loadedCatalogStoreId !== storeId)
  const qrImage = qrImageState && qrImageState.token === session?.checkoutToken ? qrImageState.image : ''
  const hasPendingApproval = session?.status === 'approval_required'
  const basketCount = basket.reduce((sum, item) => sum + item.quantity, 0)

  const request = useCallback(async <T,>(path: string, init?: RequestInit): Promise<T> => {
    if (!apiBase) throw new Error('VITE_API_BASE_URL is not configured; the store catalog is unavailable.')
    const response = await fetch(`${apiBase}${path}`, {
      ...init,
      headers: {
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...init?.headers,
      },
    })
    const text = await response.text()
    let payload: unknown = null
    if (text) {
      try {
        payload = JSON.parse(text)
      } catch {
        throw new Error(`The server returned an unreadable response (${response.status}).`)
      }
    }
    if (!response.ok) {
      const message = typeof payload === 'object' && payload !== null && 'error' in payload && typeof payload.error === 'string'
        ? payload.error
        : `Request failed (${response.status}).`
      throw new Error(message)
    }
    return payload as T
  }, [])

  const refreshSession = useCallback(async (customerToken: string) => {
    const requestedStoreId = storeId
    const result = await request<CheckoutSession>(
      '/v1/public/customer-session',
      { headers: { Authorization: `Bearer ${customerToken}` } },
    )
    if (result.storeId !== requestedStoreId) throw new Error('This saved basket belongs to a different store.')
    if (storeIdRef.current !== requestedStoreId || customerTokenRef.current !== customerToken) return result
    const currentSession = sessionRef.current
    if (currentSession?.id === result.id && currentSession.revision > result.revision) return result
    setSession(result)
    sessionRef.current = result
    if (basketWriteRef.current) return result
    const nextBasket = sessionBasket(result)
    setBasket(nextBasket)
    if (!writeStoredValue(basketKey(result.storeId), JSON.stringify(nextBasket))) {
      setBasketError('The checkout basket was refreshed, but browser storage is unavailable. It will not survive a refresh.')
    }
    return result
  }, [request, storeId])

  useEffect(() => {
    let active = true
    void request<Store[]>('/v1/public/stores').then((result) => {
      if (!active) return
      setStores(result)
      if (storeIdRef.current && result.some((item) => item.storeId === storeIdRef.current)) return
      if (result[0]) {
        storeIdRef.current = result[0].storeId
        setStoreId(result[0].storeId)
        const customer = readCustomerToken(result[0].storeId)
        customerTokenRef.current = customer.token
        if (customer.error) setNotice(customer.error)
        const savedBasket = readBasketState(result[0].storeId)
        setBasket(savedBasket.basket)
        if (savedBasket.error) setError(savedBasket.error)
        if (!writeStoredValue(storeKey, result[0].storeId)) {
          setNotice('Browser storage is unavailable. Your store selection will not survive a refresh.')
        }
      }
    }).catch((reason: unknown) => {
      if (active) setError(errorMessage(reason))
    }).finally(() => {
      if (active) setLoadingStores(false)
    })
    return () => { active = false }
  }, [request])

  useEffect(() => {
    if (!storeId) return
    let active = true
    const token = customerTokenRef.current
    customerTokenRef.current = token
    void (async () => {
      try {
        const catalog = await request<Product[]>(`/v1/public/stores/${encodeURIComponent(storeId)}/products`)
        if (active) setProducts(catalog)
      } catch (reason) {
        if (active) setError(`${errorMessage(reason)} Your saved basket is still available offline.`)
      }
      if (token && active) {
        try {
          const restored = await refreshSession(token)
          if (!active) return
          if (restored.status === 'expired' || restored.status === 'cancelled') {
            setNotice('The previous checkout session has ended. Your basket is available to start a new checkout.')
            setSession(null)
            sessionRef.current = null
            removeStoredValue(customerKey(storeId))
            customerTokenRef.current = ''
          }
        } catch (reason) {
          if (active) {
            removeStoredValue(customerKey(storeId))
            customerTokenRef.current = ''
            setNotice(`The checkout service is unavailable: ${errorMessage(reason)}. Your saved basket is available offline.`)
          }
        }
      }
      if (active) setLoadedCatalogStoreId(storeId)
    })()
    return () => { active = false }
  }, [storeId, request, refreshSession])

  useEffect(() => {
    const checkoutToken = session?.checkoutToken
    if (!checkoutToken) return
    let active = true
    void import('qrcode').then(({ default: QRCode }) => QRCode.toDataURL(checkoutToken, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 240,
      color: { dark: '#1c3228', light: '#ffffff' },
    })).then((image) => { if (active) setQrImageState({ token: checkoutToken, image }) })
      .catch(() => { if (active) setError('The checkout QR image could not be generated. Retry checkout to get a new code.') })
    return () => { active = false }
  }, [session?.checkoutToken])

  const sessionId = session?.id
  const sessionStatus = session?.status
  useEffect(() => {
    if (
      !customerTokenRef.current || !sessionId
      || sessionStatus === 'completed' || sessionStatus === 'cancelled' || sessionStatus === 'expired'
    ) return
    const token = customerTokenRef.current
    const timer = window.setInterval(() => {
      void refreshSession(token).catch((reason: unknown) => setError(`Could not refresh checkout status: ${errorMessage(reason)}`))
    }, 4000)
    return () => window.clearInterval(timer)
  }, [sessionId, sessionStatus, refreshSession])

  const totals = useMemo(() => {
    if (!store?.currency || !store.taxRate || !store.taxMode) return null
    try {
      return calculateBasketTotals(basket, store.currency, store.taxRate, store.taxMode)
    } catch {
      return null
    }
  }, [basket, store])

  async function saveBasket(next: BasketItem[]) {
    setBasketError('')
    try {
      const activeSession = sessionRef.current
      if (activeSession && customerTokenRef.current && activeSession.status !== 'completed') {
        basketWriteRef.current = true
        const updated = await request<CheckoutSession>(
          '/v1/public/customer-session/items',
          {
            method: 'PUT',
            headers: { Authorization: `Bearer ${customerTokenRef.current}` },
            body: JSON.stringify({ revision: activeSession.revision, items: next.map(({ productId, quantity }) => ({ productId, quantity })) }),
          },
        )
        const saved = sessionBasket(updated)
        setBasket(saved)
        setSession(updated)
        sessionRef.current = updated
        if (!writeStoredValue(basketKey(updated.storeId), JSON.stringify(saved))) {
          setBasketError('Basket updated on the checkout server, but browser storage is unavailable. It will not survive a refresh.')
        }
        setNotice('Basket updated. The previous checkout QR code is no longer valid.')
      } else {
        setBasket(next)
        if (storeId && !writeStoredValue(basketKey(storeId), JSON.stringify(next))) {
          setBasketError('Basket updated in this tab only. Browser storage is unavailable, so it will not survive a refresh.')
        }
      }
    } catch (reason) {
      setBasketError(`Basket was not updated: ${errorMessage(reason)}`)
    } finally {
      basketWriteRef.current = false
    }
  }

  function handleStoreChange(nextStoreId: string) {
    storeIdRef.current = nextStoreId
    setStoreId(nextStoreId)
    const stored = writeStoredValue(storeKey, nextStoreId)
    const customer = readCustomerToken(nextStoreId)
    const savedBasket = readBasketState(nextStoreId)
    setError(savedBasket.error)
    setBasketError('')
    setLoadedCatalogStoreId('')
    setSession(null)
    sessionRef.current = null
    customerTokenRef.current = customer.token
    setProducts([])
    setBasket(savedBasket.basket)
    setNotice(customer.error || (stored ? '' : 'Store changed for this tab, but browser storage is unavailable. It will not survive a refresh.'))
  }

  async function addBarcode(value: string) {
    const normalized = value.trim()
    if (!normalized || !storeId) return
    if (isRepeatedScan(normalized)) return
    setBarcode('')
    setError('')
    try {
      const product = await request<Product>(
        `/v1/public/stores/${encodeURIComponent(storeId)}/products?barcode=${encodeURIComponent(normalized)}`,
      )
      if (!product.available) {
        setNotice(`${product.name} is currently out of stock at this store.`)
        return
      }
      const existing = basket.find((item) => item.productId === product.productId)
      const next = existing
        ? basket.map((item) => item.productId === product.productId ? { ...item, quantity: item.quantity + 1 } : item)
        : [...basket, {
          productId: product.productId,
          name: product.name,
          sku: product.sku,
          price: product.price,
          discountPercent: product.discountPercent,
          quantity: 1,
        }]
      await saveBasket(next)
      setNotice(`${product.name} added to your basket.`)
    } catch (reason) {
      setError(errorMessage(reason))
    }
  }

  async function addProduct(product: Product) {
    if (!product.available) {
      setNotice(`${product.name} is currently out of stock at this store.`)
      return
    }
    const existing = basket.find((item) => item.productId === product.productId)
    const next = existing
      ? basket.map((item) => item.productId === product.productId ? { ...item, quantity: item.quantity + 1 } : item)
      : [...basket, {
        productId: product.productId,
        name: product.name,
        sku: product.sku,
        price: product.price,
        discountPercent: product.discountPercent,
        quantity: 1,
      }]
    await saveBasket(next)
  }

  async function updateQuantity(productId: string, delta: number) {
    const next = basket.flatMap((item) => {
      if (item.productId !== productId) return [item]
      const quantity = item.quantity + delta
      return quantity > 0 ? [{ ...item, quantity }] : []
    })
    await saveBasket(next)
  }

  async function removeProduct(productId: string) {
    await saveBasket(basket.filter((item) => item.productId !== productId))
  }

  async function startCheckout() {
    if (!store || !store.salesEnabled) {
      setError('This store cannot accept checkout until a manager confirms currency and tax settings.')
      return
    }
    if (!basket.length) {
      setError('Add at least one item before checkout.')
      return
    }
    setError('')
    try {
      const created = await request<CheckoutSession>(
        '/v1/public/checkout-sessions',
        {
          method: 'POST',
          body: JSON.stringify({
            storeId,
            items: basket.map(({ productId, quantity }) => ({ productId, quantity })),
          }),
        },
      )
      if (!created.customerToken) throw new Error('The server did not return a customer session token.')
      customerTokenRef.current = created.customerToken
      setSession(created)
      sessionRef.current = created
      const saved = sessionBasket(created)
      setBasket(saved)
      const customerSaved = writeStoredValue(customerKey(storeId), created.customerToken)
      const basketSaved = writeStoredValue(basketKey(storeId), JSON.stringify(saved))
      setNotice(customerSaved && basketSaved
        ? 'Checkout code created. It identifies this basket only; staff must separately confirm payment at the existing till.'
        : 'Checkout code created and available in this tab. Browser storage is unavailable, so the session and basket cannot be restored after a refresh.')
    } catch (reason) {
      setError(errorMessage(reason))
    }
  }

  async function approveRevision() {
    if (!session || !customerTokenRef.current) return
    setError('')
    try {
      const approved = await request<CheckoutSession>(
        '/v1/public/customer-session/approve',
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${customerTokenRef.current}` },
          body: JSON.stringify({ revision: session.revision }),
        },
      )
      setSession(approved)
      sessionRef.current = approved
      setNotice('You approved this revised basket. Staff must still confirm payment at the till.')
    } catch (reason) {
      setError(`Approval was not recorded: ${errorMessage(reason)}`)
    }
  }

  async function cancelCheckout() {
    const token = customerTokenRef.current
    if (!token) return
    try {
      await request('/v1/public/customer-session/cancel', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      })
      const tokenRemoved = removeStoredValue(customerKey(storeId))
      customerTokenRef.current = ''
      sessionRef.current = null
      setSession(null)
      setNotice(tokenRemoved
        ? 'Checkout session cancelled. Your basket remains available.'
        : 'Checkout session cancelled. Browser storage is unavailable, so an expired session token may remain on this device.')
    } catch (reason) {
      setError(`Checkout could not be cancelled: ${errorMessage(reason)}`)
    }
  }

  function submitBarcode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void addBarcode(barcode)
  }

  return (
    <main className="shop-page" data-tab={shopTab}>
      <header className="shop-header">
        <a className="shop-brand" href="/" aria-label="InventoryPro home"><ShoppingBag size={20} /> InventoryPro <span>Shop</span></a>
        <a className="shop-back" href="/login">Staff inventory <ArrowLeft size={15} /></a>
      </header>
      <div className="shop-layout">
        <section className="shop-main">
          <div className="shop-hero">
            <p className="shop-eyebrow">GUEST SHOPPING</p>
            <h1>Scan as you shop</h1>
            <p>Choose a store, scan product barcodes, and show the basket code to checkout staff.</p>
            <button className="lime-button" type="button" onClick={() => { setShopTab('scan'); if (storeId) setCameraOpen(true) }}>Start scanning</button>
          </div>

          <label className="shop-field">
            <span>Select store</span>
            <select value={storeId} onChange={(event) => handleStoreChange(event.target.value)} disabled={loadingStores}>
              <option value="">Choose a store</option>
              {stores.map((item) => (
                <option key={item.storeId} value={item.storeId}>
                  {item.businessName} — {item.storeName}{item.salesEnabled ? '' : ' (checkout not enabled)'}
                </option>
              ))}
            </select>
          </label>
          {loadingStores && <LoadingSkeleton label="Loading participating stores" />}
          {!loadingStores && !stores.length && !error && <p className="shop-empty">No stores are available yet.</p>}
          {error && <StatusPanel title="Couldn’t load the shop" message={error} onRetry={() => window.location.reload()} />}
          {notice && <p className="shop-notice" role="status">{notice}</p>}

          {store && (
            <>
              {!store.salesEnabled && <p className="shop-warning">A manager must confirm this store’s currency and tax settings before checkout can be enabled.</p>}
              {basketError && <p className="shop-error" role="alert">{basketError}</p>}
              <section className={`shop-scan-box shop-pane${shopTab === 'scan' ? ' is-active' : ''}`} id="shop-scan" aria-label="Add products">
                <div>
                  <h2>Scan a product</h2>
                  <p>Repeated accidental scans are filtered. Use the plus button to intentionally add another.</p>
                </div>
                <div className="shop-actions">
                  <button className="primary-button" type="button" onClick={() => setCameraOpen(true)}><Camera size={16} /> Use camera</button>
                  <form className="barcode-form" onSubmit={submitBarcode}>
                    <label className="sr-only" htmlFor="manual-barcode">Enter product barcode</label>
                    <input id="manual-barcode" value={barcode} onChange={(event) => setBarcode(event.target.value)} placeholder="Enter barcode" autoComplete="off" />
                    <button className="secondary-button" type="submit" disabled={!barcode.trim()}>Add</button>
                  </form>
                </div>
                {cameraOpen && <Suspense fallback={<p role="status">Loading scanner…</p>}><BarcodeScanner title="Product barcode scanner" onScan={(value) => void addBarcode(value)} onClose={() => setCameraOpen(false)} /></Suspense>}
              </section>

              <section className={`shop-catalog shop-pane${shopTab === 'shop' ? ' is-active' : ''}`} id="shop-catalog">
                <div className="shop-section-heading">
                  <h2>Available products</h2>
                  {loadingProducts && <span role="status">Refreshing catalog…</span>}
                </div>
                {loadingProducts && products.length === 0 && <LoadingSkeleton label="Loading catalog" />}
                {products.length ? (
                  <div className="shop-product-grid">
                    {products.map((product) => (
                      <article className="shop-product" key={product.productId}>
                        <div><h3>{product.name}</h3><span>{product.category} · {product.sku}</span></div>
                        <strong>{store.currency ? formatDecimalAmount(product.price, store.currency) : product.price}</strong>
                        <span className={product.available ? 'shop-stock' : 'shop-stock unavailable'}>
                          {product.available ? `${product.quantity} available` : 'Out of stock'}
                        </span>
                        <button type="button" className="secondary-button" disabled={!product.available} onClick={() => void addProduct(product)}>Add item</button>
                      </article>
                    ))}
                  </div>
                ) : !loadingProducts && <p className="shop-empty">No catalog items were found for this store.</p>}
              </section>
            </>
          )}
        </section>

        <aside className={`shop-basket shop-pane${shopTab === 'basket' ? ' is-active' : ''}`} id="shop-basket">
          <div className="shop-basket-heading"><h2>Your basket</h2><span>{basketCount} items</span></div>
          {!basket.length ? <p className="shop-empty">Your basket is empty. Scan a barcode or add a product to begin.</p> : (
            <ul className="basket-list">
              {basket.map((item) => (
                <li key={item.productId}>
                  <div className="basket-line">
                    <div>
                      <strong>{item.name}</strong>
                      <span>{item.sku} · {store?.currency ? formatDecimalAmount(item.price, store.currency) : item.price} each</span>
                      {store?.currency && <span>Line total: {formatMinorUnits(calculateLineMinorUnits(item.price, item.discountPercent, item.quantity, store.currency), store.currency)}</span>}
                    </div>
                    <button aria-label={`Remove ${item.name}`} className="basket-remove" type="button" onClick={() => void removeProduct(item.productId)}><Trash2 size={16} /></button>
                  </div>
                  <div className="basket-quantity">
                    <button type="button" aria-label={`Decrease ${item.name}`} onClick={() => void updateQuantity(item.productId, -1)}><Minus size={14} /></button>
                    <span>{item.quantity}</span>
                    <button type="button" aria-label={`Increase ${item.name}`} onClick={() => void updateQuantity(item.productId, 1)}><Plus size={14} /></button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {store?.currency && totals && (
            <div className="basket-totals">
              <div><span>{store.taxMode === 'inclusive' ? 'Subtotal (before tax)' : 'Subtotal'}</span><strong>{formatMinorUnits(totals.subtotalMinor, store.currency)}</strong></div>
              <div><span>Tax ({store.taxRate}%)</span><strong>{formatMinorUnits(totals.taxMinor, store.currency)}</strong></div>
              <div className="basket-total"><span>Estimated total</span><strong>{formatMinorUnits(totals.totalMinor, store.currency)}</strong></div>
              <small>Estimate from the current catalog. The server rechecks prices and stock at checkout.</small>
            </div>
          )}

          {(!session || session.status === 'expired' || session.status === 'cancelled') && <button className="primary-button checkout-button" type="button" disabled={!basket.length || !store?.salesEnabled} onClick={() => void startCheckout()}>Create checkout QR</button>}
          {session && session.status !== 'completed' && session.status !== 'cancelled' && session.status !== 'expired' && (
            <section className="checkout-code" aria-live="polite">
              <h3>{hasPendingApproval ? 'Review basket changes' : 'Show this basket code to staff'}</h3>
              {qrImage && <img src={qrImage} alt="Opaque checkout basket QR code. It is not proof of payment." />}
              <p>Expires {new Date(session.expiresAt).toLocaleTimeString()} · revision {session.revision}</p>
              <p className="shop-warning">This QR identifies a basket only. It is not proof of payment. Pay at the existing till.</p>
              {hasPendingApproval && (
                <>
                  {session.changes?.length ? (
                    <ul className="changed-items" aria-label="Changes from the previous basket revision">
                      {session.changes.map((change) => (
                        <li key={change.productId}>
                          {change.name}: {change.previous ? `was ${change.previous.quantity} × ${formatDecimalAmount(change.previous.unitPrice, session.currency)}` : 'added'} → {change.current.availabilityStatus === 'unavailable' ? 'unavailable' : `${change.current.quantity} × ${formatDecimalAmount(change.current.unitPrice, session.currency)}`}
                        </li>
                      ))}
                    </ul>
                  ) : <p className="shop-warning">Business price, tax, or currency settings changed. Review the revised totals below.</p>}
                  <ul className="changed-items">
                    {session.items.map((item) => (
                      <li key={item.productId}>
                        {item.name}: quantity {item.quantity}, {item.availabilityStatus === 'unavailable' ? 'unavailable' : formatDecimalAmount(item.lineTotal, session.currency)}
                      </li>
                    ))}
                  </ul>
                  <button className="primary-button checkout-button" type="button" onClick={() => void approveRevision()}>I approve this revised basket</button>
                </>
              )}
              <button className="secondary-button checkout-button" type="button" onClick={() => void cancelCheckout()}>Cancel checkout</button>
            </section>
          )}
          {session?.status === 'completed' && session.receipt && (
            <section className="shop-receipt">
              <h3>Sale receipt</h3>
              <p>Receipt {session.receipt.id}</p>
              <p>{new Date(session.receipt.createdAt).toLocaleString()}</p>
              <p>Paid at the existing till · {formatDecimalAmount(session.receipt.total, session.receipt.currency)}</p>
            </section>
          )}
          {session?.status === 'expired' && <p className="shop-warning">Checkout expired. Generate a new code to continue.</p>}
          {session?.status === 'cancelled' && <p className="shop-warning">Checkout was cancelled. You can start again with this basket.</p>}
        </aside>
      </div>
      <nav className="shop-tabbar" aria-label="Shop sections">
        <button type="button" className={shopTab === 'shop' ? 'is-active' : ''} aria-current={shopTab === 'shop' ? 'page' : undefined} onClick={() => setShopTab('shop')}>
          <Store size={18} /> Shop
        </button>
        <button type="button" className={shopTab === 'scan' ? 'is-active' : ''} aria-current={shopTab === 'scan' ? 'page' : undefined} onClick={() => { setShopTab('scan'); if (storeId) setCameraOpen(true) }}>
          <ScanLine size={18} /> Scan
        </button>
        <button type="button" className={shopTab === 'basket' ? 'is-active' : ''} aria-current={shopTab === 'basket' ? 'page' : undefined} onClick={() => setShopTab('basket')}>
          <ShoppingBag size={18} /> Basket
          {basketCount > 0 && <span className="tab-badge">{basketCount}</span>}
        </button>
      </nav>
    </main>
  )
}
