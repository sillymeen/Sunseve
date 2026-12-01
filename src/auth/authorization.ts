import { ForbiddenError, UnauthorizedError } from '../domain/errors.js';
import type { AuthenticatedUser } from '../domain/types.js';

export function requireUser(user: AuthenticatedUser | undefined): AuthenticatedUser {
  if (!user) throw new UnauthorizedError();
  return user;
}

export function requireOwner(ownerId: string, user: AuthenticatedUser | undefined): void {
  if (!user) throw new UnauthorizedError();
  if (ownerId !== user.id) throw new ForbiddenError();
}
