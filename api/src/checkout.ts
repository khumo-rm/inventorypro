import { createHash, createHmac, randomBytes } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import type { Pool, PoolClient } from 'pg'
import { z } from 'zod'
import { ApiError, requireStaff } from './authorization.js'
import { config } from './config.js'

const expiryMinutes = 15
const idSchema = z.string().uuid()
const basketSchema = z.object({
  items: z.array(z.object({
    productId: idSchema,
    quantity: z.number().int().positive().max(10000),
  })).max(200),
}).superRefine(({ items }, context) => {
  if (new Set(items.map((item) => item.productId)).size !== items.length) {
    context.addIssue({ code: 'custom', message: 'A product can appear only once in a basket.' })
  }
})
const staffCorrectionSchema = basketSchema.extend({
  revision: z.number().int().positive(),
})

type BasketItem = z.infer<typeof basketSchema>['items'][number]
type SessionRow = {
  id: string
  business_id: string
  store_id: string
  status: 'active' | 'approval_required' | 'completed' | 'cancelled' | 'expired'
  revision: number
  approved_revision: number | null
  currency: string
  tax_rate: string
  tax_mode: 'inclusive' | 'exclusive'
  subtotal: string
  tax_amount: string
  total: string
  expires_at: Date
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

function customerToken(): string {
  return randomBytes(32).toString('base64url')
}

function checkoutToken(sessionId: string, revision: number): string {
  return createHmac('sha256', config.CLERK_SECRET_KEY)
    .update(`inventorypro.checkout.v1:${sessionId}:${revision}`)
    .digest('base64url')
}

function currencyDigits(currency: string): number {
  const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits
  if (digits === undefined) throw new Error(`Unable to determine currency precision for ${currency}.`)
  return digits
}

async function appendEvent(
  client: PoolClient,
  session: Pick<SessionRow, 'business_id' | 'store_id' | 'id' | 'revision'>,
  actorType: 'customer' | 'staff' | 'system',
  actorId: string | null,
  action: string,
  details: Record<string, unknown> = {},
): Promise<void> {
  await client.query(
    `INSERT INTO checkout_events
       (business_id, store_id, checkout_session_id, actor_type, actor_id, action, revision, details)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [session.business_id, session.store_id, session.id, actorType, actorId, action, session.revision, JSON.stringify(details)],
  )
}

async function loadSession(
  client: Pool | PoolClient,
  where: 'customer_token_hash' | 'checkout_token_hash',
  token: string,
  lock = false,
  scope?: { businessId: string; storeId: string },
): Promise<SessionRow | null> {
  const scopeSql = scope ? 'AND business_id = $2 AND store_id = $3' : ''
  const values = scope
    ? [hashToken(token), scope.businessId, scope.storeId]
    : [hashToken(token)]
  const result = await client.query<SessionRow>(
    `SELECT id, business_id, store_id, status, revision, approved_revision,
            currency, tax_rate, tax_mode, subtotal, tax_amount, total, expires_at
       FROM checkout_sessions
      WHERE ${where} = $1 ${scopeSql}
      ${lock ? 'FOR UPDATE' : ''}`,
    values,
  )
  return result.rows[0] ?? null
}

async function readItems(client: Pool | PoolClient, session: SessionRow) {
  const result = await client.query(
    `SELECT i.product_id AS "productId", i.product_name AS "name", i.sku,
            i.quantity, i.unit_price AS "unitPrice",
            i.discount_percent AS "discountPercent", i.line_total AS "lineTotal",
            i.availability_status AS "availabilityStatus"
       FROM checkout_session_items i
      WHERE i.checkout_session_id = $1
      ORDER BY i.product_name`,
    [session.id],
  )
  return result.rows
}

async function readSale(client: Pool | PoolClient, sessionId: string) {
  const sale = await client.query(
    `SELECT id, currency, subtotal, tax_amount AS "taxAmount", total,
            payment_method AS "paymentMethod", staff_clerk_user_id AS "staffId",
            created_at AS "createdAt"
       FROM sales WHERE checkout_session_id = $1`,
    [sessionId],
  )
  if (!sale.rowCount) return null
  const items = await client.query(
    `SELECT product_id AS "productId", product_name AS "name", sku, quantity,
            unit_price AS "unitPrice", discount_percent AS "discountPercent",
            line_total AS "lineTotal"
       FROM sale_items WHERE sale_id = $1 ORDER BY product_name`,
    [sale.rows[0].id],
  )
  return { ...sale.rows[0], items: items.rows }
}

async function sessionResponse(
  client: Pool | PoolClient,
  session: SessionRow,
  includeCheckoutToken: boolean,
) {
  const result: Record<string, unknown> = {
    id: session.id,
    storeId: session.store_id,
    status: session.status,
    revision: session.revision,
    approvedRevision: session.approved_revision,
    currency: session.currency.trim(),
    taxRate: session.tax_rate,
    taxMode: session.tax_mode,
    subtotal: session.subtotal,
    taxAmount: session.tax_amount,
    total: session.total,
    expiresAt: session.expires_at,
    items: await readItems(client, session),
  }
  const revisionEvent = await client.query<{ details: { changes?: unknown } }>(
    `SELECT details FROM checkout_events
      WHERE checkout_session_id = $1 AND revision = $2
        AND action IN ('basket.revised', 'basket.corrected')
      ORDER BY created_at DESC LIMIT 1`,
    [session.id, session.revision],
  )
  if (revisionEvent.rows[0]?.details.changes) result.changes = revisionEvent.rows[0].details.changes
  if (includeCheckoutToken && session.status !== 'completed' && session.status !== 'cancelled' && session.status !== 'expired') {
    result.checkoutToken = checkoutToken(session.id, session.revision)
  }
  if (session.status === 'completed') result.receipt = await readSale(client, session.id)
  return result
}

async function expireIfNeeded(client: PoolClient, session: SessionRow): Promise<SessionRow> {
  if (
    (session.status === 'active' || session.status === 'approval_required')
  ) {
    const result = await client.query<SessionRow>(
      `UPDATE checkout_sessions SET status = 'expired', updated_at = now()
        WHERE id = $1 AND expires_at <= now()
          AND status IN ('active', 'approval_required')
        RETURNING id, business_id, store_id, status, revision, approved_revision,
                  currency, tax_rate, tax_mode, subtotal, tax_amount, total, expires_at`,
      [session.id],
    )
    if (result.rowCount) {
      session = result.rows[0]
      await appendEvent(client, session, 'system', null, 'session.expired')
    }
  }
  return session
}

async function recalculateTotals(client: PoolClient, session: SessionRow): Promise<void> {
  const digits = currencyDigits(session.currency.trim())
  const result = await client.query<{ subtotal: string; tax_amount: string; total: string }>(
    `WITH basket AS (
       SELECT COALESCE(SUM(line_total), 0)::numeric AS gross
         FROM checkout_session_items WHERE checkout_session_id = $1
     ), tax AS (
       SELECT gross,
              CASE WHEN $2 = 'inclusive'
                THEN round(gross * $3::numeric / NULLIF(100 + $3::numeric, 0), $4)
                ELSE round(gross * $3::numeric / 100, $4)
              END AS tax_amount
         FROM basket
     )
     SELECT CASE WHEN $2 = 'inclusive' THEN gross - tax_amount ELSE gross END AS subtotal,
            tax_amount,
            CASE WHEN $2 = 'inclusive' THEN gross ELSE gross + tax_amount END AS total
       FROM tax`,
    [session.id, session.tax_mode, session.tax_rate, digits],
  )
  const totals = result.rows[0]
  await client.query(
    `UPDATE checkout_sessions
        SET subtotal = $2, tax_amount = $3, total = $4, updated_at = now()
      WHERE id = $1`,
    [session.id, totals.subtotal, totals.tax_amount, totals.total],
  )
  session.subtotal = totals.subtotal
  session.tax_amount = totals.tax_amount
  session.total = totals.total
}

async function replaceItems(
  client: PoolClient,
  session: SessionRow,
  requested: BasketItem[],
  options: { allowReduction: boolean; missingUnavailable: boolean },
): Promise<{
  changed: boolean
  requiresApproval: boolean
  unavailable: string[]
  changes: Array<{
    productId: string
    name: string
    previous: { quantity: number; unitPrice: string; discountPercent: string } | null
    current: { quantity: number; unitPrice: string; discountPercent: string; availabilityStatus: string }
  }>
}> {
  const digits = currencyDigits(session.currency.trim())
  const previous = await readItems(client, session)
  const previousById = new Map(previous.map((item) => [String(item.productId), item]))
  const next: Array<{
    productId: string
    name: string
    sku: string
    quantity: number
    unitPrice: string
    discountPercent: string
    availability: 'available' | 'reduced' | 'unavailable'
    lineTotal: string
  }> = []
  const unavailable: string[] = []
  const changes: Array<{
    productId: string
    name: string
    previous: { quantity: number; unitPrice: string; discountPercent: string } | null
    current: { quantity: number; unitPrice: string; discountPercent: string; availabilityStatus: string }
  }> = []
  let changed = false
  let requiresApproval = false

  for (const item of requested) {
    const result = await client.query<{
      id: string
      name: string
      sku: string
      price: string
      discount_percent: string
      quantity: number | null
    }>(
      `SELECT p.id, p.name, p.sku, p.price, p.discount_percent, ls.quantity
         FROM products p
         LEFT JOIN location_stock ls
           ON ls.business_id = p.business_id AND ls.store_id = $2 AND ls.product_id = p.id
        WHERE p.business_id = $1 AND p.id = $3 AND p.active = true`,
      [session.business_id, session.store_id, item.productId],
    )
    const product = result.rows[0]
    const old = previousById.get(item.productId)
    if (!product) {
      if (!options.missingUnavailable || !old) throw new ApiError(409, 'A basket product is no longer available. Refresh the catalog and remove it.')
      next.push({
        productId: item.productId,
        name: String(old.name),
        sku: String(old.sku),
        quantity: 0,
        unitPrice: String(old.unitPrice),
        discountPercent: String(old.discountPercent),
        availability: 'unavailable',
        lineTotal: '0',
      })
      unavailable.push(item.productId)
      changed = true
      requiresApproval = true
      changes.push({
        productId: item.productId,
        name: String(old.name),
        previous: {
          quantity: Number(old.quantity),
          unitPrice: String(old.unitPrice),
          discountPercent: String(old.discountPercent),
        },
        current: { quantity: 0, unitPrice: String(old.unitPrice), discountPercent: String(old.discountPercent), availabilityStatus: 'unavailable' },
      })
      continue
    }

    const stock = Number(product.quantity ?? 0)
    const quantity = options.allowReduction ? Math.min(item.quantity, stock) : item.quantity
    if (!options.allowReduction && quantity > stock) {
      throw new ApiError(409, `${product.name} has only ${stock} available at this store.`)
    }
    const availability: 'available' | 'reduced' | 'unavailable' = stock === 0
      ? 'unavailable'
      : quantity < item.quantity ? 'reduced' : 'available'
    const line = await client.query<{ line_total: string }>(
      'SELECT round($1::numeric * (1 - $2::numeric / 100) * $3::integer, $4) AS line_total',
      [product.price, product.discount_percent, quantity, digits],
    )
    const snapshot = {
      productId: product.id,
      name: product.name,
      sku: product.sku,
      quantity,
      unitPrice: product.price,
      discountPercent: product.discount_percent,
      availability,
      lineTotal: line.rows[0].line_total,
    }
    if (
      !old
      || Number(old.quantity) !== quantity
      || String(old.unitPrice) !== snapshot.unitPrice
      || String(old.discountPercent) !== snapshot.discountPercent
      || String(old.name) !== snapshot.name
      || String(old.sku) !== snapshot.sku
      || String(old.availabilityStatus) !== availability
    ) changed = true
    if (
      availability !== 'available'
      || (old !== undefined && (
        String(old.unitPrice) !== snapshot.unitPrice
        || String(old.discountPercent) !== snapshot.discountPercent
        || String(old.name) !== snapshot.name
      ))
    ) requiresApproval = true
    if (
      !old
      || Number(old.quantity) !== quantity
      || String(old.unitPrice) !== snapshot.unitPrice
      || String(old.discountPercent) !== snapshot.discountPercent
      || String(old.name) !== snapshot.name
      || String(old.availabilityStatus) !== availability
    ) {
      changes.push({
        productId: product.id,
        name: product.name,
        previous: old ? {
          quantity: Number(old.quantity),
          unitPrice: String(old.unitPrice),
          discountPercent: String(old.discountPercent),
        } : null,
        current: {
          quantity,
          unitPrice: snapshot.unitPrice,
          discountPercent: snapshot.discountPercent,
          availabilityStatus: availability,
        },
      })
    }
    if (availability !== 'available') unavailable.push(product.id)
    next.push(snapshot)
  }

  await client.query('DELETE FROM checkout_session_items WHERE checkout_session_id = $1', [session.id])
  for (const item of next) {
    await client.query(
      `INSERT INTO checkout_session_items
         (business_id, store_id, checkout_session_id, product_id, product_name, sku,
          quantity, unit_price, discount_percent, line_total, availability_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        session.business_id, session.store_id, session.id, item.productId, item.name,
        item.sku, item.quantity, item.unitPrice, item.discountPercent, item.lineTotal,
        item.availability,
      ],
    )
  }
  await recalculateTotals(client, session)
  return { changed, requiresApproval, unavailable, changes }
}

