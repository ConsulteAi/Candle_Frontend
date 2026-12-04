'use client';

import { clearSessionCookiesAction } from '@/actions/auth.actions';
import { isAuthRoute, isPublicRoute } from '@/lib/auth/routes';
import { useAuthStore } from '@/store/authStore';

let sessionResetPromise: Promise<void> | null = null;

function normalizePathname(pathname?: string): string {
  if (!pathname || !pathname.startsWith('/')) {
    return '/';
  }

  return pathname;
}

export type LoginReason = 'sessao-expirada';

export function buildLoginRedirectPath(pathname?: string, reason?: LoginReason): string {
  const normalizedPathname = normalizePathname(pathname);
  const params = new URLSearchParams();

  if (!isAuthRoute(normalizedPathname) && !isPublicRoute(normalizedPathname)) {
    params.set('redirect', normalizedPathname);
  }
  if (reason) {
    params.set('motivo', reason);
  }

  const query = params.toString();
  return query ? `/login?${query}` : '/login';
}

// Clears local auth state (cookies + Zustand) WITHOUT revoking the backend session.
// Revoking is reserved for explicit user-initiated logout (useAuth.logout).
export async function clearClientSession(): Promise<void> {
  if (sessionResetPromise) {
    return sessionResetPromise;
  }

  sessionResetPromise = (async () => {
    try {
      await clearSessionCookiesAction();
    } catch {
      // ignore
    } finally {
      useAuthStore.getState().logout();
    }
  })().finally(() => {
    sessionResetPromise = null;
  });

  return sessionResetPromise;
}
