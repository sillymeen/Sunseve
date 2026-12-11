/**
 * Create or promote the first admin, then email an invite link.
 *
 * Usage:
 *   npm run admin:create -- user@example.com
 *   npx tsx scripts/create-admin.ts user@example.com
 *
 * Requires DATABASE_URL (and SMTP_* for a real email; without SMTP the
 * invite link is logged to the console by the dev mailer fallback).
 */
import { sendInviteEmail } from '../src/auth/mailer.js';
import { issueToken, normalizeEmail, isValidEmail } from '../src/auth/tokens.js';
import { config } from '../src/config.js';
import { closePool } from '../src/db/pool.js';
import { createUser, findUserByEmail, setUserAdmin } from '../src/repositories/users.js';

async function main(): Promise<void> {
  const emailArg = process.argv[2];
  if (!emailArg) {
    console.error('usage: npm run admin:create -- user@example.com');
    process.exit(1);
  }
  const email = normalizeEmail(emailArg);
  if (!isValidEmail(email)) {
    console.error(`invalid email: ${emailArg}`);
    process.exit(1);
  }

  const existing = await findUserByEmail(email);
  if (existing?.retiredAt) {
    console.error(`user ${email} is retired; refusing to promote`);
    process.exit(1);
  }
  const user = existing ?? await createUser(email);
  await setUserAdmin(user.id, true);

  const raw = await issueToken(user.id, 'invite', 7 * 24 * 60);
  const url = `${config.APP_BASE_URL}/auth/verify?token=${encodeURIComponent(raw)}`;
  await sendInviteEmail({ to: email, url, purpose: 'invite' });
  console.log(`admin ensured for ${email}; invite link sent (see mail / server log in dev)`);
}

main()
  .then(async () => { await closePool(); })
  .catch(async (error) => {
    console.error(error);
    await closePool().catch(() => undefined);
    process.exit(1);
  });