async function rotateRevision(
  client: PoolClient,
  session: SessionRow,
  status: SessionRow['status'],
  approvedRevision: number | null,
): Promise<void> {
  const revision = session.revision + 1
  const nextToken = checkoutToken(session.id, revision)
  const result = await client.query<SessionRow>(
    `UPDATE checkout_sessions
        SET revision = $2, status = $3, approved_revision = $4,
            checkout_token_hash = $5,
            expires_at = now() + ($6::integer * interval '1 minute'),
            updated_at = now()
      WHERE id = $1
      RETURNING id, business_id, store_id, status, revision, approved_revision,
                currency, tax_rate, tax_mode, subtotal, tax_amount, total, expires_at`,
    [session.id, revision, status, approvedRevision, hashToken(nextToken), expiryMinutes],
  )
  Object.assign(session, result.rows[0])
}

async function loadCurrentStore(client: PoolClient, storeId: string) {
  const result = await client.query<{
    business_id: string
    currency: string | null
    tax_rate: string | null
    tax_mode: 'inclusive' | 'exclusive' | null
    live_sales_confirmed_at: Date | null
  }>(
    `SELECT b.id AS business_id, b.currency, b.tax_rate, b.tax_mode, b.live_sales_confirmed_at
       FROM stores s JOIN businesses b ON b.id = s.business_id
      WHERE s.id = $1`,
    [storeId],
  )
  return result.rows[0] ?? null
}

