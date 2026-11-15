import Fastify from 'fastify'
import cors from '@fastify/cors'
import { z } from 'zod'
import { ApiError, requireIdentity, requireStaff } from './authorization.js'
import { config } from './config.js'
import { pool } from './database.js'
import { registerCheckoutRoutes } from './checkout.js'
import { inspectImport, type ImportProduct } from './inventory.js'

const app = Fastify({
  logger: {
    redact: ['req.headers.authorization', 'req.headers.x-checkout-token'],
  },
})
export { app }
await app.register(cors, {
  origin: config.FRONTEND_ORIGIN,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Business-Id', 'X-Store-Id', 'X-Checkout-Token'],
})
await registerCheckoutRoutes(app, pool)

const priceSchema = z.number().finite().min(0).max(999999999999)
  .refine((price) => Number(price.toFixed(4)) === price, 'Price supports up to four decimal places.')
const productSchema = z.object({
  name: z.string().trim().min(1).max(200),
  sku: z.string().trim().min(1).max(100),
  category: z.string().trim().max(100).default('Uncategorized'),
  price: priceSchema,
  quantity: z.number().int().nonnegative(),
  reorderAt: z.number().int().nonnegative(),
  barcode: z.string().trim().min(1).max(100).optional(),
  discountPercent: z.number().finite().min(0).max(100).default(0),
})
const updateProductSchema = productSchema.extend({
  expectedQuantity: z.number().int().nonnegative(),
})
const importSchema = z.object({
  products: z.array(productSchema.omit({ discountPercent: true })).min(1).max(5000),
})
const stockSchema = z.object({
  change: z.number().int().refine((value) => value !== 0),
  reason: z.string().trim().min(1).max(500),
})
const businessSettingsSchema = z.object({
  currency: z.string().regex(/^[A-Z]{3}$/)
    .refine((currency) => Intl.supportedValuesOf('currency').includes(currency), 'Currency must be a supported ISO 4217 code.'),
  taxRate: z.number().finite().min(0).max(100),
  taxMode: z.enum(['inclusive', 'exclusive']),
})

app.get('/health', async () => {
  await pool.query('SELECT 1')
  return { status: 'ok' }
})

app.get('/v1/workspaces', async (request, reply) => {
  const actorId = await requireIdentity(request, reply)
  if (!actorId) return

  const result = await pool.query(
    `SELECT b.id AS business_id, b.name AS business_name, m.role,
            s.id AS store_id, s.name AS store_name,
            b.currency, b.tax_rate, b.tax_mode, b.live_sales_confirmed_at
       FROM staff_memberships m
       JOIN businesses b ON b.id = m.business_id
       LEFT JOIN stores s ON s.business_id = b.id
       LEFT JOIN staff_store_assignments a
         ON a.business_id = m.business_id AND a.membership_id = m.id AND a.store_id = s.id
      WHERE m.clerk_user_id = $1 AND a.store_id IS NOT NULL
      ORDER BY b.name, s.name`,
    [actorId],
  )
  return reply.send(result.rows)
})

app.get('/v1/products', async (request, reply) => {
  const context = await requireStaff(request, reply, ['manager', 'checkout_staff'])
  if (!context) return
  const result = await pool.query(
    `SELECT p.id, p.name, p.sku, p.category, p.price,
            p.discount_percent, p.reorder_at, p.updated_at,
            COALESCE(ls.quantity, 0) AS quantity,
            b.barcode
       FROM products p
       LEFT JOIN location_stock ls
         ON ls.business_id = p.business_id AND ls.product_id = p.id AND ls.store_id = $2
       LEFT JOIN product_barcodes b
         ON b.business_id = p.business_id AND b.product_id = p.id
      WHERE p.business_id = $1 AND p.active = true
      ORDER BY p.name`,
    [context.businessId, context.storeId],
  )
  return reply.send(result.rows)
})

