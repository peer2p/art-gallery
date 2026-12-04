import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

function loadRootEnvFile(): void {
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '../../.env'),
  ];
  for (const file of candidates) {
    if (fs.existsSync(file)) {
      process.loadEnvFile(file);
      break;
    }
  }
}

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default('0.0.0.0'),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PUBLIC_URL: z.string().url().default('http://localhost:3000'),
  DATABASE_URL: z
    .string()
    .min(1)
    .default('postgres://artgallery:artgallery@localhost:5432/artgallery'),
  ADMIN_EMAIL: z.string().email().default('admin@example.com'),
  ADMIN_PASSWORD: z.string().default(''),
  SESSION_SECRET: z.string().min(16).default('dev-session-secret-change-me'),
  CMS_API_KEY: z.string().optional(),
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  STORAGE_LOCAL_DIR: z.string().default('./data/uploads'),
  MAX_UPLOAD_SIZE_MB: z.coerce.number().int().positive().max(2048).default(200),
  // Startup bootstrap behavior (set to "false" to disable automatic migrations or starter demo data)
  AUTO_MIGRATE: z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? true : v !== 'false' && v !== '0')),
  SEED_INITIAL_DATA: z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? true : v !== 'false' && v !== '0')),
  // Optional SMTP defaults (overridable in Backoffice instance_settings)
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).optional(),
  SMTP_SECURE: z
    .string()
    .optional()
    .transform((v) => v === 'true' || v === '1'),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().optional(),
  // Optional OAuth / OIDC defaults (overridable in Backoffice instance_settings)
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  OIDC_ISSUER: z.string().optional(),
  OIDC_CLIENT_ID: z.string().optional(),
  OIDC_CLIENT_SECRET: z.string().optional(),
  OIDC_DISPLAY_NAME: z.string().optional(),
}).superRefine((data, ctx) => {
  if (data.NODE_ENV === 'production' && data.ADMIN_PASSWORD.length > 0 && data.ADMIN_PASSWORD.length < 8) {
    ctx.addIssue({
      code: z.ZodIssueCode.too_small,
      minimum: 8,
      type: 'string',
      inclusive: true,
      path: ['ADMIN_PASSWORD'],
      message: 'ADMIN_PASSWORD must be at least 8 characters in production when set',
    });
  }
});

export type AppConfig = z.infer<typeof envSchema>;

export function loadConfig(env?: NodeJS.ProcessEnv): AppConfig {
  if (!env) {
    loadRootEnvFile();
  }
  return envSchema.parse(env ?? process.env);
}
