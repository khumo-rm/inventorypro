import { lazy, Suspense, useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { SignIn, useAuth } from '@clerk/react'
import { ArrowLeft, Camera, CheckCircle2, CircleDollarSign } from 'lucide-react'
import { calculateBasketTotals, calculateLineMinorUnits, formatDecimalAmount, formatMinorUnits } from './shopMoney'
import { LoadingSkeleton, StaffLoginPage, StatusPanel, clerkSignInAppearance, friendlyError } from './StatusPanel'
import './shop.css'

type Workspace = {
  business_id: string
  business_name: string
  role: 'manager' | 'checkout_staff'
  store_id: string | null
  store_name: string | null
  currency: string | null
}
type CheckoutItem = {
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
  changes?: Array<{
    productId: string
    name: string
    previous: { quantity: number; unitPrice: string; discountPercent: string } | null
    current: { quantity: number; unitPrice: string; discountPercent: string; availabilityStatus: string }
  }>
  items: CheckoutItem[]
  changed?: boolean
  message?: string
  receipt?: {
    id: string
    currency: string
    subtotal: string
    taxAmount: string
    total: string
    paymentMethod: string
    createdAt: string
    items: CheckoutItem[]
  }
}

const apiBase = import.meta.env.VITE_API_BASE_URL?.replace(/\/$/, '')
  ?? (import.meta.env.MODE === 'test' ? 'https://inventorypro.test' : undefined)
const BarcodeScanner = lazy(() => import('./BarcodeScanner'))

function tokenFromScan(value: string): string {
  const text = value.trim()
  try {
    const url = new URL(text)
    return url.searchParams.get('code') ?? url.pathname.split('/').filter(Boolean).at(-1) ?? text
  } catch {
    return text
  }
}

function messageFrom(payload: unknown, fallback: string): string {
  return typeof payload === 'object' && payload !== null && 'error' in payload && typeof payload.error === 'string'
    ? payload.error
    : fallback
}

export default function StaffCheckout() {
  const { getToken, isLoaded, isSignedIn } = useAuth()
  const [workspaces, setWorkspaces] = useState<Workspace[]>([])
  const [businessId, setBusinessId] = useState('')
  const [storeId, setStoreId] = useState('')
  const [code, setCode] = useState('')
  const [session, setSession] = useState<CheckoutSession | null>(null)
  const [workspacesLoaded, setWorkspacesLoaded] = useState(false)
  const [cameraOpen, setCameraOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [paymentConfirmed, setPaymentConfirmed] = useState(false)
  const codeField = useRef<HTMLInputElement>(null)

  const scopedStores = workspaces.filter((workspace) => workspace.business_id === businessId && workspace.store_id)
  const uniqueBusinesses = Array.from(new Map(workspaces.map((item) => [item.business_id, item])).values())
  const draftTotals = session ? calculateBasketTotals(
    session.items.map((item) => ({ price: item.unitPrice, discountPercent: item.discountPercent, quantity: item.quantity })),
    session.currency,
    session.taxRate,
    session.taxMode,
  ) : null

  const apiRequest = useCallback(async <T,>(path: string, init: RequestInit = {}): Promise<T> => {
    if (!apiBase) throw new Error('VITE_API_BASE_URL is not configured.')
    const token = await getToken()
    if (!token) throw new Error('Your staff session has expired. Sign in again.')
    const headers = new Headers(init.headers)
    headers.set('Authorization', `Bearer ${token}`)
    if (businessId) headers.set('X-Business-Id', businessId)
    if (storeId) headers.set('X-Store-Id', storeId)
    if (init.body) headers.set('Content-Type', 'application/json')
    const response = await fetch(`${apiBase}${path}`, { ...init, headers })
    const text = await response.text()
    let payload: unknown = null
    if (text) {
      try {
        payload = JSON.parse(text)
      } catch {
        throw new Error(`The server returned an unreadable response (${response.status}).`)
      }
    }
    if (!response.ok) throw new Error(messageFrom(payload, `Request failed (${response.status}).`))
    return payload as T
  }, [getToken, businessId, storeId])

  useEffect(() => {
    if (!isLoaded || !isSignedIn) return
    let active = true
    void apiRequest<Workspace[]>('/v1/workspaces').then((result) => {
      if (!active) return
      setWorkspaces(result)
      setWorkspacesLoaded(true)
      const businesses = Array.from(new Map(result.map((item) => [item.business_id, item])).values())
      const onlyBusiness = businesses.length === 1 ? businesses[0] : undefined
      const businessStores = onlyBusiness
        ? result.filter((item) => item.business_id === onlyBusiness.business_id && item.store_id)
        : []
      setBusinessId(onlyBusiness?.business_id ?? '')
      setStoreId(businessStores.length === 1 ? businessStores[0].store_id ?? '' : '')
    }).catch((reason: unknown) => {
      if (active) {
        setError(reason instanceof Error ? friendlyError(reason) : 'Could not load assigned stores.')
        setWorkspacesLoaded(true)
      }
    })
    return () => { active = false }
  }, [isLoaded, isSignedIn, apiRequest])

  useEffect(() => {
    if (storeId) codeField.current?.focus()
  }, [storeId])

  async function retrieve(value: string) {
    const token = tokenFromScan(value)
    if (!token || !storeId) {
      setError('Select an assigned store and enter a checkout code.')
      return
    }
    setLoading(true)
    setError('')
    setNotice('')
    setPaymentConfirmed(false)
    try {
      const result = await apiRequest<CheckoutSession>('/v1/staff/checkouts', {
        headers: { 'X-Checkout-Token': token },
      })
      setCode(result.checkoutToken ?? token)
      setSession(result)
      setNotice('Basket retrieved. The QR identifies the basket only; confirm payment at the existing till before completing this sale.')
    } catch (reason) {
      setError(reason instanceof Error ? friendlyError(reason) : 'Could not retrieve this checkout.')
      setSession(null)
    } finally {
      setLoading(false)
    }
  }

  async function revalidate() {
    if (!code) return
    setLoading(true)
    setError('')
    try {
      const result = await apiRequest<CheckoutSession>(
        '/v1/staff/checkouts/revalidate',
        { method: 'POST', headers: { 'X-Checkout-Token': code }, body: '{}' },
      )
      setSession(result)
      setCode(result.checkoutToken ?? code)
      setNotice(result.message ?? 'Prices and stock were rechecked.')
    } catch (reason) {
      setError(reason instanceof Error ? friendlyError(reason) : 'Could not revalidate this basket.')
    } finally {
      setLoading(false)
    }
  }

  async function saveCorrection() {
    if (!session || !code) return
    setLoading(true)
    setError('')
    try {
      const result = await apiRequest<CheckoutSession>(
        '/v1/staff/checkouts/items',
        {
          method: 'PUT',
          headers: { 'X-Checkout-Token': code },
          body: JSON.stringify({
            revision: session.revision,
            items: session.items.filter((item) => item.quantity > 0).map(({ productId, quantity }) => ({ productId, quantity })),
          }),
        },
      )
      setSession(result)
      setCode(result.checkoutToken ?? code)
      setNotice(result.message ?? 'Correction recorded. The customer must approve this basket revision.')
      setPaymentConfirmed(false)
    } catch (reason) {
      setError(reason instanceof Error ? friendlyError(reason) : 'The basket correction was not saved.')
    } finally {
      setLoading(false)
    }
  }

  function changeQuantity(productId: string, quantity: number) {
    if (!session) return
    setSession({
      ...session,
      items: session.items.map((item) => item.productId === productId ? {
        ...item,
        quantity: Math.max(0, Math.min(10000, quantity)),
      } : item),
    })
  }

  async function completeSale() {
    if (!session || !code || !paymentConfirmed) return
    setLoading(true)
    setError('')
    try {
      const result = await apiRequest<{ completed: boolean; replayed: boolean; receipt: CheckoutSession['receipt'] }>(
        '/v1/staff/checkouts/complete',
        {
          method: 'POST',
          headers: { 'X-Checkout-Token': code },
          body: JSON.stringify({ revision: session.revision, paymentConfirmedAtExistingTill: true }),
        },
      )
      setSession({ ...session, status: 'completed', receipt: result.receipt })
      setNotice(result.replayed ? 'Existing receipt returned; this sale was not duplicated.' : 'Sale completed and receipt issued.')
      setPaymentConfirmed(false)
    } catch (reason) {
      setError(reason instanceof Error ? friendlyError(reason) : 'Sale completion failed. No receipt was issued.')
      setPaymentConfirmed(false)
    } finally {
      setLoading(false)
    }
  }

  function submitCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void retrieve(code)
  }

  if (!isLoaded) return <LoadingSkeleton label="Loading staff sign-in" />
  if (!isSignedIn) {
    return (
      <StaffLoginPage heading="Staff sign-in" description="Sign in with your authorized staff account to retrieve customer checkout codes.">
        <SignIn routing="hash" appearance={clerkSignInAppearance} />
      </StaffLoginPage>
    )
  }

  return (
    <main className="checkout-page">
      <header className="shop-header">
        <a className="shop-brand" href="/"><CircleDollarSign size={20} /> InventoryPro <span>Staff checkout</span></a>
        <a className="shop-back" href="/">Inventory dashboard <ArrowLeft size={15} /></a>
      </header>
      <div className="checkout-content">
        <div className="shop-title">
          <p className="shop-eyebrow">EXISTING-TILL CHECKOUT</p>
          <h1>Verify the basket</h1>
          <p>Retrieve the server basket, review changes, confirm payment at the store’s existing till, then issue a receipt.</p>
        </div>
        {workspacesLoaded && !error && workspaces.length === 0 && (
          <StatusPanel
            role="status"
            title="No store access yet"
            message="This staff account has no assigned business or store. Ask a manager to set up access before checkout."
          />
        )}
        {error && <StatusPanel title="Checkout needs attention" message={error} onRetry={() => window.location.reload()} />}
        {notice && (
          <div className="staff-confirmation" role="status">
            <CheckCircle2 size={22} aria-hidden="true" />
            <div><strong>Checkout update</strong><p>{notice}</p></div>
          </div>
        )}

        <section className="checkout-panel">
          <div className="checkout-selects">
            <label className="shop-field"><span>Business</span>
              <select value={businessId} onChange={(event) => {
                setBusinessId(event.target.value)
                setStoreId('')
                setSession(null)
              }}>
                {uniqueBusinesses.length !== 1 && <option value="">Choose a business</option>}
                {uniqueBusinesses.map((item) => (
                  <option key={item.business_id} value={item.business_id}>{item.business_name}</option>
                ))}
              </select>
            </label>
            <label className="shop-field"><span>Assigned store</span>
              <select value={storeId} onChange={(event) => { setStoreId(event.target.value); setSession(null) }}>
                {scopedStores.length !== 1 && <option value="">Choose a store</option>}
                {scopedStores.map((item) => <option key={item.store_id} value={item.store_id!}>{item.store_name}</option>)}
              </select>
            </label>
          </div>
          <form className="checkout-code-form" onSubmit={submitCode}>
            <label className="shop-field" htmlFor="checkout-code"><span>Checkout QR code or token</span>
              <input id="checkout-code" ref={codeField} value={code} onChange={(event) => setCode(event.target.value)} placeholder="Scan or enter checkout code" autoComplete="off" autoFocus />
            </label>
            <button className="primary-button" type="button" onClick={() => setCameraOpen((open) => !open)}><Camera size={16} /> Scan QR</button>
            <button className="secondary-button" type="submit" disabled={loading || !storeId}>Retrieve basket</button>
          </form>
          {cameraOpen && <Suspense fallback={<LoadingSkeleton label="Loading scanner" />}><BarcodeScanner title="Customer checkout QR scanner" onScan={(value) => { setCameraOpen(false); setCode(tokenFromScan(value)); void retrieve(value) }} onClose={() => setCameraOpen(false)} /></Suspense>}
        </section>

        {loading && <LoadingSkeleton label="Contacting the checkout service" />}
        {session && (
          <section className="checkout-panel" aria-live="polite">
            <div className="shop-section-heading">
              <div><h2>Checkout status: {session.status.replaceAll('_', ' ')}</h2><p>Basket revision {session.revision} · expires {new Date(session.expiresAt).toLocaleTimeString()}</p></div>
              <button className="secondary-button" type="button" onClick={() => void revalidate()} disabled={loading || session.status === 'completed'}>Recheck prices &amp; stock</button>
            </div>
            <div className="checkout-items">
              {session.items.map((item) => (
                <div className="checkout-item" key={item.productId}>
                  <div><strong>{item.name}</strong><span>{item.sku} · {item.availabilityStatus}</span></div>
                  <label>Qty <input aria-label={`Quantity for ${item.name}`} type="number" min="0" max="10000" value={item.quantity} disabled={session.status === 'completed'} onChange={(event) => void changeQuantity(item.productId, Number(event.target.value))} /></label>
                  <strong>{formatMinorUnits(calculateLineMinorUnits(item.unitPrice, item.discountPercent, item.quantity, session.currency), session.currency)}</strong>
                </div>
              ))}
              {!session.items.length && <p className="shop-empty">This basket has no items.</p>}
            </div>
            <div className="basket-totals">
              <div><span>Subtotal</span><strong>{draftTotals ? formatMinorUnits(draftTotals.subtotalMinor, session.currency) : formatDecimalAmount(session.subtotal, session.currency)}</strong></div>
              <div><span>Tax</span><strong>{draftTotals ? formatMinorUnits(draftTotals.taxMinor, session.currency) : formatDecimalAmount(session.taxAmount, session.currency)}</strong></div>
              <div className="basket-total"><span>Draft total</span><strong>{draftTotals ? formatMinorUnits(draftTotals.totalMinor, session.currency) : formatDecimalAmount(session.total, session.currency)}</strong></div>
            </div>

            {session.status === 'approval_required' && (
              <>
                <p className="shop-warning">This basket changed. Show the revised items and total to the customer. They must approve this exact revision on their shopping device before payment can be completed.</p>
                {session.changes?.length ? <ul className="changed-items">
                  {session.changes.map((change) => (
                    <li key={change.productId}>
                      {change.name}: {change.previous ? `${change.previous.quantity} × ${formatDecimalAmount(change.previous.unitPrice, session.currency)}` : 'new item'} → {change.current.availabilityStatus === 'unavailable' ? 'unavailable' : `${change.current.quantity} × ${formatDecimalAmount(change.current.unitPrice, session.currency)}`}
                    </li>
                  ))}
                </ul> : <p>Business tax, currency, or settings changed. Review the updated totals with the customer.</p>}
              </>
            )}
            {session.status === 'active' && session.items.some((item) => item.availabilityStatus !== 'available' || item.quantity === 0) && (
              <p className="shop-warning">Unavailable items must be removed; any changed basket requires customer approval.</p>
            )}
            {session.status !== 'completed' && session.status !== 'cancelled' && session.status !== 'expired' && (
              <>
                <button className="secondary-button" type="button" onClick={() => void saveCorrection()} disabled={loading}>Save quantity corrections for customer approval</button>
                <label className="payment-confirmation">
                  <input type="checkbox" checked={paymentConfirmed} onChange={(event) => setPaymentConfirmed(event.target.checked)} disabled={session.status === 'approval_required' || session.items.some((item) => item.availabilityStatus !== 'available' || item.quantity < 1)} />
                  I explicitly confirmed payment at the existing till. This is manual staff confirmation, not an integrated payment-provider verification.
                </label>
                <button className="primary-button checkout-button" type="button" onClick={() => void completeSale()} disabled={loading || !paymentConfirmed || session.status === 'approval_required'}>Confirm paid sale &amp; issue receipt</button>
              </>
            )}
            {session.status === 'completed' && session.receipt && (
              <section className="shop-receipt">
                <h3><CheckCircle2 size={19} /> Final receipt</h3>
                <p>Receipt {session.receipt.id} · {new Date(session.receipt.createdAt).toLocaleString()}</p>
                <p>Payment recorded as existing-till manual confirmation.</p>
                <p><strong>Total {formatDecimalAmount(session.receipt.total, session.receipt.currency)}</strong></p>
                {session.receipt.items.map((item) => <p key={item.productId}>{item.name} × {item.quantity}</p>)}
              </section>
            )}
          </section>
        )}
      </div>
    </main>
  )
}
