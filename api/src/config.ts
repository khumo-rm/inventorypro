import 'dotenv/config'
import { z } from 'zod'

const configSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z.string().min(1),
  CLERK_SECRET_KEY: z.string().min(1),
  CLERK_JWT_KEY: z.string().optional(),
  FRONTEND_ORIGIN: z.string().url().transform((origin) => new URL(origin).origin),
})

export const config = configSchema.parse(process.env)