app.post('/v1/products', async (request, reply) => {
  const context = await requireStaff(request, reply, ['manager'])
  if (!context) return
  const parsed = productSchema.safeParse(request.body)
  if (!parsed.success) return reply.code(400).send({ error: 'Product data is invalid.', details: parsed.error.issues })
  const product = parsed.data
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const business = await client.query('SELECT currency FROM businesses WHERE id = $1', [context.businessId])
    const currencyIssue = currencyPriceIssue(product.price, business.rows[0]?.currency ?? null)
    if (currencyIssue) {
      await client.query('ROLLBACK')
      return reply.code(400).send({ error: currencyIssue })
    }
    const result = await client.query(
      `INSERT INTO products (business_id, name, sku, category, price, discount_percent, reorder_at)
       VALUES ($1, $2, upper(trim($3)), COALESCE(NULLIF(trim($4), ''), 'Uncategorized'), $5, $6, $7)
       RETURNING id, name, sku, category, price, discount_percent, reorder_at, updated_at`,
      [context.businessId, product.name, product.sku, product.category, product.price, product.discountPercent, product.reorderAt],
    )
    const created = result.rows[0] as { id: string; sku: string }
    await client.query(
      `INSERT INTO location_stock (business_id, store_id, product_id, quantity)
       VALUES ($1, $2, $3, $4)`,
      [context.businessId, context.storeId, created.id, product.quantity],
    )
    if (product.barcode) {
      await client.query(
        `INSERT INTO product_barcodes (business_id, product_id, barcode) VALUES ($1, $2, $3)`,
        [context.businessId, created.id, product.barcode],
      )
    }
    await client.query(
      `INSERT INTO audit_events (business_id, store_id, actor_clerk_user_id, action, entity_type, entity_id, details)
       VALUES ($1, $2, $3, 'product.created', 'product', $4, $5)`,
      [context.businessId, context.storeId, context.actorId, created.id, JSON.stringify({
        name: product.name,
        sku: created.sku,
        category: product.category,
        price: product.price,
        discountPercent: product.discountPercent,
        reorderAt: product.reorderAt,
        barcode: product.barcode ?? null,
        initialQuantity: product.quantity,
      })],
    )
    if (product.quantity > 0) {
      await client.query(
        `INSERT INTO stock_movements (business_id, store_id, product_id, movement_type, quantity_delta, actor_clerk_user_id, reason)
         VALUES ($1, $2, $3, 'import', $4, $5, 'Initial product stock')`,
        [context.businessId, context.storeId, created.id, product.quantity, context.actorId],
      )
    }
    await client.query('COMMIT')
    return reply.code(201).send({ ...created, quantity: product.quantity })
  } catch (error) {
    await client.query('ROLLBACK')
    if (isUniqueViolation(error)) return reply.code(409).send({ error: 'SKU or barcode is already in use.' })
    throw error
  } finally {
    client.release()
  }
})

