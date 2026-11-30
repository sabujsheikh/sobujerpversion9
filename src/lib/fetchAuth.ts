export const SESSION_TOKEN_STORAGE_KEY = 'mirage_session_token';
export const UNAUTHORIZED_EVENT_NAME = 'mirage:unauthorized';

const INTERCEPTOR_MARKER = Symbol.for('mirage.fetchAuthInstalled');
let activeMemoryToken: string | null = null;

export function setSessionTokenForFetch(token: string | null): void {
  activeMemoryToken = token || null;
}

type FetchTarget = typeof globalThis & {
  [INTERCEPTOR_MARKER]?: boolean;
  location?: { origin?: string };
  localStorage?: Storage;
  dispatchEvent?: (event: Event) => boolean;
};

function resolveRequestUrl(input: RequestInfo | URL, baseOrigin: string): URL | null {
  try {
    const rawUrl =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    return new URL(rawUrl, baseOrigin);
  } catch {
    return null;
  }
}

function mergeRequestHeaders(input: RequestInfo | URL, init?: RequestInit): Headers {
  const headers = new Headers();
  if (typeof Request !== 'undefined' && input instanceof Request) {
    input.headers.forEach((value, key) => {
      headers.set(key, value);
    });
  }
  if (init?.headers) {
    const initHeaders = new Headers(init.headers);
    initHeaders.forEach((value, key) => {
      headers.set(key, value);
    });
  }
  return headers;
}

export function createAuthFetchWrapper(
  baseFetch: typeof fetch,
  target: FetchTarget = (typeof window !== 'undefined' ? window : globalThis) as FetchTarget
): typeof fetch {
  return async function authInterceptedFetch(
    input: RequestInfo | URL,
    init?: RequestInit
  ): Promise<Response> {
    const baseOrigin = target.location?.origin || 'http://localhost';
    const parsed = resolveRequestUrl(input, baseOrigin);
    const isSameOriginApi =
      parsed !== null &&
      parsed.origin === baseOrigin &&
      (parsed.pathname === '/api' || parsed.pathname.startsWith('/api/'));

    if (!isSameOriginApi) {
      return baseFetch(input, init);
    }

    const headers = mergeRequestHeaders(input, init);
    // Never send client-supplied user ID spoofing header
    headers.delete('x-authenticated-user-id');

    const useMemoryFallback = typeof window !== 'undefined' && target === (window as unknown as FetchTarget);
    const isLoginEndpoint = parsed.pathname === '/api/auth/login';
    if (!isLoginEndpoint) {
      let token: string | null = null;
      try {
        token = target.localStorage?.getItem(SESSION_TOKEN_STORAGE_KEY) ?? null;
      } catch {
        token = null;
      }
      if (!token && useMemoryFallback) {
        token = activeMemoryToken;
      }
      if (token && !headers.has('authorization')) {
        headers.set('Authorization', `Bearer ${token}`);
      }
    }

    const response = await baseFetch(input, { ...init, headers });

    if (response.status === 401 && !isLoginEndpoint) {
      if (useMemoryFallback) {
        activeMemoryToken = null;
      }
      try {
        target.localStorage?.removeItem(SESSION_TOKEN_STORAGE_KEY);
      } catch {
        // ignore storage errors
      }
      if (typeof target.dispatchEvent === 'function' && typeof CustomEvent !== 'undefined') {
        target.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT_NAME));
      }
    }

    return response;
  };
}

export function installFetchAuthInterceptor(): void {
  if (typeof window === 'undefined' || typeof window.fetch !== 'function') {
    return;
  }
  const target = window as unknown as FetchTarget;
  if (target[INTERCEPTOR_MARKER]) {
    return;
  }
  const originalFetch = window.fetch.bind(window);
  window.fetch = createAuthFetchWrapper(originalFetch, target);
  target[INTERCEPTOR_MARKER] = true;
}
