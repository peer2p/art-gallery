import { eq } from 'drizzle-orm';
import type { AppConfig } from '../config.js';
import type { Database } from '../db/index.js';
import { authTokens, users } from '../db/schema.js';
import { generateOpaqueToken, hashPassword, verifyPassword } from './password.js';

export interface BootstrapResult {
  status: 'existing_users' | 'seeded_owner' | 'setup_required';
  ownerEmail?: string;
  setupUrl?: string;
}

/**
 * Ensures smooth on-premise onboarding for the primary ADMIN_EMAIL owner account:
 * - If users already exist, does nothing.
 * - If ADMIN_EMAIL + ADMIN_PASSWORD are configured, creates an active owner user immediately.
 * - If ADMIN_EMAIL is set without ADMIN_PASSWORD, creates an invited owner user and generates
 *   a one-time setup token (owner can activate via Google OAuth or the First-Run Setup Wizard).
 */
export async function bootstrapInitialOwner(db: Database, config: AppConfig): Promise<BootstrapResult> {
  const adminEmail = config.ADMIN_EMAIL.trim().toLowerCase();
  const hasPassword = config.ADMIN_PASSWORD.trim().length > 0;

  const existingUsers = await db.select({ id: users.id }).from(users).limit(1);
  if (existingUsers.length > 0) {
    if (hasPassword) {
      const [existingOwner] = await db
        .select()
        .from(users)
        .where(eq(users.email, adminEmail))
        .limit(1);
      if (existingOwner && existingOwner.role === 'owner') {
        const matches = await verifyPassword(config.ADMIN_PASSWORD, existingOwner.passwordHash);
        if (!matches || existingOwner.status !== 'active') {
          const passwordHash = await hashPassword(config.ADMIN_PASSWORD);
          await db
            .update(users)
            .set({ passwordHash, status: 'active' })
            .where(eq(users.id, existingOwner.id));
        }
      }
    }
    return { status: 'existing_users' };
  }

  if (hasPassword) {
    const passwordHash = await hashPassword(config.ADMIN_PASSWORD);
    await db
      .insert(users)
      .values({
        email: adminEmail,
        name: 'Gallery Owner',
        role: 'owner',
        status: 'active',
        passwordHash,
        locale: 'en',
      })
      .onConflictDoNothing();
    return { status: 'seeded_owner', ownerEmail: adminEmail };
  }

  // No password configured: create an invited owner record + one-time setup token
  const [owner] = await db
    .insert(users)
    .values({
      email: adminEmail,
      name: 'Gallery Owner',
      role: 'owner',
      status: 'invited',
      passwordHash: null,
      locale: 'en',
    })
    .onConflictDoNothing()
    .returning();

  const ownerRow =
    owner ?? (await db.select().from(users).where(eq(users.email, adminEmail)).limit(1))[0];

  const { rawToken, tokenHash } = generateOpaqueToken(32);
  const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 7); // 7 days
  await db.insert(authTokens).values({
    kind: 'setup',
    tokenHash,
    email: adminEmail,
    userId: ownerRow?.id ?? null,
    role: 'owner',
    expiresAt,
  });

  const baseUrl = config.PUBLIC_URL.replace(/\/+$/, '');
  const setupUrl = `${baseUrl}/backoffice/setup?token=${encodeURIComponent(rawToken)}`;
  return { status: 'setup_required', ownerEmail: adminEmail, setupUrl };
}