async function revalidate(
  client: PoolClient,
  session: SessionRow,
  staffId: string,
) {
  const currentSettings = await client.query<{
    currency: string | null
    tax_rate: string | null
    tax_mode: 'inclusive' | 'exclusive' | null
    live_sales_confirmed_at: Date | null
  }>(
    `SELECT currency, tax_rate, tax_mode, live_sales_confirmed_at
       FROM businesses WHERE id = $1`,
    [session.business_id],
  )
  const settings = currentSettings.rows[0]
  if (!settings?.live_sales_confirmed_at || !settings.currency || settings.tax_rate === null || !settings.tax_mode) {
    throw new ApiError(409, 'A manager must confirm the store currency and tax settings before checkout can continue.')
  }
  const settingsChanged = settings.currency.trim() !== session.currency.trim()
    || settings.tax_rate !== session.tax_rate
    || settings.tax_mode !== session.tax_mode
  if (settingsChanged) {
    session.currency = settings.currency
    session.tax_rate = settings.tax_rate
    session.tax_mode = settings.tax_mode
  }
  const items = await readItems(client, session)
  const requested: BasketItem[] = items.map((item) => ({
    productId: String(item.productId),
    quantity: Number(item.quantity),
  }))
  const result = await replaceItems(client, session, requested, {
    allowReduction: true,
    missingUnavailable: true,
  })
  if (result.changed || settingsChanged) {
    await rotateRevision(client, session, 'approval_required', null)
    await appendEvent(client, session, 'staff', staffId, 'basket.revised', {
      unavailableProductIds: result.unavailable,
      settingsChanged,
      changes: result.changes,
    })
    return { changed: true, reason: 'Prices or available quantities changed. Customer approval is required.' }
  }
  return { changed: false, reason: '' }
}

