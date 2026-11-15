import { useMemo, useState, type FormEvent } from 'react'
import { Activity, AlertTriangle, ArrowDownToLine, ArrowUpRight, Boxes, ChevronDown, CirclePlus, Command, Download, Ellipsis, LayoutDashboard, ListFilter, Package, Plus, Search, SlidersHorizontal, Sparkles, Tag, TrendingUp, X } from 'lucide-react'
import { adjustStock, escapeCsvCell, getStockStatus, loadStoredProducts, saveProduct, validateProduct, type Product, type ProductInput } from './inventory'
import './App.css'

type Filter = 'all' | 'low' | 'out'

function App() {
  const [storedProducts, setStoredProducts] = useState(() => loadStoredProducts(window.localStorage))
  const [products, setProducts] = useState<Product[]>(storedProducts.products)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [category, setCategory] = useState('All categories')
  const [editing, setEditing] = useState<Product | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [notice, setNotice] = useState('')
  const [formError, setFormError] = useState('')

  function persistProducts(next: Product[]): boolean {
    if (!storedProducts.canPersist) {
      setNotice('Editing is disabled until the saved browser inventory is recovered.')
      return false
    }
    try {
      window.localStorage.setItem('inventorypro.products', JSON.stringify(next))
      setProducts(next)
      return true
    } catch {
      setNotice('Inventory could not be saved to browser storage. The displayed inventory was not changed.')
      return false
    }
  }

  const categories = useMemo(() => ['All categories', ...Array.from(new Set(products.map((product) => product.category))).sort()], [products])
  const visibleProducts = useMemo(() => products.filter((product) => {
    const text = `${product.name} ${product.sku} ${product.category}`.toLowerCase()
    const status = getStockStatus(product)
    return text.includes(query.trim().toLowerCase())
      && (filter === 'all' || (filter === 'low' && status === 'low') || (filter === 'out' && status === 'out'))
      && (category === 'All categories' || product.category === category)
  }), [products, query, filter, category])

  const lowCount = products.filter((product) => getStockStatus(product) === 'low').length
  const outCount = products.filter((product) => getStockStatus(product) === 'out').length
  const stockUnits = products.reduce((sum, product) => sum + product.quantity, 0)
  const stockValue = products.reduce((sum, product) => sum + product.quantity * product.price, 0)
  const categoryCount = new Set(products.map((product) => product.category)).size

  function openNewProduct() {
    if (!storedProducts.canPersist) {
      setNotice('Editing is disabled until the saved browser inventory is recovered.')
      return
    }
    setEditing(null)
    setFormError('')
    setShowForm(true)
  }

  function openEditProduct(product: Product) {
    if (!storedProducts.canPersist) {
      setNotice('Editing is disabled until the saved browser inventory is recovered.')
      return
    }
    setEditing(product)
    setFormError('')
    setShowForm(true)
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!storedProducts.canPersist) {
      setFormError('Editing is disabled until the saved browser inventory is recovered.')
      return
    }
    const data = new FormData(event.currentTarget)
    if (['price', 'quantity', 'reorderAt'].some((field) => String(data.get(field) ?? '').trim() === '')) {
      setFormError('Price, quantity, and reorder point are required.')
      return
    }
    const input: ProductInput = {
      name: String(data.get('name') ?? ''),
      sku: String(data.get('sku') ?? ''),
      category: String(data.get('category') ?? ''),
      price: Number(data.get('price')),
      quantity: Number(data.get('quantity')),
      reorderAt: Number(data.get('reorderAt')),
    }
    const error = validateProduct(input, products, editing?.id)
    if (error) {
      setFormError(error)
      return
    }
    try {
      if (!persistProducts(saveProduct(input, products, editing?.id))) return
      setShowForm(false)
      setNotice(editing ? 'Product updated.' : 'Product added to inventory.')
    } catch (reason) {
      setFormError(reason instanceof Error ? reason.message : 'Unable to save product.')
    }
  }

  function changeStock(product: Product, delta: number) {
    if (!storedProducts.canPersist) {
      setNotice('Editing is disabled until the saved browser inventory is recovered.')
      return
    }
    try {
      if (!persistProducts(adjustStock(products, product.id, delta))) return
      setNotice(`${product.name} stock ${delta > 0 ? 'increased' : 'reduced'} by ${Math.abs(delta)}.`)
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : 'Unable to update stock.')
    }
  }

  function exportCsv() {
    if (!storedProducts.canPersist) {
      setNotice('Inventory export is unavailable until the saved browser data is recovered.')
      return
    }
    const rows = [['Name', 'SKU', 'Category', 'Price', 'Quantity', 'Reorder point', 'Status'], ...products.map((product) => [product.name, product.sku, product.category, product.price.toFixed(2), String(product.quantity), String(product.reorderAt), getStockStatus(product)])]
    const csv = rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'inventorypro-stock.csv'
    link.click()
    URL.revokeObjectURL(url)
    setNotice('Inventory exported as CSV.')
  }

  function reloadInventory() {
    const latest = loadStoredProducts(window.localStorage)
    setStoredProducts(latest)
    if (!latest.canPersist) {
      setNotice('Saved browser data could not be validated and was preserved.')
      return
    }
    setProducts(latest.products)
    setNotice('Inventory reloaded from this browser.')
  }

  return (
    <>
    {!storedProducts.canPersist && <div className="demo-banner" role="alert">Saved browser inventory could not be validated and has been preserved. Editing is disabled to prevent data loss.</div>}
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#dashboard" aria-label="InventoryPro dashboard">
          <span className="brand-mark"><Boxes size={19} strokeWidth={2.3} /></span>
          <span>inventory<span className="brand-light">pro</span></span>
        </a>
        <div className="workspace-picker"><span className="workspace-avatar">N</span><span className="workspace-name">Northstar Supply<small>Workspace</small></span><ChevronDown size={15} /></div>
        <div className="nav-label">WORKSPACE</div>
        <nav className="main-nav" aria-label="Main navigation">
          <a className="nav-item active" href="#dashboard"><LayoutDashboard size={17} />Overview</a>
          <a className="nav-item" href="#inventory"><Package size={17} />Inventory<span className="nav-count">{products.length}</span></a>
          <a className="nav-item" href="#inventory" onClick={() => setFilter('low')}><AlertTriangle size={17} />Reorder queue{lowCount + outCount > 0 && <span className="nav-alert">{lowCount + outCount}</span>}</a>
          <button className="nav-item" type="button" onClick={exportCsv}><Activity size={17} />Activity report</button>
        </nav>
        <div className="sidebar-bottom">
          <div className="help-block"><div className="help-icon"><Sparkles size={16} /></div><strong>Stock, in good shape.</strong><p>Your inventory is kept in this browser.</p><button type="button" onClick={() => setNotice('Use Export CSV to download a backup of your inventory.')}>About local storage <ArrowUpRight size={13} /></button></div>
          <button type="button" className="user-profile"><span className="user-avatar">JD</span><span className="user-name">Jordan Davis<small>Store manager</small></span><Ellipsis size={17} /></button>
        </div>
      </aside>

      <main className="main-area" id="dashboard">
        <header className="topbar"><div className="breadcrumbs">Northstar Supply <span>/</span> <strong>Overview</strong></div><div className="top-actions"><span className="today-pill"><span className="live-dot" />Browser storage</span><button className="icon-button" type="button" aria-label="Export inventory" title="Export CSV" onClick={exportCsv}><Download size={17} /></button><span className="top-avatar">JD</span></div></header>
        <div className="page-content">
          <section className="page-heading"><div><div className="eyebrow"><span className="eyebrow-line" />TUESDAY, OCTOBER 14, 2026</div><h1>Good morning, Jordan<span>.</span></h1><p>Here’s what’s happening across your inventory today.</p></div><button className="primary-button" type="button" onClick={openNewProduct}><Plus size={17} strokeWidth={2.5} />Add product</button></section>

          <section className="metric-grid" aria-label="Inventory summary">
            <article className="metric-card"><div className="metric-top"><span>Total stock units</span><span className="metric-icon mint"><Boxes size={17} /></span></div><div className="metric-value">{stockUnits.toLocaleString()}<small>units</small></div><div className="metric-foot"><span className="trend-positive"><TrendingUp size={13} /> 8.2%</span><span>vs. last month</span></div><div className="sparkline green"><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></div></article>
            <article className="metric-card"><div className="metric-top"><span>Stock value</span><span className="metric-icon peach"><Tag size={17} /></span></div><div className="metric-value"><small className="currency">$</small>{stockValue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div><div className="metric-foot"><span className="trend-positive"><TrendingUp size={13} /> 3.4%</span><span>vs. last month</span></div><div className="sparkline orange"><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></div></article>
            <article className="metric-card"><div className="metric-top"><span>Needs attention</span><span className="metric-icon yellow"><AlertTriangle size={17} /></span></div><div className="metric-value">{lowCount + outCount}<small>products</small></div><div className="metric-foot"><span className="metric-muted"><b>{outCount}</b> out of stock</span><span className="metric-muted"><b>{lowCount}</b> running low</span></div><div className="attention-track"><span style={{ width: `${products.length ? ((lowCount + outCount) / products.length) * 100 : 0}%` }} /></div></article>
            <article className="metric-card"><div className="metric-top"><span>Active products</span><span className="metric-icon blue"><Package size={17} /></span></div><div className="metric-value">{products.length.toString().padStart(2, '0')}<small>products</small></div><div className="metric-foot"><span className="metric-muted">Across</span><span className="category-chip">{categoryCount} categories</span></div><div className="category-dots"><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></div></article>
          </section>

          <section className="inventory-panel" id="inventory">
            <div className="panel-heading"><div><div className="section-title"><h2>Inventory</h2><span className="count-badge">{products.length}</span></div><p>Your products and current stock levels.</p></div><div className="panel-actions"><button className="secondary-button export-button" type="button" onClick={exportCsv}><ArrowDownToLine size={15} />Export</button><button className="secondary-button filter-button" type="button" onClick={() => setFilter(filter === 'all' ? 'low' : 'all')}><SlidersHorizontal size={15} />Filter{filter !== 'all' && <span className="filter-active-dot" />}</button><button className="primary-button compact" type="button" onClick={openNewProduct}><Plus size={16} />Add product</button></div></div>
            <div className="inventory-toolbar"><div className="filter-tabs" role="group" aria-label="Filter products"><button type="button" className={filter === 'all' ? 'selected' : ''} onClick={() => setFilter('all')}>All products <span>{products.length}</span></button><button type="button" className={filter === 'low' ? 'selected' : ''} onClick={() => setFilter('low')}>Low stock <span>{lowCount}</span></button><button type="button" className={filter === 'out' ? 'selected' : ''} onClick={() => setFilter('out')}>Out of stock <span>{outCount}</span></button></div><div className="table-tools"><label className="search-field"><Search size={15} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search products..." aria-label="Search products" /><kbd>⌘ K</kbd></label><label className="category-select"><ListFilter size={14} /><select value={category} onChange={(event) => setCategory(event.target.value)} aria-label="Filter category">{categories.map((item) => <option key={item}>{item}</option>)}</select><ChevronDown size={13} /></label></div></div>
            <div className="table-wrap"><table><thead><tr><th className="product-head">PRODUCT</th><th>SKU</th><th>CATEGORY</th><th>PRICE</th><th>STOCK LEVEL</th><th>STATUS</th><th><span className="sr-only">Actions</span></th></tr></thead><tbody>{visibleProducts.map((product, index) => {
              const status = getStockStatus(product)
              const percent = Math.min(100, Math.round(product.quantity / Math.max(product.reorderAt * 4, 1) * 100))
              return <tr key={product.id} className="product-row" style={{ animationDelay: `${index * 35}ms` }}><td><button className="product-cell" type="button" onClick={() => openEditProduct(product)}><span className={`product-thumb thumb-${index % 6}`}><Package size={18} strokeWidth={1.7} /></span><span className="product-name">{product.name}<small>Updated {formatDate(product.updatedAt)}</small></span></button></td><td className="sku-cell">{product.sku}</td><td><span className="category-label"><i className={`category-dot dot-${index % 5}`} />{product.category}</span></td><td className="price-cell">${product.price.toFixed(2)}</td><td><div className="stock-meter"><div className="stock-meter-top"><strong>{product.quantity} <small>units</small></strong><span>Reorder at {product.reorderAt}</span></div><div className="meter-track"><span className={`meter-fill ${status}`} style={{ width: `${percent}%` }} /></div></div></td><td><span className={`status-pill ${status}`}><i />{status === 'out' ? 'Out of stock' : status === 'low' ? 'Low stock' : 'In stock'}</span></td><td><div className="row-actions"><button type="button" aria-label={`Decrease ${product.name} stock`} title="Remove one unit" onClick={() => changeStock(product, -1)} disabled={product.quantity === 0}>−</button><button type="button" aria-label={`Increase ${product.name} stock`} title="Add one unit" onClick={() => changeStock(product, 1)}>+</button><button type="button" aria-label={`Edit ${product.name}`} title="Edit product" onClick={() => openEditProduct(product)}><Ellipsis size={16} /></button></div></td></tr>
            })}</tbody></table>{visibleProducts.length === 0 && <div className="empty-state"><div className="empty-icon"><Search size={20} /></div><strong>No products found</strong><p>Try another search or adjust your filters.</p><button type="button" onClick={() => { setQuery(''); setFilter('all'); setCategory('All categories') }}>Clear filters</button></div>}</div>
            <div className="table-footer"><span>Showing <strong>{visibleProducts.length ? 1 : 0}–{visibleProducts.length}</strong> of <strong>{visibleProducts.length}</strong> products</span><button type="button" className="refresh-button" onClick={reloadInventory}><Command size={13} />Local inventory</button></div>
          </section>
          <footer className="page-footer"><span><span className="live-dot" />Inventory synced locally</span><span>InventoryPro <i /> Built for clear stock decisions</span></footer>
        </div>
      </main>

      {notice && <div className="toast" role="status"><span className="toast-check">✓</span>{notice}<button type="button" aria-label="Dismiss message" onClick={() => setNotice('')}><X size={15} /></button></div>}
      {showForm && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowForm(false) }}><section className="product-modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div className="modal-heading"><div><span className="modal-kicker">PRODUCT DETAILS</span><h2 id="modal-title">{editing ? 'Edit product' : 'Add a product'}</h2><p>Keep your stock records accurate and up to date.</p></div><button type="button" className="icon-button" aria-label="Close dialog" onClick={() => setShowForm(false)}><X size={17} /></button></div><form onSubmit={handleSubmit} noValidate><label className="form-field full-field">Product name<input name="name" defaultValue={editing?.name} placeholder="e.g. Everyday canvas tote" autoFocus /></label><div className="form-grid"><label className="form-field">SKU<input name="sku" defaultValue={editing?.sku} placeholder="e.g. BAG-1042" /></label><label className="form-field">Category<input name="category" defaultValue={editing?.category} placeholder="e.g. Accessories" /></label><label className="form-field">Unit price <span className="input-prefix"><span>$</span><input name="price" type="number" min="0" step="0.01" defaultValue={editing?.price ?? ''} placeholder="0.00" /></span></label><label className="form-field">Quantity<input name="quantity" type="number" min="0" step="1" defaultValue={editing?.quantity ?? ''} placeholder="0" /></label><label className="form-field full-field">Reorder point<input name="reorderAt" type="number" min="0" step="1" defaultValue={editing?.reorderAt ?? ''} placeholder="10" /><small>We’ll flag this product when stock reaches this level.</small></label></div>{formError && <p className="form-error" role="alert"><AlertTriangle size={15} />{formError}</p>}<div className="modal-footer"><button type="button" className="secondary-button" onClick={() => setShowForm(false)}>Cancel</button><button type="submit" className="primary-button"><CirclePlus size={16} />{editing ? 'Save changes' : 'Add product'}</button></div></form></section></div>}
    </div>
    </>
  )
}

function formatDate(value: string) {
  const date = new Date(value)
  const dateDay = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  const today = Date.UTC(2026, 9, 14)
  const days = Math.floor((today - dateDay) / 86_400_000)
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  return `${days} days ago`
}

export default App