app.put('/v1/products/:productId', async (request, reply) => {
  const context = await requireStaff(request, reply, ['manager'])
  if (!context) return
  const params = z.object({ productId: z.string().uuid() }).safeParse(request.params)
  const parsed = updateProductSchema.safeParse(request.body)
  if (!params.success || !parsed.success) return reply.code(400).send({ error: 'Product data is invalid.' })
  const { expectedQuantity, ...product } = parsed.data
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const business = await client.query('SELECT currency FROM businesses WHERE id = $1', [context.businessId])
    const currencyIssue = currencyPriceIssue(product.price, business.rows[0]?.currency ?? null)
    if (currencyIssue) {
      await client.query('ROLLBACK')
      return reply.code(400).send({ error: currencyIssue })
    }
    const stock = await client.query(
      `SELECT quantity FROM location_stock
        WHERE business_id = $1 AND store_id = $2 AND product_id = $3
        FOR UPDATE`,
      [context.businessId, context.storeId, params.data.productId],
    )
    const previousQuantity = Number(stock.rows[0]?.quantity ?? 0)
    if (previousQuantity !== expectedQuantity) {
      await client.query('ROLLBACK')
      return reply.code(409).send({ error: 'Stock changed while this product was being edited. Refresh and review the latest quantity.' })
    }
    const updated = await client.query(
      `UPDATE products SET name = $3, sku = upper(trim($4)),
              category = COALESCE(NULLIF(trim($5), ''), 'Uncategorized'),
              price = $6, discount_percent = $7, reorder_at = $8, updated_at = now()
        WHERE business_id = $1 AND id = $2
        RETURNING id`,
      [context.businessId, params.data.productId, product.name, product.sku, product.category, product.price, product.discountPercent, product.reorderAt],
    )
    if (updated.rowCount !== 1) {
      await client.query('ROLLBACK')
      return reply.code(404).send({ error: 'Product not found.' })
    }
    if (product.barcode) {
      await client.query('DELETE FROM product_barcodes WHERE business_id = $1 AND product_id = $2', [context.businessId, params.data.productId])
      await client.query(
        `INSERT INTO product_barcodes (business_id, product_id, barcode) VALUES ($1, $2, $3)`,
        [context.businessId, params.data.productId, product.barcode],
      )
    } else {
      await client.query('DELETE FROM product_barcodes WHERE business_id = $1 AND product_id = $2', [context.businessId, params.data.productId])
    }
    if (stock.rowCount) {
      await client.query(
        `UPDATE location_stock SET quantity = $4, updated_at = now()
          WHERE business_id = $1 AND store_id = $2 AND product_id = $3`,
        [context.businessId, context.storeId, params.data.productId, product.quantity],
      )
    } else {
      await client.query(
        `INSERT INTO location_stock (business_id, store_id, product_id, quantity) VALUES ($1, $2, $3, $4)`,
        [context.businessId, context.storeId, params.data.productId, product.quantity],
      )
    }
    const stockChange = product.quantity - previousQuantity
    if (stockChange !== 0) {
      await client.query(
        `INSERT INTO stock_movements (business_id, store_id, product_id, movement_type, quantity_delta, actor_clerk_user_id, reason)
         VALUES ($1, $2, $3, 'adjustment', $4, $5, 'Product edit stock correction')`,
        [context.businessId, context.storeId, params.data.productId, stockChange, context.actorId],
      )
    }
    await client.query(
      `INSERT INTO audit_events (business_id, store_id, actor_clerk_user_id, action, entity_type, entity_id, details)
       VALUES ($1, $2, $3, 'product.updated', 'product', $4, $5)`,
      [context.businessId, context.storeId, context.actorId, params.data.productId, JSON.stringify({
        name: product.name,
        sku: product.sku,
        category: product.category,
        price: product.price,
        discountPercent: product.discountPercent,
        reorderAt: product.reorderAt,
        barcode: product.barcode ?? null,
        quantity: product.quantity,
      })],
    )
    await client.query('COMMIT')
    return reply.send({ updated: true })
  } catch (error) {
    await client.query('ROLLBACK')
    if (isUniqueViolation(error)) return reply.code(409).send({ error: 'SKU or barcode is already in use.' })
    throw error
  } finally {
    client.release()
  }
})

app.put('/v1/business-settings', async (request, reply) => {
  const context = await requireStaff(request, reply, ['manager'])
  if (!context) return
  const parsed = businessSettingsSchema.safeParse(request.body)
  if (!parsed.success) return reply.code(400).send({ error: 'Business settings are invalid.' })
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const prices = await client.query('SELECT price FROM products WHERE business_id = $1', [context.businessId])
    const incompatiblePrice = prices.rows.find((row: { price: string }) => currencyPriceIssue(Number(row.price), parsed.data.currency))
    if (incompatiblePrice) {
      await client.query('ROLLBACK')
      return reply.code(409).send({ error: `Existing product prices must be updated to match ${parsed.data.currency} precision before changing the business currency.` })
    }
    await client.query(
      `UPDATE businesses SET currency = $2, tax_rate = $3, tax_mode = $4,
              live_sales_confirmed_at = NULL
        WHERE id = $1`,
      [context.businessId, parsed.data.currency, parsed.data.taxRate, parsed.data.taxMode],
    )
    await client.query(
      `INSERT INTO audit_events (business_id, store_id, actor_clerk_user_id, action, entity_type, entity_id, details)
       VALUES ($1, $2, $3, 'business.settings_updated', 'business', $1, $4)`,
      [context.businessId, context.storeId, context.actorId, JSON.stringify(parsed.data)],
    )
    await client.query('COMMIT')
    return reply.send({ saved: true, liveSalesConfirmed: false })
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
})

