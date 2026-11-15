import { generateKeyPairSync, sign } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const databaseUrl = process.env.TEST_DATABASE_URL
if (!databaseUrl) {
  throw new Error('TEST_DATABASE_URL must point to a disposable PostgreSQL database. Never use production data.')
}
const parsedDatabaseUrl = new URL(databaseUrl)
const databaseName = decodeURIComponent(parsedDatabaseUrl.pathname.replace(/^\/+/, ''))
if (
  !['postgres:', 'postgresql:'].includes(parsedDatabaseUrl.protocol)
  || !['localhost', '127.0.0.1', '[::1]'].includes(parsedDatabaseUrl.hostname)
  || !/(^|[_-])test([_-]|$)/i.test(databaseName)
) {
  throw new Error('Integration tests require a local PostgreSQL database with "test" in its name; remote and production databases are refused.')
}

const keys = generateKeyPairSync('rsa', { modulusLength: 2048 })
const privateKey = keys.privateKey
process.env.NODE_ENV = 'test'
process.env.DATABASE_URL = databaseUrl
process.env.CLERK_SECRET_KEY = 'sk_test_checkout_integration_only'
process.env.CLERK_JWT_KEY = keys.publicKey.export({ type: 'spki', format: 'pem' }).toString()
process.env.FRONTEND_ORIGIN = 'http://localhost:5173'

const { app } = await import('./server.js')
const { pool } = await import('./database.js')

const managerId = `user_manager_${crypto.randomUUID()}`
const checkoutStaffId = `user_checkout_${crypto.randomUUID()}`
const otherUserId = `user_other_${crypto.randomUUID()}`
let businessId = ''
let storeId = ''
let otherBusinessId = ''
let otherStoreId = ''

function clerkToken(subject: string): string {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const now = Math.floor(Date.now() / 1000)
  const header = encode({ alg: 'RS256', typ: 'JWT' })
  const payload = encode({
    sub: subject,
    sid: `sess_${crypto.randomUUID()}`,
    iss: 'https://checkout-test.clerk.accounts.dev',
    iat: now,
    exp: now + 3600,
  })
  const content = `${header}.${payload}`
  return `${content}.${sign('RSA-SHA256', Buffer.from(content), privateKey).toString('base64url')}`
}

function staffHeaders(
  actor = checkoutStaffId,
  business = businessId,
  store = storeId,
  checkoutToken?: string,
) {
  return {
    authorization: `Bearer ${clerkToken(actor)}`,
    'x-business-id': business,
    'x-store-id': store,
    ...(checkoutToken ? { 'x-checkout-token': checkoutToken } : {}),
  }
}

async function addProduct(name: string, sku: string, price: string, quantity: number, barcode?: string) {
  const product = await pool.query<{ id: string }>(
    `INSERT INTO products (business_id, name, sku, price, reorder_at)
     VALUES ($1, $2, $3, $4, 0) RETURNING id`,
    [businessId, name, sku, price],
  )
  const productId = product.rows[0].id
  await pool.query(
    'INSERT INTO location_stock (business_id, store_id, product_id, quantity) VALUES ($1, $2, $3, $4)',
    [businessId, storeId, productId, quantity],
  )
  if (barcode) {
    await pool.query(
      'INSERT INTO product_barcodes (business_id, product_id, barcode) VALUES ($1, $2, $3)',
      [businessId, productId, barcode],
    )
  }
  return productId
}

async function createCheckout(productId: string, quantity = 1) {
  const response = await app.inject({
    method: 'POST',
    url: '/v1/public/checkout-sessions',
    payload: { storeId, items: [{ productId, quantity }] },
  })
  expect(response.statusCode).toBe(201)
  return response.json() as {
    id: string
    status: string
    revision: number
    expiresAt: string
    checkoutToken: string
    customerToken: string
    currency: string
    subtotal: string
    taxAmount: string
    total: string
    items: Array<{ quantity: number; availabilityStatus: string }>
  }
}

