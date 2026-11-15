import { verifyToken } from '@clerk/backend'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { config } from './config.js'
import { pool } from './database.js'

export type StaffRole = 'manager' | 'checkout_staff'
export type StaffContext = {
  actorId: string
  businessId: string
  storeId: string
  membershipId: string
  role: StaffRole
}

export class ApiError extends Error {
  constructor(readonly statusCode: number, message: string) {
    super(message)
    this.name = 'ApiError'
  }
}

export async function requireIdentity(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<string | null> {
  const authorization = request.headers.authorization
  const token = authorization?.startsWith('Bearer ') ? authorization.slice(7) : ''
  if (!token) {
    await reply.code(401).send({ error: 'Staff sign-in is required.' })
    return null
  }

  try {
    const claims = await verifyToken(token, {
      secretKey: config.CLERK_SECRET_KEY,
      ...(config.CLERK_JWT_KEY ? { jwtKey: config.CLERK_JWT_KEY } : {}),
    })
    if (typeof claims.sub !== 'string' || !claims.sub) throw new Error('Token has no subject.')
    return claims.sub
  } catch {
    await reply.code(401).send({ error: 'Staff session is invalid or expired.' })
    return null
  }
}

export async function requireStaff(
  request: FastifyRequest,
  reply: FastifyReply,
  allowedRoles: StaffRole[],
): Promise<StaffContext | null> {
  const actorId = await requireIdentity(request, reply)
  if (!actorId) return null

  const businessId = request.headers['x-business-id']
  const storeId = request.headers['x-store-id']
  if (typeof businessId !== 'string' || typeof storeId !== 'string') {
    await reply.code(400).send({ error: 'Select a business and store.' })
    return null
  }
  const selection = z.object({ businessId: z.string().uuid(), storeId: z.string().uuid() })
    .safeParse({ businessId, storeId })
  if (!selection.success) {
    await reply.code(400).send({ error: 'Business and store identifiers must be valid.' })
    return null
  }

  const result = await pool.query<{
    membership_id: string
    role: StaffRole
  }>(
    `SELECT m.id AS membership_id, m.role
       FROM staff_memberships m
       JOIN stores s ON s.business_id = m.business_id AND s.id = $3
       LEFT JOIN staff_store_assignments a
         ON a.business_id = m.business_id AND a.membership_id = m.id AND a.store_id = s.id
      WHERE m.business_id = $1 AND m.clerk_user_id = $2
         AND a.store_id IS NOT NULL
      LIMIT 1`,
    [selection.data.businessId, actorId, selection.data.storeId],
  )
  const membership = result.rows[0]
  if (!membership) {
    await reply.code(403).send({ error: 'You do not have access to this business and store.' })
    return null
  }
  if (!allowedRoles.includes(membership.role)) {
    await reply.code(403).send({ error: 'Your staff role cannot perform this action.' })
    return null
  }

  return {
    actorId,
    businessId: selection.data.businessId,
    storeId: selection.data.storeId,
    membershipId: membership.membership_id,
    role: membership.role,
  }
}