app.post('/v1/business-settings/confirm-live-sales', async (request, reply) => {
  const context = await requireStaff(request, reply, ['manager'])
  if (!context) return
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await client.query(
      `UPDATE businesses SET live_sales_confirmed_at = now()
        WHERE id = $1 AND currency IS NOT NULL AND tax_rate IS NOT NULL AND tax_mode IS NOT NULL
        RETURNING live_sales_confirmed_at`,
      [context.businessId],
    )
    if (!result.rowCount) {
      await client.query('ROLLBACK')
      return reply.code(409).send({ error: 'Set currency and tax settings before confirming live sales.' })
    }
    await client.query(
      `INSERT INTO audit_events (business_id, store_id, actor_clerk_user_id, action, entity_type, entity_id)
       VALUES ($1, $2, $3, 'business.live_sales_confirmed', 'business', $1)`,
      [context.businessId, context.storeId, context.actorId],
    )
    await client.query('COMMIT')
    return reply.send({ confirmedAt: result.rows[0].live_sales_confirmed_at })
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
})

app.post('/v1/staff-memberships', async (request, reply) => {
  const context = await requireStaff(request, reply, ['manager'])
  if (!context) return
  const parsed = z.object({
    clerkUserId: z.string().trim().min(1).max(255),
    role: z.enum(['manager', 'checkout_staff']),
    storeIds: z.array(z.string().uuid()).min(1),
  }).safeParse(request.body)
  if (!parsed.success) return reply.code(400).send({ error: 'Staff membership is invalid.' })
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const stores = await client.query(
      'SELECT id FROM stores WHERE business_id = $1 AND id = ANY($2::uuid[])',
      [context.businessId, parsed.data.storeIds],
    )
    if (stores.rowCount !== new Set(parsed.data.storeIds).size) {
      await client.query('ROLLBACK')
      return reply.code(400).send({ error: 'Every assigned store must belong to this business.' })
    }
    const member = await client.query(
      `INSERT INTO staff_memberships (business_id, clerk_user_id, role)
       VALUES ($1, $2, $3)
       ON CONFLICT (business_id, clerk_user_id) DO UPDATE SET role = EXCLUDED.role
       RETURNING id`,
      [context.businessId, parsed.data.clerkUserId, parsed.data.role],
    )
    const membershipId = (member.rows[0] as { id: string }).id
    await client.query(
      'DELETE FROM staff_store_assignments WHERE business_id = $1 AND membership_id = $2',
      [context.businessId, membershipId],
    )
    for (const storeId of new Set(parsed.data.storeIds)) {
      await client.query(
        `INSERT INTO staff_store_assignments (business_id, membership_id, store_id)
         VALUES ($1, $2, $3)`,
        [context.businessId, membershipId, storeId],
      )
    }
    await client.query(
      `INSERT INTO audit_events (business_id, store_id, actor_clerk_user_id, action, entity_type, entity_id, details)
       VALUES ($1, $2, $3, 'staff.permissions_updated', 'staff_membership', $4, $5)`,
      [context.businessId, context.storeId, context.actorId, membershipId, JSON.stringify({ clerkUserId: parsed.data.clerkUserId, role: parsed.data.role, storeIds: parsed.data.storeIds })],
    )
    await client.query('COMMIT')
    return reply.send({ membershipId })
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
})

app.delete('/v1/staff-memberships/:clerkUserId', async (request, reply) => {
  const context = await requireStaff(request, reply, ['manager'])
  if (!context) return
  const params = z.object({ clerkUserId: z.string().min(1).max(255) }).safeParse(request.params)
  if (!params.success) return reply.code(400).send({ error: 'Clerk user ID is invalid.' })
  if (params.data.clerkUserId === context.actorId) {
    return reply.code(409).send({ error: 'Managers cannot revoke their own business access.' })
  }
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const membership = await client.query(
      `SELECT id FROM staff_memberships WHERE business_id = $1 AND clerk_user_id = $2 FOR UPDATE`,
      [context.businessId, params.data.clerkUserId],
    )
    if (!membership.rowCount) {
      await client.query('ROLLBACK')
      return reply.code(404).send({ error: 'Staff membership not found.' })
    }
    const membershipId = (membership.rows[0] as { id: string }).id
    await client.query(
      `INSERT INTO audit_events (business_id, store_id, actor_clerk_user_id, action, entity_type, entity_id, details)
       VALUES ($1, $2, $3, 'staff.permissions_revoked', 'staff_membership', $4, $5)`,
      [context.businessId, context.storeId, context.actorId, membershipId, JSON.stringify({ clerkUserId: params.data.clerkUserId })],
    )
    await client.query('DELETE FROM staff_memberships WHERE business_id = $1 AND id = $2', [context.businessId, membershipId])
    await client.query('COMMIT')
    return reply.code(204).send()
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
})

