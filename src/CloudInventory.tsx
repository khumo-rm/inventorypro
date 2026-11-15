import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { SignIn, UserButton, useAuth } from '@clerk/react'
import { Boxes } from 'lucide-react'
import { escapeCsvCell, formatPriceForExport, getStockStatus, validateProduct, type Product, type ProductInput } from './inventory'
import { LandingPage, LoadingSkeleton, StaffLoginPage, StatusPanel, clerkSignInAppearance, friendlyError } from './StatusPanel'
import './App.css'

type Workspace = {
  business_id: string
  business_name: string
  role: 'manager' | 'checkout_staff'
  store_id: string | null
  store_name: string | null
  currency: string | null
  tax_rate: string | null
  tax_mode: 'inclusive' | 'exclusive' | null
  live_sales_confirmed_at: string | null
}

type CloudProduct = Product & {
  barcode?: string
  discountPercent: number
}

type ImportRow = Omit<ProductInput, 'sku'> & { sku: string; barcode?: string }
type ImportPreview = {
  rowCount: number
  valid: boolean
  issues: Array<{ row: number; sku: string; reason: string }>
  preview: ImportRow[]
  remainingPreviewCount: number
  backupRequired: boolean
}
type StockFilter = 'all' | 'low' | 'out'

const apiBase = import.meta.env.VITE_API_BASE_URL?.replace(/\/$/, '')

function currencyLabel(currency: string | null) {
  return currency ?? 'Currency not configured'
}