function ensureNotExpired(session: SessionRow): void {
  if (session.status === 'expired') throw new ApiError(410, 'This checkout code has expired. Ask the customer to generate a new one.')
}

export async function registerCheckoutRoutes(app: FastifyInstance, pool: Pool): Promise<void> {
  function bearerFromRequest(request: { headers: Record<string, string | string[] | undefined> }): string | null {
    const header = request.headers.authorization
    const value = typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7) : ''
    return value.length >= 40 && value.length <= 100 ? value : null
  }

  function checkoutCodeFromRequest(request: { headers: Record<string, string | string[] | undefined> }): string | null {
    const value = request.headers['x-checkout-token']
    return typeof value === 'string' && value.length >= 40 && value.length <= 100 ? value : null
  }

  app.get('/v1/public/stores', async (_request, reply) => {
    const result = await pool.query(
      `SELECT s.id AS "storeId", s.name AS "storeName",
              b.id AS "businessId", b.name AS "businessName",
              b.currency, b.tax_rate AS "taxRate", b.tax_mode AS "taxMode",
              (b.live_sales_confirmed_at IS NOT NULL
               AND b.currency IS NOT NULL AND b.tax_rate IS NOT NULL AND b.tax_mode IS NOT NULL) AS "salesEnabled"
         FROM stores s JOIN businesses b ON b.id = s.business_id
        ORDER BY b.name, s.name`,
    )
    return reply.send(result.rows)
  })

  app.get('/v1/public/stores/:storeId/products', async (request, reply) => {
    const params = z.object({ storeId: idSchema }).safeParse(request.params)
    const query = z.object({ barcode: z.string().trim().min(1).max(100).optional() }).safeParse(request.query)
    if (!params.success || !query.success) return reply.code(400).send({ error: 'Store or barcode is invalid.' })
    const store = await pool.query(
      `SELECT b.id AS business_id, b.currency, b.tax_rate, b.tax_mode,
              b.live_sales_confirmed_at
         FROM stores s JOIN businesses b ON b.id = s.business_id
        WHERE s.id = $1`,
      [params.data.storeId],
    )
    if (!store.rowCount) return reply.code(404).send({ error: 'Store not found.' })
    const { business_id: businessId } = store.rows[0]
    const base = `SELECT p.id AS "productId", p.name, p.sku, p.category, p.price,
                         p.discount_percent AS "discountPercent",
                         COALESCE(ls.quantity, 0) AS quantity, pb.barcode,
                         (COALESCE(ls.quantity, 0) > 0) AS available,
                         $2::text AS currency, $3::numeric AS "taxRate", $4::text AS "taxMode",
                         ($5::timestamptz IS NOT NULL) AS "salesEnabled"
                    FROM products p
                    LEFT JOIN location_stock ls
                      ON ls.business_id = p.business_id AND ls.store_id = $1 AND ls.product_id = p.id
                    LEFT JOIN product_barcodes pb
                      ON pb.business_id = p.business_id AND pb.product_id = p.id
                   WHERE p.business_id = $6 AND p.active = true`
    const result = query.data.barcode
      ? await pool.query(
        `${base} AND upper(trim(pb.barcode)) = upper(trim($7)) LIMIT 1`,
        [
          params.data.storeId, store.rows[0].currency, store.rows[0].tax_rate,
          store.rows[0].tax_mode, store.rows[0].live_sales_confirmed_at,
          businessId, query.data.barcode,
        ],
      )
      : await pool.query(
        `${base} ORDER BY p.name LIMIT 500`,
        [
          params.data.storeId, store.rows[0].currency, store.rows[0].tax_rate,
          store.rows[0].tax_mode, store.rows[0].live_sales_confirmed_at, businessId,
        ],
      )
    if (query.data.barcode && !result.rowCount) return reply.code(404).send({ error: 'No product matches this barcode at the selected store.' })
    return reply.send(query.data.barcode ? result.rows[0] : result.rows)
  })

  app.post('/v1/public/checkout-sessions', async (request, reply) => {
    const parsed = z.object({ storeId: idSchema }).and(basketSchema).safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Checkout basket is invalid.', details: parsed.error.issues })
    if (!parsed.data.items.length) return reply.code(400).send({ error: 'Add at least one item before checkout.' })
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      const store = await loadCurrentStore(client, parsed.data.storeId)
      if (!store) throw new ApiError(404, 'Store not found.')
      if (!store.currency || store.tax_rate === null || !store.tax_mode || !store.live_sales_confirmed_at) {
        throw new ApiError(409, 'This store is not accepting sales until a manager confirms currency and tax settings.')
      }
      const id = crypto.randomUUID()
      const guestToken = customerToken()
      const session: SessionRow = {
        id,
        business_id: store.business_id,
        store_id: parsed.data.storeId,
        status: 'active',
        revision: 1,
        approved_revision: null,
        currency: store.currency,
        tax_rate: store.tax_rate,
        tax_mode: store.tax_mode,
        subtotal: '0',
        tax_amount: '0',
        total: '0',
        expires_at: new Date(Date.now() + expiryMinutes * 60_000),
      }
      const code = checkoutToken(id, 1)
      await client.query(
        `INSERT INTO checkout_sessions
           (id, business_id, store_id, customer_token_hash, checkout_token_hash,
            currency, tax_rate, tax_mode, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now() + ($9::integer * interval '1 minute'))`,
        [
          id, session.business_id, session.store_id, hashToken(guestToken), hashToken(code),
          session.currency, session.tax_rate, session.tax_mode, expiryMinutes,
        ],
      )
      const snapshots = await replaceItems(client, session, parsed.data.items, {
        allowReduction: false,
        missingUnavailable: false,
      })
      if (snapshots.unavailable.length) throw new ApiError(409, 'Some basket items are unavailable.')
      await appendEvent(client, session, 'customer', null, 'session.created')
      await client.query('COMMIT')
      return reply.code(201).send({
        ...await sessionResponse(pool, session, true),
        customerToken: guestToken,
      })
    } catch (error) {
      await client.query('ROLLBACK')
      if (error instanceof ApiError) return reply.code(error.statusCode).send({ error: error.message })
      throw error
    } finally {
      client.release()
    }
  })

  app.get('/v1/public/customer-session', async (request, reply) => {
    const token = bearerFromRequest(request)
    if (!token) return reply.code(401).send({ error: 'Customer session token is missing or invalid.' })
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      let session = await loadSession(client, 'customer_token_hash', token, true)
      if (!session) {
        await client.query('ROLLBACK')
        return reply.code(404).send({ error: 'Customer basket was not found.' })
      }
      session = await expireIfNeeded(client, session)
      await client.query('COMMIT')
      return reply.send(await sessionResponse(pool, session, true))
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  })

  app.put('/v1/public/customer-session/items', async (request, reply) => {
    const token = bearerFromRequest(request)
    const parsed = z.object({ revision: z.number().int().positive() }).and(basketSchema).safeParse(request.body)
    if (!token) return reply.code(401).send({ error: 'Customer session token is missing or invalid.' })
    if (!parsed.success) return reply.code(400).send({ error: 'Basket update is invalid.' })
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      let session = await loadSession(client, 'customer_token_hash', token, true)
      if (!session) throw new ApiError(404, 'Customer basket was not found.')
      session = await expireIfNeeded(client, session)
      ensureNotExpired(session)
      if (session.status === 'completed' || session.status === 'cancelled') throw new ApiError(409, 'This checkout session can no longer be edited.')
      if (session.revision !== parsed.data.revision) throw new ApiError(409, 'Basket changed in another tab. Refresh before editing.')
      if (!parsed.data.items.length) {
        await rotateRevision(client, session, 'cancelled', null)
        await appendEvent(client, session, 'customer', null, 'session.cancelled', { reason: 'empty basket' })
      } else {
        const update = await replaceItems(client, session, parsed.data.items, {
          allowReduction: true,
          missingUnavailable: true,
        })
        const approvalRequired = session.status === 'approval_required' || update.requiresApproval
        await rotateRevision(client, session, approvalRequired ? 'approval_required' : 'active', null)
        await appendEvent(client, session, 'customer', null, 'basket.edited')
      }
      await client.query('COMMIT')
      return reply.send(await sessionResponse(pool, session, true))
    } catch (error) {
      await client.query('ROLLBACK')
      if (error instanceof ApiError) return reply.code(error.statusCode).send({ error: error.message })
      throw error
    } finally {
      client.release()
    }
  })

  app.post('/v1/public/customer-session/approve', async (request, reply) => {
    const token = bearerFromRequest(request)
    const body = z.object({ revision: z.number().int().positive() }).safeParse(request.body)
    if (!token) return reply.code(401).send({ error: 'Customer session token is missing or invalid.' })
    if (!body.success) return reply.code(400).send({ error: 'Approval request is invalid.' })
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      let session = await loadSession(client, 'customer_token_hash', token, true)
      if (!session) throw new ApiError(404, 'Customer basket was not found.')
      session = await expireIfNeeded(client, session)
      ensureNotExpired(session)
      if (session.status !== 'approval_required') throw new ApiError(409, 'This basket does not have a revised version awaiting approval.')
      if (session.revision !== body.data.revision) throw new ApiError(409, 'Basket changed again. Review the latest revision before approving.')
      const result = await client.query<SessionRow>(
        `UPDATE checkout_sessions
            SET status = 'active', approved_revision = $2, updated_at = now()
          WHERE id = $1
          RETURNING id, business_id, store_id, status, revision, approved_revision,
                    currency, tax_rate, tax_mode, subtotal, tax_amount, total, expires_at`,
        [session.id, session.revision],
      )
      session = result.rows[0]
      await client.query(
        `UPDATE checkout_session_items
            SET availability_status = 'available'
          WHERE checkout_session_id = $1 AND availability_status = 'reduced'`,
        [session.id],
      )
      await appendEvent(client, session, 'customer', null, 'basket.approved')
      await client.query('COMMIT')
      return reply.send(await sessionResponse(pool, session, true))
    } catch (error) {
      await client.query('ROLLBACK')
      if (error instanceof ApiError) return reply.code(error.statusCode).send({ error: error.message })
      throw error
    } finally {
      client.release()
    }
  })

  app.post('/v1/public/customer-session/cancel', async (request, reply) => {
    const token = bearerFromRequest(request)
    if (!token) return reply.code(401).send({ error: 'Customer session token is missing or invalid.' })
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      const session = await loadSession(client, 'customer_token_hash', token, true)
      if (!session) throw new ApiError(404, 'Customer basket was not found.')
      if (session.status === 'completed') throw new ApiError(409, 'A completed sale cannot be cancelled.')
      if (session.status !== 'cancelled' && session.status !== 'expired') {
        await client.query(
          `UPDATE checkout_sessions SET status = 'cancelled', updated_at = now() WHERE id = $1`,
          [session.id],
        )
        session.status = 'cancelled'
        await appendEvent(client, session, 'customer', null, 'session.cancelled')
      }
      await client.query('COMMIT')
      return reply.send(await sessionResponse(pool, session, false))
    } catch (error) {
      await client.query('ROLLBACK')
      if (error instanceof ApiError) return reply.code(error.statusCode).send({ error: error.message })
      throw error
    } finally {
      client.release()
    }
  })

  app.get('/v1/staff/checkouts', async (request, reply) => {
    const context = await requireStaff(request, reply, ['manager', 'checkout_staff'])
    if (!context) return
    const code = checkoutCodeFromRequest(request)
    if (!code) return reply.code(400).send({ error: 'Checkout code is missing or invalid.' })
    const session = await loadSession(pool, 'checkout_token_hash', code, false, context)
    if (!session) return reply.code(404).send({ error: 'Checkout code is invalid, revised, or belongs to another store.' })
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      const locked = await loadSession(client, 'checkout_token_hash', code, true, context)
      if (!locked) throw new ApiError(404, 'Checkout code is invalid, revised, or belongs to another store.')
      const current = await expireIfNeeded(client, locked)
      await client.query('COMMIT')
      if (current.status === 'expired') return reply.code(410).send({ error: 'Checkout code expired. Ask the customer to generate a new code.' })
      return reply.send(await sessionResponse(pool, current, true))
    } catch (error) {
      await client.query('ROLLBACK')
      if (error instanceof ApiError) return reply.code(error.statusCode).send({ error: error.message })
      throw error
    } finally {
      client.release()
    }
  })

  app.post('/v1/staff/checkouts/revalidate', async (request, reply) => {
    const context = await requireStaff(request, reply, ['manager', 'checkout_staff'])
    if (!context) return
    const code = checkoutCodeFromRequest(request)
    if (!code) return reply.code(400).send({ error: 'Checkout code is missing or invalid.' })
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      let session = await loadSession(client, 'checkout_token_hash', code, true, context)
      if (!session) throw new ApiError(404, 'Checkout code is invalid, revised, or belongs to another store.')
      session = await expireIfNeeded(client, session)
      ensureNotExpired(session)
      if (session.status === 'completed') {
        await client.query('COMMIT')
        return reply.send(await sessionResponse(pool, session, true))
      }
      if (session.status === 'cancelled') throw new ApiError(409, 'Customer cancelled this checkout.')
      const result = await revalidate(client, session, context.actorId)
      await client.query('COMMIT')
      return reply.send({ ...await sessionResponse(pool, session, true), changed: result.changed, message: result.reason })
    } catch (error) {
      await client.query('ROLLBACK')
      if (error instanceof ApiError) return reply.code(error.statusCode).send({ error: error.message })
      throw error
    } finally {
      client.release()
    }
  })

  app.put('/v1/staff/checkouts/items', async (request, reply) => {
    const context = await requireStaff(request, reply, ['manager', 'checkout_staff'])
    if (!context) return
    const code = checkoutCodeFromRequest(request)
    const parsed = staffCorrectionSchema.safeParse(request.body)
    if (!code) return reply.code(400).send({ error: 'Checkout code is missing or invalid.' })
    if (!parsed.success) return reply.code(400).send({ error: 'Staff basket correction is invalid.' })
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      let session = await loadSession(client, 'checkout_token_hash', code, true, context)
      if (!session) throw new ApiError(404, 'Checkout code is invalid, revised, or belongs to another store.')
      session = await expireIfNeeded(client, session)
      ensureNotExpired(session)
      if (session.status === 'completed' || session.status === 'cancelled') throw new ApiError(409, 'This checkout can no longer be edited.')
      if (session.revision !== parsed.data.revision) throw new ApiError(409, 'Basket revision changed. Retrieve the latest basket before correcting it.')
      if (!parsed.data.items.length) throw new ApiError(400, 'A checkout must contain at least one item.')
      const corrected = await replaceItems(client, session, parsed.data.items, {
        allowReduction: false,
        missingUnavailable: false,
      })
      await rotateRevision(client, session, 'approval_required', null)
      await appendEvent(client, session, 'staff', context.actorId, 'basket.corrected', { changes: corrected.changes })
      await client.query('COMMIT')
      return reply.send({
        ...await sessionResponse(pool, session, true),
        message: 'The corrected basket requires customer approval before payment confirmation.',
      })
    } catch (error) {
      await client.query('ROLLBACK')
      if (error instanceof ApiError) return reply.code(error.statusCode).send({ error: error.message })
      throw error
    } finally {
      client.release()
    }
  })

  app.post('/v1/staff/checkouts/complete', async (request, reply) => {
    const context = await requireStaff(request, reply, ['manager', 'checkout_staff'])
    if (!context) return
    const code = checkoutCodeFromRequest(request)
    const body = z.object({
      revision: z.number().int().positive(),
      paymentConfirmedAtExistingTill: z.literal(true),
    }).safeParse(request.body)
    if (!code) return reply.code(400).send({ error: 'Checkout code is missing or invalid.' })
    if (!body.success) return reply.code(400).send({ error: 'Explicit confirmation of existing-till payment is required.' })
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      let session = await loadSession(client, 'checkout_token_hash', code, true, context)
      if (!session) throw new ApiError(404, 'Checkout code is invalid, revised, or belongs to another store.')
      session = await expireIfNeeded(client, session)
      ensureNotExpired(session)
      if (session.status === 'completed') {
        const receipt = await readSale(client, session.id)
        await client.query('COMMIT')
        return reply.send({ completed: true, replayed: true, receipt })
      }
      if (session.status === 'cancelled') throw new ApiError(409, 'Customer cancelled this checkout.')
      if (session.status === 'approval_required') {
        throw new ApiError(409, 'Customer approval for the current basket revision is required before completion.')
      }
      if (session.revision !== body.data.revision) throw new ApiError(409, 'Basket revision changed. Retrieve and review the latest basket.')
      const current = await revalidate(client, session, context.actorId)
      if (current.changed) {
        await client.query('COMMIT')
        return reply.code(409).send({
          error: current.reason,
          revisedBasket: await sessionResponse(pool, session, true),
        })
      }
      const items = await readItems(client, session)
      if (!items.length || items.some((item) => Number(item.quantity) <= 0 || item.availabilityStatus !== 'available')) {
        throw new ApiError(409, 'Remove unavailable products and obtain customer approval before completing this sale.')
      }

      const saleResult = await client.query(
        `INSERT INTO sales
           (business_id, store_id, checkout_session_id, staff_clerk_user_id,
            payment_method, currency, subtotal, tax_amount, total)
         VALUES ($1, $2, $3, $4, 'existing_till_manual_confirmation', $5, $6, $7, $8)
         RETURNING id`,
        [
          session.business_id, session.store_id, session.id, context.actorId,
          session.currency, session.subtotal, session.tax_amount, session.total,
        ],
      )
      const saleId = String(saleResult.rows[0].id)
      for (const item of items) {
        const stock = await client.query(
          `UPDATE location_stock
              SET quantity = quantity - $4, updated_at = now()
            WHERE business_id = $1 AND store_id = $2 AND product_id = $3
              AND quantity >= $4
            RETURNING quantity`,
          [session.business_id, session.store_id, item.productId, item.quantity],
        )
        if (!stock.rowCount) throw new ApiError(409, `${item.name} is no longer available in the requested quantity.`)
        await client.query(
          `INSERT INTO sale_items
             (business_id, store_id, sale_id, product_id, product_name, sku,
              quantity, unit_price, discount_percent, line_total)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [
            session.business_id, session.store_id, saleId, item.productId,
            item.name, item.sku, item.quantity, item.unitPrice,
            item.discountPercent, item.lineTotal,
          ],
        )
        await client.query(
          `INSERT INTO stock_movements
             (business_id, store_id, product_id, movement_type, quantity_delta,
              actor_clerk_user_id, reason)
             VALUES ($1, $2, $3, 'sale', -($4::integer), $5, $6)`,
          [session.business_id, session.store_id, item.productId, item.quantity, context.actorId, `Sale ${saleId}`],
        )
      }
      await client.query(
        `UPDATE checkout_sessions SET status = 'completed', updated_at = now() WHERE id = $1`,
        [session.id],
      )
      session.status = 'completed'
      await client.query(
        `INSERT INTO audit_events
           (business_id, store_id, actor_clerk_user_id, action, entity_type, entity_id, details)
         VALUES ($1, $2, $3, 'sale.completed', 'sale', $4, $5)`,
        [
          session.business_id, session.store_id, context.actorId, saleId,
          JSON.stringify({ checkoutSessionId: session.id, total: session.total, paymentMethod: 'existing_till_manual_confirmation' }),
        ],
      )
      await appendEvent(client, session, 'staff', context.actorId, 'sale.completed', { saleId })
      const receipt = await readSale(client, session.id)
      await client.query('COMMIT')
      return reply.code(201).send({ completed: true, replayed: false, receipt })
    } catch (error) {
      await client.query('ROLLBACK')
      if (error instanceof ApiError) return reply.code(error.statusCode).send({ error: error.message })
      throw error
    } finally {
      client.release()
    }
  })
}