app.post('/v1/products/:productId/stock-adjustments', async (request, reply) => {
  const context = await requireStaff(request, reply, ['manager'])
  if (!context) return
  const params = z.object({ productId: z.string().uuid() }).safeParse(request.params)
  const body = stockSchema.safeParse(request.body)
  if (!params.success || !body.success) return reply.code(400).send({ error: 'Stock adjustment is invalid.' })

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const product = await client.query(
      'SELECT id FROM products WHERE business_id = $1 AND id = $2 AND active = true',
      [context.businessId, params.data.productId],
    )
    if (!product.rowCount) {
      await client.query('ROLLBACK')
      return reply.code(404).send({ error: 'Product not found.' })
    }
    const update = body.data.change > 0
      ? await client.query(
        `INSERT INTO location_stock (business_id, store_id, product_id, quantity)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (business_id, store_id, product_id)
         DO UPDATE SET quantity = location_stock.quantity + EXCLUDED.quantity, updated_at = now()
         RETURNING quantity`,
        [context.businessId, context.storeId, params.data.productId, body.data.change],
      )
      : await client.query(
        `UPDATE location_stock
            SET quantity = quantity + $4, updated_at = now()
          WHERE business_id = $1 AND store_id = $2 AND product_id = $3
            AND quantity + $4 >= 0
          RETURNING quantity`,
        [context.businessId, context.storeId, params.data.productId, body.data.change],
      )
    if (update.rowCount !== 1) throw new ApiError(409, 'Stock is unavailable or the adjustment would make it negative.')
    await client.query(
      `INSERT INTO stock_movements (business_id, store_id, product_id, movement_type, quantity_delta, actor_clerk_user_id, reason)
       VALUES ($1, $2, $3, 'adjustment', $4, $5, $6)`,
      [context.businessId, context.storeId, params.data.productId, body.data.change, context.actorId, body.data.reason],
    )
    await client.query(
      `INSERT INTO audit_events (business_id, store_id, actor_clerk_user_id, action, entity_type, entity_id, details)
       VALUES ($1, $2, $3, 'stock.adjusted', 'product', $4, $5)`,
      [context.businessId, context.storeId, context.actorId, params.data.productId, JSON.stringify({ change: body.data.change, reason: body.data.reason })],
    )
    await client.query('COMMIT')
    return reply.send({ quantity: update.rows[0].quantity })
  } catch (error) {
    await client.query('ROLLBACK')
    if (error instanceof ApiError) return reply.code(error.statusCode).send({ error: error.message })
    throw error
  } finally {
    client.release()
  }
})

app.post('/v1/import/preview', async (request, reply) => {
  const context = await requireStaff(request, reply, ['manager'])
  if (!context) return
  const parsed = importSchema.safeParse(request.body)
  if (!parsed.success) return reply.code(400).send({ error: 'Import data is invalid.', details: parsed.error.issues })
  const rows: ImportProduct[] = parsed.data.products
  const existing = await pool.query(
    'SELECT sku FROM products WHERE business_id = $1',
    [context.businessId],
  )
  const existingBarcodes = await pool.query(
    'SELECT barcode FROM product_barcodes WHERE business_id = $1',
    [context.businessId],
  )
  const business = await pool.query('SELECT currency FROM businesses WHERE id = $1', [context.businessId])
  const issues = inspectImport(
    rows,
    existing.rows.map((row: { sku: string }) => row.sku),
    existingBarcodes.rows.map((row: { barcode: string }) => row.barcode),
    business.rows[0]?.currency ?? null,
  )
  return reply.send({
    rowCount: rows.length,
    valid: issues.length === 0,
    issues,
    preview: rows.slice(0, 20),
    remainingPreviewCount: Math.max(0, rows.length - 20),
    backupRequired: true,
  })
})