async function getStaffBasket(code: string, business = businessId, store = storeId, actor = checkoutStaffId) {
  return app.inject({
    method: 'GET',
    url: '/v1/staff/checkouts',
    headers: staffHeaders(actor, business, store, code),
  })
}

async function revalidate(code: string) {
  return app.inject({
    method: 'POST',
    url: '/v1/staff/checkouts/revalidate',
    headers: staffHeaders(checkoutStaffId, businessId, storeId, code),
    payload: {},
  })
}

async function complete(code: string, revision: number) {
  return app.inject({
    method: 'POST',
    url: '/v1/staff/checkouts/complete',
    headers: staffHeaders(checkoutStaffId, businessId, storeId, code),
    payload: { revision, paymentConfirmedAtExistingTill: true },
  })
}

describe('checkout API against disposable PostgreSQL', () => {
  beforeAll(async () => {
    await pool.query('SELECT 1 FROM checkout_sessions LIMIT 0')
    const business = await pool.query<{ id: string }>(
      `INSERT INTO businesses (name, currency, tax_rate, tax_mode, live_sales_confirmed_at)
       VALUES ($1, 'USD', 10, 'exclusive', now()) RETURNING id`,
      [`checkout integration ${crypto.randomUUID()}`],
    )
    businessId = business.rows[0].id
    const store = await pool.query<{ id: string }>(
      'INSERT INTO stores (business_id, name) VALUES ($1, $2) RETURNING id',
      [businessId, 'Integration Store'],
    )
    storeId = store.rows[0].id
    const manager = await pool.query<{ id: string }>(
      `INSERT INTO staff_memberships (business_id, clerk_user_id, role)
       VALUES ($1, $2, 'manager') RETURNING id`,
      [businessId, managerId],
    )
    const staff = await pool.query<{ id: string }>(
      `INSERT INTO staff_memberships (business_id, clerk_user_id, role)
       VALUES ($1, $2, 'checkout_staff') RETURNING id`,
      [businessId, checkoutStaffId],
    )
    await pool.query(
      `INSERT INTO staff_store_assignments (business_id, membership_id, store_id)
       VALUES ($1, $2, $3), ($1, $4, $3)`,
      [businessId, manager.rows[0].id, storeId, staff.rows[0].id],
    )

    const otherBusiness = await pool.query<{ id: string }>(
      'INSERT INTO businesses (name) VALUES ($1) RETURNING id',
      [`other business ${crypto.randomUUID()}`],
    )
    otherBusinessId = otherBusiness.rows[0].id
    const otherStore = await pool.query<{ id: string }>(
      'INSERT INTO stores (business_id, name) VALUES ($1, $2) RETURNING id',
      [otherBusinessId, 'Other Store'],
    )
    otherStoreId = otherStore.rows[0].id
    const otherManager = await pool.query<{ id: string }>(
      `INSERT INTO staff_memberships (business_id, clerk_user_id, role)
       VALUES ($1, $2, 'manager') RETURNING id`,
      [otherBusinessId, otherUserId],
    )
    await pool.query(
      `INSERT INTO staff_store_assignments (business_id, membership_id, store_id)
       VALUES ($1, $2, $3)`,
      [otherBusinessId, otherManager.rows[0].id, otherStoreId],
    )
  })

  afterAll(async () => {
    if (businessId && otherBusinessId) {
      await pool.query('DELETE FROM sale_items WHERE business_id = ANY($1::uuid[])', [[businessId, otherBusinessId]])
      await pool.query('DELETE FROM sales WHERE business_id = ANY($1::uuid[])', [[businessId, otherBusinessId]])
      await pool.query('DELETE FROM checkout_sessions WHERE business_id = ANY($1::uuid[])', [[businessId, otherBusinessId]])
      await pool.query('DELETE FROM stock_movements WHERE business_id = ANY($1::uuid[])', [[businessId, otherBusinessId]])
      await pool.query('DELETE FROM audit_events WHERE business_id = ANY($1::uuid[])', [[businessId, otherBusinessId]])
      await pool.query('DELETE FROM import_batches WHERE business_id = ANY($1::uuid[])', [[businessId, otherBusinessId]])
      await pool.query('DELETE FROM products WHERE business_id = ANY($1::uuid[])', [[businessId, otherBusinessId]])
      await pool.query('DELETE FROM staff_memberships WHERE business_id = ANY($1::uuid[])', [[businessId, otherBusinessId]])
      await pool.query('DELETE FROM stores WHERE business_id = ANY($1::uuid[])', [[businessId, otherBusinessId]])
      await pool.query('DELETE FROM businesses WHERE id = ANY($1::uuid[])', [[businessId, otherBusinessId]])
    }
    await app.close()
  })

  it('discovers store-scoped products and invalidates old codes after customer basket edits', async () => {
    const productId = await addProduct('Barcode Product', 'BAR-001', '3.25', 8, '0012345')
    const stores = await app.inject({ method: 'GET', url: '/v1/public/stores' })
    expect(stores.statusCode).toBe(200)
    expect(stores.json()).toEqual(expect.arrayContaining([expect.objectContaining({ storeId, salesEnabled: true })]))

    const found = await app.inject({
      method: 'GET',
      url: `/v1/public/stores/${storeId}/products?barcode=0012345`,
    })
    expect(found.statusCode).toBe(200)
    expect(found.json()).toMatchObject({ productId, quantity: 8, barcode: '0012345' })
    const unknown = await app.inject({
      method: 'GET',
      url: `/v1/public/stores/${storeId}/products?barcode=not-found`,
    })
    expect(unknown.statusCode).toBe(404)

    const created = await createCheckout(productId, 2)
    expect(created.checkoutToken).toMatch(/^[\w-]{40,100}$/)
    expect(new Date(created.expiresAt).getTime()).toBeGreaterThan(Date.now() + 14 * 60_000)
    expect(created.total).toBe('7.1500')

    const edited = await app.inject({
      method: 'PUT',
      url: '/v1/public/customer-session/items',
      headers: { authorization: `Bearer ${created.customerToken}` },
      payload: { revision: created.revision, items: [{ productId, quantity: 3 }] },
    })
    expect(edited.statusCode).toBe(200)
    expect(edited.json()).toMatchObject({ revision: 2, status: 'active' })
    expect((await getStaffBasket(created.checkoutToken)).statusCode).toBe(404)
    expect((await getStaffBasket(edited.json().checkoutToken)).statusCode).toBe(200)
  })

  it('requires approval for revised prices and rejects approval for a stale revision', async () => {
    const productId = await addProduct('Price Change', 'PRICE-001', '10.00', 4)
    const created = await createCheckout(productId)
    await pool.query('UPDATE products SET price = 12.00 WHERE id = $1', [productId])

    const revised = await revalidate(created.checkoutToken)
    expect(revised.statusCode).toBe(200)
    expect(revised.json()).toMatchObject({ changed: true, status: 'approval_required', revision: 2 })

    const approved = await app.inject({
      method: 'POST',
      url: '/v1/public/customer-session/approve',
      headers: { authorization: `Bearer ${created.customerToken}` },
      payload: { revision: 2 },
    })
    expect(approved.statusCode).toBe(200)
    expect(approved.json()).toMatchObject({ status: 'active', approvedRevision: 2 })

    await pool.query('UPDATE products SET price = 13.00 WHERE id = $1', [productId])
    const changedAgain = await revalidate(approved.json().checkoutToken)
    expect(changedAgain.json()).toMatchObject({ status: 'approval_required', revision: 3 })
    const staleApproval = await app.inject({
      method: 'POST',
      url: '/v1/public/customer-session/approve',
      headers: { authorization: `Bearer ${created.customerToken}` },
      payload: { revision: 2 },
    })
    expect(staleApproval.statusCode).toBe(409)
  })

  it('requires customer approval when stock becomes unavailable during checkout', async () => {
    const productId = await addProduct('Unavailable Product', 'UNAVAILABLE-001', '8.00', 1)
    const created = await createCheckout(productId)
    await pool.query(
      'UPDATE location_stock SET quantity = 0 WHERE business_id = $1 AND store_id = $2 AND product_id = $3',
      [businessId, storeId, productId],
    )

    const revised = await revalidate(created.checkoutToken)
    expect(revised.statusCode).toBe(200)
    expect(revised.json()).toMatchObject({
      status: 'approval_required',
      revision: 2,
      items: [expect.objectContaining({ quantity: 0, availabilityStatus: 'unavailable' })],
    })
    expect(revised.json().changes).toEqual([
      expect.objectContaining({ productId, current: expect.objectContaining({ availabilityStatus: 'unavailable' }) }),
    ])

    const approved = await app.inject({
      method: 'POST',
      url: '/v1/public/customer-session/approve',
      headers: { authorization: `Bearer ${created.customerToken}` },
      payload: { revision: 2 },
    })
    expect(approved.statusCode).toBe(200)
    expect(approved.json()).toMatchObject({ status: 'active', approvedRevision: 2 })
    const refused = await complete(approved.json().checkoutToken, 2)
    expect(refused.statusCode).toBe(409)
  })

  it('requires customer approval for staff corrections before issuing a receipt', async () => {
    const productId = await addProduct('Corrected Basket', 'CORRECT-001', '6.00', 5)
    const created = await createCheckout(productId)
    const retrieved = await getStaffBasket(created.checkoutToken)
    expect(retrieved.statusCode).toBe(200)
    expect(retrieved.json()).toMatchObject({ id: created.id, revision: 1, status: 'active' })

    const corrected = await app.inject({
      method: 'PUT',
      url: '/v1/staff/checkouts/items',
      headers: staffHeaders(checkoutStaffId, businessId, storeId, created.checkoutToken),
      payload: { revision: 1, items: [{ productId, quantity: 2 }] },
    })
    expect(corrected.statusCode).toBe(200)
    expect(corrected.json()).toMatchObject({
      status: 'approval_required',
      revision: 2,
      items: [expect.objectContaining({ quantity: 2 })],
    })
    expect((await getStaffBasket(created.checkoutToken)).statusCode).toBe(404)

    const premature = await complete(corrected.json().checkoutToken, 2)
    expect(premature.statusCode).toBe(409)

    const approved = await app.inject({
      method: 'POST',
      url: '/v1/public/customer-session/approve',
      headers: { authorization: `Bearer ${created.customerToken}` },
      payload: { revision: 2 },
    })
    expect(approved.statusCode).toBe(200)
    const sale = await complete(approved.json().checkoutToken, 2)
    expect(sale.statusCode).toBe(201)
    expect(sale.json().receipt).toMatchObject({
      subtotal: '12.0000',
      taxAmount: '1.2000',
      total: '13.2000',
      items: [expect.objectContaining({ productId, quantity: 2 })],
    })
    expect((await pool.query('SELECT quantity FROM location_stock WHERE product_id = $1', [productId])).rows[0].quantity).toBe(3)
  })

  it('rejects unauthenticated staff and cross-business/store access', async () => {
    const productId = await addProduct('Permission Product', 'PERM-001', '1.00', 1)
    const created = await createCheckout(productId)
    const secondCustomer = await createCheckout(productId)
    await pool.query('UPDATE products SET price = 1.50 WHERE id = $1', [productId])
    const secondCustomerRevision = await revalidate(secondCustomer.checkoutToken)
    expect(secondCustomerRevision.json()).toMatchObject({ status: 'approval_required', revision: 2 })
    const unauthenticated = await app.inject({
      method: 'GET',
      url: '/v1/staff/checkouts',
      headers: { 'x-checkout-token': created.checkoutToken },
    })
    expect(unauthenticated.statusCode).toBe(401)

    const invalidIdentity = await app.inject({
      method: 'GET',
      url: '/v1/staff/checkouts',
      headers: {
        ...staffHeaders(checkoutStaffId, businessId, storeId, created.checkoutToken),
        authorization: 'Bearer not-a-valid-clerk-token',
      },
    })
    expect(invalidIdentity.statusCode).toBe(401)

    const crossBusiness = await getStaffBasket(created.checkoutToken, otherBusinessId, otherStoreId, otherUserId)
    expect(crossBusiness.statusCode).toBe(404)
    const unauthorizedBusiness = await getStaffBasket(created.checkoutToken, otherBusinessId, otherStoreId)
    expect(unauthorizedBusiness.statusCode).toBe(403)

    const checkoutStaffManagerAction = await app.inject({
      method: 'POST',
      url: '/v1/staff-memberships',
      headers: {
        ...staffHeaders(checkoutStaffId),
        'content-type': 'application/json',
      },
      payload: { clerkUserId: otherUserId, role: 'manager', storeIds: [storeId] },
    })
    expect(checkoutStaffManagerAction.statusCode).toBe(403)

    const crossCustomerApproval = await app.inject({
      method: 'POST',
      url: '/v1/public/customer-session/approve',
      headers: { authorization: `Bearer ${created.customerToken}` },
      payload: { revision: 2 },
    })
    expect(crossCustomerApproval.statusCode).toBe(409)
    const secondCustomersBasket = await app.inject({
      method: 'GET',
      url: '/v1/public/customer-session',
      headers: { authorization: `Bearer ${secondCustomer.customerToken}` },
    })
    expect(secondCustomersBasket.json()).toMatchObject({
      id: secondCustomer.id,
      status: 'approval_required',
      revision: 2,
    })

    const otherCustomersSession = await app.inject({
      method: 'GET',
      url: '/v1/public/customer-session',
      headers: { authorization: `Bearer ${created.customerToken}` },
    })
    expect(otherCustomersSession.statusCode).toBe(200)
    expect(otherCustomersSession.json().id).not.toBe(secondCustomer.id)

    const customerAttemptAtStaffApi = await app.inject({
      method: 'GET',
      url: '/v1/staff/checkouts',
      headers: {
        ...staffHeaders(checkoutStaffId, businessId, storeId, created.checkoutToken),
        authorization: `Bearer ${created.customerToken}`,
      },
    })
    expect(customerAttemptAtStaffApi.statusCode).toBe(401)
  })

  it('completes a sale once, returns the same receipt on retry, and deducts exact stock', async () => {
    const productId = await addProduct('Sale Product', 'SALE-001', '10.00', 4)
    const created = await createCheckout(productId, 2)
    const checked = await revalidate(created.checkoutToken)
    const code = checked.json().checkoutToken as string
    const revision = checked.json().revision as number

    const attempts = await Promise.all([complete(code, revision), complete(code, revision)])
    expect(attempts.every((response) => response.statusCode === 201 || response.statusCode === 200)).toBe(true)
    const receipts = attempts.map((response) => response.json().receipt)
    expect(receipts[0].id).toBe(receipts[1].id)
    expect(receipts[0]).toMatchObject({
      paymentMethod: 'existing_till_manual_confirmation',
      subtotal: '20.0000',
      taxAmount: '2.0000',
      total: '22.0000',
    })
    expect(receipts[0].items).toHaveLength(1)

    const stock = await pool.query('SELECT quantity FROM location_stock WHERE product_id = $1', [productId])
    expect(stock.rows[0].quantity).toBe(2)
    const sales = await pool.query('SELECT count(*)::integer AS count FROM sales WHERE checkout_session_id = $1', [created.id])
    expect(sales.rows[0].count).toBe(1)
    const movements = await pool.query(
      `SELECT quantity_delta FROM stock_movements WHERE product_id = $1 AND movement_type = 'sale'`,
      [productId],
    )
    expect(movements.rows).toEqual([{ quantity_delta: -2 }])
    const audit = await pool.query(
      `SELECT action, actor_clerk_user_id, entity_id
         FROM audit_events
        WHERE business_id = $1 AND entity_type = 'sale' AND entity_id = $2`,
      [businessId, receipts[0].id],
    )
    expect(audit.rows).toEqual([{
      action: 'sale.completed',
      actor_clerk_user_id: checkoutStaffId,
      entity_id: receipts[0].id,
    }])
  })

  it('does not sell the last unit twice in concurrent sessions', async () => {
    const productId = await addProduct('Last Unit', 'LAST-001', '5.00', 1)
    const [first, second] = await Promise.all([createCheckout(productId), createCheckout(productId)])
    const [firstReady, secondReady] = await Promise.all([
      revalidate(first.checkoutToken),
      revalidate(second.checkoutToken),
    ])
    const results = await Promise.all([
      complete(firstReady.json().checkoutToken, firstReady.json().revision),
      complete(secondReady.json().checkoutToken, secondReady.json().revision),
    ])
    expect(results.filter((result) => result.statusCode === 201).length).toBe(1)
    expect(results.filter((result) => result.statusCode === 409).length).toBe(1)
    const stock = await pool.query('SELECT quantity FROM location_stock WHERE product_id = $1', [productId])
    expect(stock.rows[0].quantity).toBe(0)
    const sales = await pool.query('SELECT count(*)::integer AS count FROM sales WHERE business_id = $1 AND checkout_session_id IN ($2, $3)', [businessId, first.id, second.id])
    expect(sales.rows[0].count).toBe(1)
  })

  it('rolls back sale, stock, and session state when an audit write fails', async () => {
    const productId = await addProduct('Rollback Product', 'ROLL-001', '4.00', 3)
    const created = await createCheckout(productId, 2)
    const ready = await revalidate(created.checkoutToken)
    const code = ready.json().checkoutToken as string
    const revision = ready.json().revision as number
    await pool.query(`
      CREATE OR REPLACE FUNCTION inventorypro_test_fail_sale_audit() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.action = 'sale.completed' THEN RAISE EXCEPTION 'intentional integration rollback'; END IF;
        RETURN NEW;
      END $$`)
    await pool.query(`
      CREATE TRIGGER inventorypro_test_fail_sale_audit
      BEFORE INSERT ON audit_events
      FOR EACH ROW EXECUTE FUNCTION inventorypro_test_fail_sale_audit()`)
    try {
      const failed = await complete(code, revision)
      expect(failed.statusCode).toBe(500)
    } finally {
      await pool.query('DROP TRIGGER IF EXISTS inventorypro_test_fail_sale_audit ON audit_events')
      await pool.query('DROP FUNCTION IF EXISTS inventorypro_test_fail_sale_audit()')
    }
    const stock = await pool.query('SELECT quantity FROM location_stock WHERE product_id = $1', [productId])
    expect(stock.rows[0].quantity).toBe(3)
    const sale = await pool.query('SELECT count(*)::integer AS count FROM sales WHERE checkout_session_id = $1', [created.id])
    expect(sale.rows[0].count).toBe(0)
    const status = await pool.query('SELECT status FROM checkout_sessions WHERE id = $1', [created.id])
    expect(status.rows[0].status).toBe('active')
  })

  it('expires checkout codes and reports them unusable', async () => {
    const productId = await addProduct('Expiry Product', 'EXPIRE-001', '2.00', 2)
    const created = await createCheckout(productId)
    await pool.query("UPDATE checkout_sessions SET expires_at = now() - interval '1 second' WHERE id = $1", [created.id])
    expect((await getStaffBasket(created.checkoutToken)).statusCode).toBe(410)
    const status = await pool.query('SELECT status FROM checkout_sessions WHERE id = $1', [created.id])
    expect(status.rows[0].status).toBe('expired')
  })
})