export default function CloudInventory() {
  const { getToken, isLoaded, isSignedIn } = useAuth()
  const [workspaces, setWorkspaces] = useState<Workspace[]>([])
  const [businessId, setBusinessId] = useState('')
  const [storeId, setStoreId] = useState('')
  const [products, setProducts] = useState<CloudProduct[]>([])
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<StockFilter>('all')
  const [category, setCategory] = useState('All categories')
  const [loading, setLoading] = useState(true)
  const [workspacesLoaded, setWorkspacesLoaded] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [editing, setEditing] = useState<CloudProduct | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [formError, setFormError] = useState('')
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null)
  const [importRows, setImportRows] = useState<ImportRow[]>([])
  const [importAcknowledged, setImportAcknowledged] = useState(false)
  const [settings, setSettings] = useState({ currency: '', taxRate: '', taxMode: 'exclusive' as 'inclusive' | 'exclusive' })
  const [staff, setStaff] = useState({ clerkUserId: '', role: 'checkout_staff' as 'manager' | 'checkout_staff', storeIds: [] as string[] })

  const businessRows = useMemo(
    () => workspaces.filter((item) => item.business_id === businessId),
    [workspaces, businessId],
  )
  const availableStores = useMemo(
    () => workspaces.filter((item): item is Workspace & { store_id: string; store_name: string } => Boolean(item.store_id && item.store_name)),
    [workspaces],
  )
  const stores = useMemo(
    () => businessRows.filter((item): item is Workspace & { store_id: string; store_name: string } => Boolean(item.store_id && item.store_name)),
    [businessRows],
  )
  const current = stores.find((item) => item.store_id === storeId)
  const isManager = current?.role === 'manager'
  const scope = { businessId, storeId }
  const settingsChanged = current
    ? settings.currency.toUpperCase() !== (current.currency ?? '')
      || Number(settings.taxRate) !== Number(current.tax_rate)
      || settings.taxMode !== current.tax_mode
    : true
  const categories = useMemo(
    () => ['All categories', ...Array.from(new Set(products.map((product) => product.category))).sort()],
    [products],
  )
  const visibleProducts = useMemo(() => products.filter((product) => {
    const status = getStockStatus(product)
    return `${product.name} ${product.sku} ${product.barcode ?? ''} ${product.category}`.toLowerCase().includes(query.trim().toLowerCase())
      && (filter === 'all' || (filter === 'low' && status === 'low') || (filter === 'out' && status === 'out'))
      && (category === 'All categories' || product.category === category)
  }), [products, query, filter, category])
  const stockUnits = products.reduce((sum, product) => sum + product.quantity, 0)
  const stockValue = products.reduce((sum, product) => sum + product.quantity * product.price, 0)
  const lowCount = products.filter((product) => getStockStatus(product) === 'low').length
  const outCount = products.filter((product) => getStockStatus(product) === 'out').length

  const apiRequest = useCallback(async <T,>(
    path: string,
    init: RequestInit = {},
    scope?: { businessId: string; storeId: string },
  ): Promise<T> => {
    if (!apiBase) throw new Error('VITE_API_BASE_URL is not configured. Set it to the Render API URL.')
    const token = await getToken()
    if (!token) throw new Error('Your staff session has expired. Sign in again.')
    const headers = new Headers(init.headers)
    headers.set('Authorization', `Bearer ${token}`)
    if (scope) {
      headers.set('X-Business-Id', scope.businessId)
      headers.set('X-Store-Id', scope.storeId)
    }
    if (init.body) headers.set('Content-Type', 'application/json')
    const response = await fetch(`${apiBase}${path}`, { ...init, headers })
    const responseText = await response.text()
    const payload: unknown = responseText ? JSON.parse(responseText) : null
    if (!response.ok) {
      const message = typeof payload === 'object' && payload !== null && 'error' in payload && typeof payload.error === 'string'
        ? payload.error
        : `Request failed (${response.status}).`
      throw new Error(message)
    }
    return payload as T
  }, [getToken])

  const getWorkspaces = useCallback(
    () => apiRequest<Workspace[]>('/v1/workspaces'),
    [apiRequest],
  )
  const getProducts = useCallback(
    () => apiRequest<Array<Record<string, unknown>>>('/v1/products', {}, { businessId, storeId }),
    [apiRequest, businessId, storeId],
  )

  const loadWorkspaces = useCallback(async () => {
    try {
      const result = await getWorkspaces()
      setWorkspaces(result)
      setWorkspacesLoaded(true)
      setError('')
      const selectionIsValid = result.some((item) => item.business_id === businessId && item.store_id === storeId)
      if (!selectionIsValid) {
        const first = result.find((item) => item.store_id)
        if (first?.store_id) {
          const firstStoreId = first.store_id
          setBusinessId(first.business_id)
          setStoreId(firstStoreId)
          setSettings({
            currency: first.currency ?? '',
            taxRate: first.tax_rate ?? '',
            taxMode: first.tax_mode ?? 'exclusive',
          })
          setStaff((previous) => ({ ...previous, storeIds: [firstStoreId] }))
        } else {
          setBusinessId('')
          setStoreId('')
          setLoading(false)
        }
      }
    } catch (reason) {
      setWorkspacesLoaded(true)
      setError(friendlyError(reason))
    }
  }, [getWorkspaces, businessId, storeId])

  const loadProducts = useCallback(async () => {
    try {
      const rows = await getProducts()
      setProducts(rows.map(mapProduct))
      setError('')
    } catch (reason) {
      setProducts([])
      setError(friendlyError(reason))
    } finally {
      setLoading(false)
    }
  }, [getProducts])

  useEffect(() => {
    if (!isLoaded || !isSignedIn) return
    let active = true
    void getWorkspaces().then((result) => {
      if (!active) return
      setWorkspaces(result)
      setWorkspacesLoaded(true)
      setError('')
      const first = result.find((item) => item.store_id)
      if (first?.store_id) {
        const firstStoreId = first.store_id
        setBusinessId(first.business_id)
        setStoreId(firstStoreId)
        setSettings({
          currency: first.currency ?? '',
          taxRate: first.tax_rate ?? '',
          taxMode: first.tax_mode ?? 'exclusive',
        })
        setStaff((previous) => previous.storeIds.length ? previous : { ...previous, storeIds: [firstStoreId] })
      } else {
        setLoading(false)
      }
    }).catch((reason: unknown) => {
      if (active) {
        setProducts([])
        setWorkspacesLoaded(true)
        setError(friendlyError(reason))
      }
    })
    return () => { active = false }
  }, [isLoaded, isSignedIn, getWorkspaces])

  useEffect(() => {
    if (!businessId || !storeId) return
    let active = true
    void getProducts().then((rows) => {
      if (active) {
        setProducts(rows.map(mapProduct))
        setError('')
      }
    }).catch((reason: unknown) => {
      if (active) {
        setProducts([])
        setError(friendlyError(reason))
      }
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [businessId, storeId, getProducts])

  function openProduct(product?: CloudProduct) {
    setEditing(product ?? null)
    setFormError('')
    setShowForm(true)
  }

  async function submitProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const input: ProductInput = {
      name: String(data.get('name') ?? ''),
      sku: String(data.get('sku') ?? ''),
      category: String(data.get('category') ?? ''),
      price: Number(data.get('price')),
      quantity: Number(data.get('quantity')),
      reorderAt: Number(data.get('reorderAt')),
    }
    const validationError = validateProduct(input, products, editing?.id)
    if (validationError) {
      setFormError(validationError)
      return
    }
    const payload = {
      ...input,
      barcode: String(data.get('barcode') ?? '').trim() || undefined,
      discountPercent: Number(data.get('discountPercent')),
      ...(editing ? { expectedQuantity: editing.quantity } : {}),
    }
    try {
      await apiRequest(editing ? `/v1/products/${editing.id}` : '/v1/products', {
        method: editing ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      }, scope)
      setShowForm(false)
      setNotice(editing ? 'Product updated.' : 'Product added.')
      await loadProducts()
    } catch (reason) {
      setFormError(friendlyError(reason))
    }
  }

  async function adjustStock(product: CloudProduct, change: number) {
    try {
      await apiRequest(`/v1/products/${product.id}/stock-adjustments`, {
        method: 'POST',
        body: JSON.stringify({ change, reason: 'Manager dashboard stock adjustment' }),
      }, scope)
      await loadProducts()
      setNotice(`${product.name} stock updated.`)
    } catch (reason) {
      setError(friendlyError(reason))
    }
  }

  function exportCsv() {
    const rows = [['Name', 'SKU', 'Barcode', 'Category', 'Price', 'Quantity', 'Reorder point', 'Status'], ...products.map((product) => [
      product.name, product.sku, product.barcode ?? '', product.category,
      formatPriceForExport(product.price, current?.currency ?? null),
      String(product.quantity), String(product.reorderAt), getStockStatus(product),
    ])]
    const csv = rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n')
    downloadFile(`inventorypro-${storeId}.csv`, csv, 'text/csv;charset=utf-8')
  }

  async function previewLocalImport() {
    setError('')
    setImportPreview(null)
    setImportAcknowledged(false)
    try {
      const raw = window.localStorage.getItem('inventorypro.products')
      if (!raw) throw new Error('No saved InventoryPro browser data was found.')
      const value: unknown = JSON.parse(raw)
      if (!Array.isArray(value) || !value.every(isLegacyProduct)) {
        throw new Error('Saved data is not a valid InventoryPro product list. No data was changed.')
      }
      const rows: ImportRow[] = value.map((product) => ({
        name: product.name,
        sku: product.sku,
        category: product.category,
        price: product.price,
        quantity: product.quantity,
        reorderAt: product.reorderAt,
      }))
      if (rows.length === 0) throw new Error('There are no saved products to import.')
      downloadFile(
        createBackupFilename(),
        raw,
        'application/json',
      )
      const preview = await apiRequest<ImportPreview>('/v1/import/preview', {
        method: 'POST',
        body: JSON.stringify({ products: rows }),
      }, scope)
      setImportRows(rows)
      setImportPreview(preview)
    } catch (reason) {
      setError(friendlyError(reason))
    }
  }

  async function confirmImport() {
    try {
      const result = await apiRequest<{ imported: number }>('/v1/import', {
        method: 'POST',
        body: JSON.stringify({ managerConfirmed: true, products: importRows }),
      }, scope)
      setImportPreview(null)
      setImportAcknowledged(false)
      setNotice(`${result.imported} products imported. The browser copy was retained.`)
      await loadProducts()
    } catch (reason) {
      setError(friendlyError(reason))
    }
  }

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    try {
      await apiRequest('/v1/business-settings', {
        method: 'PUT',
        body: JSON.stringify({
          currency: settings.currency.toUpperCase(),
          taxRate: Number(settings.taxRate),
          taxMode: settings.taxMode,
        }),
      }, scope)
      setNotice('Business tax settings saved. Manager confirmation is required before live sales.')
      await loadWorkspaces()
    } catch (reason) {
      setError(friendlyError(reason))
    }
  }

  async function confirmLiveSales() {
    try {
      await apiRequest('/v1/business-settings/confirm-live-sales', { method: 'POST' }, scope)
      setNotice('Business settings confirmed for live sales.')
      await loadWorkspaces()
    } catch (reason) {
      setError(friendlyError(reason))
    }
  }

  async function saveStaff(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (staff.storeIds.length === 0) {
      setError('Choose at least one store for this staff assignment.')
      return
    }
    try {
      await apiRequest('/v1/staff-memberships', {
        method: 'POST',
        body: JSON.stringify(staff),
      }, scope)
      setStaff({ ...staff, clerkUserId: '' })
      setNotice('Staff permissions saved.')
    } catch (reason) {
      setError(friendlyError(reason))
    }
  }

  async function revokeStaff() {
    if (!staff.clerkUserId.trim()) {
      setError('Enter a Clerk user ID before revoking access.')
      return
    }
    try {
      await apiRequest(`/v1/staff-memberships/${encodeURIComponent(staff.clerkUserId.trim())}`, { method: 'DELETE' }, scope)
      setStaff({ ...staff, clerkUserId: '' })
      setNotice('Staff access revoked.')
    } catch (reason) {
      setError(friendlyError(reason))
    }
  }

  if (!isLoaded) return <LoadingSkeleton label="Loading staff sign-in" />
  if (!isSignedIn) {
    if (window.location.pathname === '/login') {
      return (
        <StaffLoginPage heading="Staff sign-in" description="Sign in with your authorized staff account to access shared inventory.">
          <SignIn routing="hash" appearance={clerkSignInAppearance} />
        </StaffLoginPage>
      )
    }
    return <LandingPage />
  }

  const formattedStockValue = current?.currency
    ? new Intl.NumberFormat(undefined, { style: 'currency', currency: current.currency }).format(stockValue)
    : stockValue.toLocaleString()
  const reorderNeeded = products.filter((product) => getStockStatus(product) !== 'healthy')

  function onStoreChange(event: { target: { value: string } }) {
    const [nextBusiness, nextStore] = event.target.value.split(':')
    setBusinessId(nextBusiness ?? '')
    setStoreId(nextStore ?? '')
    const selected = workspaces.find((item) => item.business_id === nextBusiness && item.store_id === nextStore)
    if (selected) setSettings({
      currency: selected.currency ?? '',
      taxRate: selected.tax_rate ?? '',
      taxMode: selected.tax_mode ?? 'exclusive',
    })
    setStaff((previous) => ({ ...previous, storeIds: nextStore ? [nextStore] : [] }))
    setLoading(true)
    setImportPreview(null)
  }

  return (
    <div className="app-frame">
          <header className="app-topbar">
            <a className="brand-lockup" href="/"><span className="brand-mark"><Boxes size={18} /></span>InventoryPro</a>
            {availableStores.length > 0 && (
              <label className="store-switch">Store
                <select value={storeId ? `${businessId}:${storeId}` : ''} onChange={onStoreChange}>
                  {availableStores.map((item) => <option key={item.store_id} value={`${item.business_id}:${item.store_id}`}>{item.business_name} — {item.store_name}</option>)}
                </select>
              </label>
            )}
            <div className="user-slot"><UserButton /></div>
          </header>
          <div className="app-body">
          {notice && <div className="cloud-notice" role="status">{notice}<button type="button" onClick={() => setNotice('')}>Dismiss</button></div>}

          {!workspacesLoaded ? (
            <LoadingSkeleton label="Loading your store access" />
          ) : workspaces.length === 0 && error ? (
            <StatusPanel title="Couldn’t load your stores" message={error} onRetry={() => void loadWorkspaces()} />
          ) : workspaces.length === 0 ? (
            <StatusPanel role="status" title="No business access yet" message="Your account is signed in, but a manager must provision your business and store assignment before you can use the dashboard." />
          ) : stores.length === 0 ? (
            <StatusPanel role="status" title="No store assignment" message="A manager must assign you to at least one store before you can access inventory." />
          ) : (
            <>
              <section className="dashboard-intro">
                <div>
                  <p className="dashboard-eyebrow">STORE OVERVIEW</p>
                  <h1>{current?.store_name ?? 'Your store'}</h1>
                  <p>Keep an eye on stock levels and the items that need attention.</p>
                </div>
                {isManager && <button className="primary-button" type="button" onClick={() => openProduct()}>Add product</button>}
              </section>
              {error && <StatusPanel title="Couldn’t update this store" message={error} onRetry={() => void loadProducts()} />}
              {loading && products.length === 0 && !error && <LoadingSkeleton label="Loading shared products" />}

              <section className="stat-grid" aria-label="Store inventory summary">
                <article className="stat-card"><span>Stock value</span><strong>{formattedStockValue}</strong><small>{stockUnits.toLocaleString()} units · {current?.currency ? current.currency : 'Set currency to format value'}</small></article>
                <article className="stat-card"><span>Low stock</span><strong>{lowCount}</strong><small>Below reorder point</small></article>
                <article className="stat-card"><span>Out of stock</span><strong>{outCount}</strong><small>Unavailable to sell</small></article>
                <article className="stat-card"><span>Today’s sales</span><strong>—</strong><small>Appears after till confirmation</small></article>
              </section>

              <div className="home-split">
                <section className="reorder-card">
                  <h2>Needs reordering</h2>
                  {reorderNeeded.length === 0 ? <p>Nothing needs reordering right now.</p> : (
                    <ul className="reorder-list">
                      {reorderNeeded.map((product) => (
                        <li key={product.id}>
                          <span><strong>{product.name}</strong><small>{product.sku} · {getStockStatus(product) === 'out' ? 'Out of stock' : 'Low stock'}</small></span>
                          <strong>{product.quantity}</strong>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
                <section className="quick-actions">
                  <h2>Quick actions</h2>
                  {isManager && <button className="primary-button" type="button" onClick={() => openProduct()}>Add product</button>}
                  <button className="secondary-button" type="button" onClick={exportCsv}>Export CSV</button>
                  <a className="secondary-button" href="/staff/checkout">Staff checkout</a>
                  {isManager && <button className="secondary-button" type="button" onClick={() => void previewLocalImport()}>Preview browser data import</button>}
                </section>
              </div>

              {current && (
                <section className="cloud-card cloud-summary">
                  <div><span>Role</span><strong>{current.role === 'manager' ? 'Manager' : 'Checkout staff'}</strong></div>
                  <div><span>Currency</span><strong>{currencyLabel(current.currency)}</strong></div>
                  <div><span>Tax</span><strong>{current.tax_rate === null ? 'Not configured' : `${current.tax_rate}% (${current.tax_mode})`}</strong></div>
                  <div><span>Live sales</span><strong>{current.live_sales_confirmed_at ? 'Manager-confirmed' : 'Not confirmed'}</strong></div>
                </section>
              )}

              {importPreview && (
                <section className="cloud-card">
                  <h2>Browser data import preview</h2>
                  <p>Backup downloaded. {importPreview.rowCount} rows found; {importPreview.remainingPreviewCount} additional rows are not shown. Your browser copy will remain unchanged. Legacy browser data may contain demo sample products, so review every row and confirm that these records are real before importing.</p>
                  {importPreview.valid
                    ? <p className="cloud-success">All rows passed validation and duplicate checks.</p>
                    : <ul className="cloud-issues">{importPreview.issues.map((issue, index) => <li key={`${issue.row}-${index}`}>Row {issue.row} ({issue.sku || 'no SKU'}): {issue.reason}</li>)}</ul>}
                  <div className="cloud-table-scroll cloud-import-table"><table className="cloud-table"><thead><tr><th>#</th><th>Name</th><th>SKU</th><th>Barcode</th><th>Category</th><th>Price</th><th>Quantity</th></tr></thead><tbody>{importRows.map((row, index) => <tr key={`${row.sku}-${index}`}><td>{index + 1}</td><td>{row.name}</td><td>{row.sku}</td><td>{row.barcode ?? '—'}</td><td>{row.category}</td>                  <td>{formatPrice(row.price, current?.currency ?? null)}</td><td>{row.quantity}</td></tr>)}</tbody></table></div>
                  {importPreview.valid && <label className="cloud-import-confirm"><input type="checkbox" checked={importAcknowledged} onChange={(event) => setImportAcknowledged(event.target.checked)} />I reviewed the preview, saved the backup, and confirm these are real inventory records, not demo sample data.</label>}
                  <div className="cloud-actions">
                    {importPreview.valid && <button className="cloud-primary" type="button" disabled={!importAcknowledged} onClick={() => void confirmImport()}>Confirm import {importPreview.rowCount} products</button>}
                    <button type="button" onClick={() => { setImportPreview(null); setImportAcknowledged(false) }}>Cancel</button>
                  </div>
                </section>
              )}

              {showForm && isManager && (
                <section className="cloud-card">
                  <h2>{editing ? 'Edit product' : 'Add product'}</h2>
                  <form className="cloud-form" onSubmit={(event) => void submitProduct(event)}>
                    <label>Product name<input name="name" required defaultValue={editing?.name ?? ''} /></label>
                    <label>Internal SKU<input name="sku" required defaultValue={editing?.sku ?? ''} /></label>
                    <label>Retail barcode<input name="barcode" defaultValue={editing?.barcode ?? ''} /></label>
                    <label>Category<input name="category" defaultValue={editing?.category ?? ''} /></label>
                    <label>Unit price ({current?.currency ?? 'configure currency'})<input name="price" type="number" min="0" step="any" required defaultValue={editing?.price ?? 0} /></label>
                    <label>Discount (%)<input name="discountPercent" type="number" min="0" max="100" step="0.01" required defaultValue={editing?.discountPercent ?? 0} /></label>
                    <label>Store quantity<input name="quantity" type="number" min="0" step="1" required defaultValue={editing?.quantity ?? 0} /></label>
                    <label>Reorder point<input name="reorderAt" type="number" min="0" step="1" required defaultValue={editing?.reorderAt ?? 0} /></label>
                    {formError && <p className="cloud-alert">{formError}</p>}
                    <div className="cloud-actions"><button className="cloud-primary" type="submit">{editing ? 'Save changes' : 'Add product'}</button><button type="button" onClick={() => setShowForm(false)}>Cancel</button></div>
                  </form>
                </section>
              )}

              {isManager && current && (
                <section className="cloud-card cloud-admin-grid">
                  <div>
                    <h2>Business tax settings</h2>
                    <form className="cloud-form" onSubmit={(event) => void saveSettings(event)}>
                      <label>Currency (ISO 4217)<input required minLength={3} maxLength={3} value={settings.currency} onChange={(event) => setSettings({ ...settings, currency: event.target.value.toUpperCase() })} /></label>
                      <label>Tax rate (%)<input required type="number" min="0" max="100" step="0.01" value={settings.taxRate} onChange={(event) => setSettings({ ...settings, taxRate: event.target.value })} /></label>
                      <label>Price tax mode<select value={settings.taxMode} onChange={(event) => setSettings({ ...settings, taxMode: event.target.value as 'inclusive' | 'exclusive' })}><option value="inclusive">Tax-inclusive</option><option value="exclusive">Tax-exclusive</option></select></label>
                      <div className="cloud-actions"><button className="cloud-primary" type="submit">Save settings</button>{!current.live_sales_confirmed_at && <button type="button" disabled={settingsChanged} onClick={() => void confirmLiveSales()}>Confirm for live sales</button>}</div>
                    </form>
                  </div>
                  <div>
                    <h2>Staff access</h2>
                    <p>Grant this Clerk user access to the selected store. Assignments are enforced by the API.</p>
                    <form className="cloud-form" onSubmit={(event) => void saveStaff(event)}>
                      <label>Clerk user ID<input required value={staff.clerkUserId} onChange={(event) => setStaff({ ...staff, clerkUserId: event.target.value })} /></label>
                      <label>Role<select value={staff.role} onChange={(event) => setStaff({ ...staff, role: event.target.value as 'manager' | 'checkout_staff' })}><option value="checkout_staff">Checkout staff</option><option value="manager">Manager</option></select></label>
                      <fieldset className="cloud-store-assignments"><legend>Assigned stores</legend>{stores.map((item) => <label key={item.store_id}><input type="checkbox" checked={staff.storeIds.includes(item.store_id)} onChange={(event) => setStaff({
                        ...staff,
                        storeIds: event.target.checked ? [...staff.storeIds, item.store_id] : staff.storeIds.filter((id) => id !== item.store_id),
                      })} />{item.store_name}</label>)}</fieldset>
                      <div className="cloud-actions"><button className="cloud-primary" type="submit">Save staff permissions</button><button type="button" onClick={() => void revokeStaff()}>Revoke access</button></div>
                    </form>
                  </div>
                </section>
              )}

              <section className="cloud-card">
                <div className="cloud-section-head"><div><h2>Inventory</h2><p>{products.length} products at {current?.store_name ?? 'selected store'}</p></div><button type="button" onClick={() => void loadProducts()}>Refresh</button></div>
                <div className="cloud-inventory-tools">
                  <label>Search products<input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name, SKU, barcode, category" /></label>
                  <label>Stock status<select value={filter} onChange={(event) => setFilter(event.target.value as StockFilter)}><option value="all">All products</option><option value="low">Low stock</option><option value="out">Out of stock</option></select></label>
                  <label>Category<select value={category} onChange={(event) => setCategory(event.target.value)}>{categories.map((item) => <option key={item}>{item}</option>)}</select></label>
                </div>
                {loading ? <LoadingSkeleton label="Loading shared products" /> : products.length === 0 ? <p>No live products in this store yet. Sample products are not copied into shared inventory.</p> : (
                  <div className="cloud-table-scroll"><table className="cloud-table"><thead><tr><th>Product</th><th>SKU / barcode</th><th>Category</th><th>Price</th><th>Quantity</th><th>Reorder</th><th>Status</th>{isManager && <th>Actions</th>}</tr></thead><tbody>
                    {visibleProducts.map((product) => <tr key={product.id}>
                      <td>{product.name}</td><td>{product.sku}<small>{product.barcode ?? 'No barcode'}</small></td><td>{product.category}</td>
                      <td>{formatPrice(product.price, current?.currency ?? null)}</td>
                      <td>{product.quantity}</td><td>{product.reorderAt}</td><td>{getStockStatus(product)}</td>
                      {isManager && <td className="cloud-row-actions"><button type="button" aria-label={`Decrease ${product.name} stock`} onClick={() => void adjustStock(product, -1)} disabled={product.quantity <= 0}>−</button><button type="button" aria-label={`Increase ${product.name} stock`} onClick={() => void adjustStock(product, 1)}>+</button><button type="button" onClick={() => openProduct(product)}>Edit</button></td>}
                    </tr>)}
                  </tbody></table></div>
                )}
              </section>
            </>
          )}
          </div>
    </div>
  )
}

function mapProduct(row: Record<string, unknown>): CloudProduct {
  return {
    id: String(row.id),
    name: String(row.name),
    sku: String(row.sku),
    category: String(row.category),
    price: Number(row.price),
    quantity: Number(row.quantity),
    reorderAt: Number(row.reorder_at),
    updatedAt: String(row.updated_at),
    barcode: typeof row.barcode === 'string' ? row.barcode : undefined,
    discountPercent: Number(row.discount_percent ?? 0),
  }
}

function isLegacyProduct(value: unknown): value is Product {
  if (typeof value !== 'object' || value === null) return false
  const item = value as Record<string, unknown>
  return typeof item.id === 'string'
    && typeof item.name === 'string'
    && typeof item.sku === 'string'
    && typeof item.category === 'string'
    && typeof item.price === 'number'
    && Number.isFinite(item.price)
    && typeof item.quantity === 'number'
    && Number.isInteger(item.quantity)
    && item.quantity >= 0
    && typeof item.reorderAt === 'number'
    && Number.isInteger(item.reorderAt)
    && item.reorderAt >= 0
    && typeof item.updatedAt === 'string'
}

function downloadFile(filename: string, contents: string, type: string) {
  const url = URL.createObjectURL(new Blob([contents], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

function createBackupFilename() {
  return `inventorypro-local-backup-${new Date().toISOString().replaceAll(':', '-')}.json`
}


function formatPrice(price: number, currency: string | null): string {
  return currency
    ? new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(price)
    : price.toLocaleString(undefined, { maximumFractionDigits: 4 })
}