app.post('/v1/import', async (request, reply) => {
  const context = await requireStaff(request, reply, ['manager'])
  if (!context) return
  const parsed = z.object({
    managerConfirmed: z.literal(true),
    products: importSchema.shape.products,
  }).safeParse(request.body)
  if (!parsed.success) return reply.code(400).send({ error: 'A manager must confirm a valid import.' })

  const rows: ImportProduct[] = parsed.data.products
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`inventory-import:${context.businessId}`])
    const existing = await client.query(
      'SELECT sku FROM products WHERE business_id = $1',
      [context.businessId],
    )
    const existingBarcodes = await client.query(
      'SELECT barcode FROM product_barcodes WHERE business_id = $1',
      [context.businessId],
    )
    const business = await client.query('SELECT currency FROM businesses WHERE id = $1', [context.businessId])
    const issues = inspectImport(
      rows,
      existing.rows.map((row: { sku: string }) => row.sku),
      existingBarcodes.rows.map((row: { barcode: string }) => row.barcode),
      business.rows[0]?.currency ?? null,
    )
    if (issues.length) {
      await client.query('ROLLBACK')
      return reply.code(409).send({ error: 'Import contains invalid or duplicate rows.', issues })
    }
    const batch = await client.query(
      `INSERT INTO import_batches (business_id, store_id, actor_clerk_user_id, item_count)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [context.businessId, context.storeId, context.actorId, rows.length],
    )
    for (const row of rows) {
      const inserted = await client.query(
        `INSERT INTO products (business_id, name, sku, category, price, reorder_at)
         VALUES ($1, $2, upper(trim($3)), COALESCE(NULLIF(trim($4), ''), 'Uncategorized'), $5, $6)
         RETURNING id`,
        [context.businessId, row.name.trim(), row.sku, row.category, row.price, row.reorderAt],
      )
      const productId = (inserted.rows[0] as { id: string }).id
      await client.query(
        `INSERT INTO location_stock (business_id, store_id, product_id, quantity)
         VALUES ($1, $2, $3, $4)`,
        [context.businessId, context.storeId, productId, row.quantity],
      )
      if (row.barcode) {
        await client.query(
          `INSERT INTO product_barcodes (business_id, product_id, barcode) VALUES ($1, $2, $3)`,
          [context.businessId, productId, row.barcode],
        )
      }
      if (row.quantity > 0) {
        await client.query(
          `INSERT INTO stock_movements (business_id, store_id, product_id, movement_type, quantity_delta, actor_clerk_user_id, reason)
           VALUES ($1, $2, $3, 'import', $4, $5, $6)`,
          [context.businessId, context.storeId, productId, row.quantity, context.actorId, `Local inventory import ${batch.rows[0].id}`],
        )
      }
    }
    await client.query(
      `INSERT INTO audit_events (business_id, store_id, actor_clerk_user_id, action, entity_type, entity_id, details)
       VALUES ($1, $2, $3, 'inventory.imported', 'import_batch', $4, $5)`,
      [context.businessId, context.storeId, context.actorId, batch.rows[0].id, JSON.stringify({ itemCount: rows.length })],
    )
    await client.query('COMMIT')
    return reply.code(201).send({ batchId: batch.rows[0].id, imported: rows.length })
  } catch (error) {
    await client.query('ROLLBACK')
    if (isUniqueViolation(error)) return reply.code(409).send({ error: 'Import conflicts with existing inventory. Refresh the preview and resolve duplicates.' })
    throw error
  } finally {
    client.release()
  }
})

app.setErrorHandler((error, _request, reply) => {
  app.log.error(error)
  void reply.code(500).send({ error: 'The request could not be completed.' })
})

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === '23505'
}

function currencyPriceIssue(price: number, currency: string | null): string | null {
  if (!currency) return null
  const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits
  if (digits === undefined) throw new Error(`Unable to determine decimal precision for ${currency}.`)
  return Number(price.toFixed(digits)) === price
    ? null
    : `Price supports up to ${digits} decimal places for ${currency}.`
}

app.addHook('onClose', async () => pool.end())

if (config.NODE_ENV !== 'test') {
  try {
    await app.listen({ port: config.PORT, host: '0.0.0.0' })
  } catch (error) {
    app.log.error(error)
    process.exitCode = 1
  }

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      void app.close().catch((error: unknown) => {
        app.log.error(error)
        process.exitCode = 1
      })
    })
  }
}
