export const SESSION_TOKEN_STORAGE_KEY = 'mirage_session_token';
export const UNAUTHORIZED_EVENT_NAME = 'mirage:unauthorized';

const INTERCEPTOR_MARKER = Symbol.for('mirage.fetchAuthInstalled');
let activeMemoryToken: string | null = null;

export function setSessionTokenForFetch(token: string | null): void {
  activeMemoryToken = token || null;
}

export function getSessionToken(target?: FetchTarget): string | null {
  if (activeMemoryToken) {
    return activeMemoryToken;
  }
  const storage =
    target?.localStorage ??
    (typeof window !== 'undefined' ? window.localStorage : typeof localStorage !== 'undefined' ? localStorage : undefined);
  try {
    return storage?.getItem(SESSION_TOKEN_STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
}

export function getAuthHeaders(): Record<string, string> {
  const token = getSessionToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

type WrappedFetch = typeof fetch & {
  [INTERCEPTOR_MARKER]?: boolean;
};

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
    const safeBase = baseOrigin && baseOrigin !== 'null' ? baseOrigin : 'http://localhost';
    return new URL(rawUrl, safeBase);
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
  const wrapped: WrappedFetch = async function authInterceptedFetch(
    input: RequestInfo | URL,
    init?: RequestInit
  ): Promise<Response> {
    const rawOrigin = target.location?.origin;
    const baseOrigin = rawOrigin && rawOrigin !== 'null' ? rawOrigin : 'http://localhost';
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
    const isLoginEndpoint =
      parsed.pathname === '/api/auth/login' ||
      parsed.pathname === '/api/auth/firebase-login';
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
  wrapped[INTERCEPTOR_MARKER] = true;
  return wrapped;
}

export function installFetchAuthInterceptor(): void {
  if (typeof window === 'undefined' || typeof window.fetch !== 'function') {
    return;
  }
  const target = window as unknown as FetchTarget;
  const currentFetch = window.fetch as WrappedFetch;
  if (currentFetch[INTERCEPTOR_MARKER]) {
    target[INTERCEPTOR_MARKER] = true;
    return;
  }
  const originalFetch = window.fetch.bind(window);
  const wrapped = createAuthFetchWrapper(originalFetch, target);
  try {
    window.fetch = wrapped;
  } catch {
    try {
      Object.defineProperty(window, 'fetch', {
        value: wrapped,
        writable: true,
        configurable: true,
        enumerable: true,
      });
    } catch {
      // ignore if window.fetch is non-configurable; apiFetch remains unaffected
    }
  }
  target[INTERCEPTOR_MARKER] = true;
}

export function apiFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const target = (typeof window !== 'undefined' ? window : globalThis) as FetchTarget;
  const currentFetch = globalThis.fetch as WrappedFetch;
  if (currentFetch && currentFetch[INTERCEPTOR_MARKER]) {
    return globalThis.fetch(input, init);
  }
  const baseFetch: typeof fetch = (reqInput, reqInit) => globalThis.fetch(reqInput, reqInit);
  return createAuthFetchWrapper(baseFetch, target)(input, init);
}

function isLikelyHtmlPayload(text: string, contentType: string | null): boolean {
  const ct = (contentType || '').toLowerCase();
  if (ct.includes('text/html')) return true;
  const trimmed = text.trimStart().slice(0, 32).toLowerCase();
  return trimmed.startsWith('<!doctype') || trimmed.startsWith('<html');
}

export async function parseJsonResponse<T = any>(
  res: Response,
  fallbackError = 'Request failed'
): Promise<T> {
  const text = await res.text();
  const contentType = res.headers?.get?.('content-type') || null;
  const isHtml = isLikelyHtmlPayload(text, contentType);

  let parsed: any = undefined;
  if (text && !isHtml) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = undefined;
    }
  }

  if (!res.ok) {
    const serverMessage =
      (parsed && typeof parsed.error === 'string' && parsed.error) ||
      (parsed && typeof parsed.message === 'string' && parsed.message);
    if (serverMessage) {
      throw new Error(serverMessage);
    }
    if (isHtml) {
      throw new Error(`${fallbackError}: Server is unavailable or returned an unexpected HTML page (${res.status}). Please retry.`);
    }
    throw new Error(text.trim() || `${fallbackError} (${res.status})`);
  }

  if (isHtml) {
    throw new Error(`${fallbackError}: Server returned an HTML page instead of JSON. Please refresh or try again.`);
  }

  if (!text.trim()) {
    return {} as T;
  }

  if (parsed === undefined) {
    throw new Error(`${fallbackError}: Server returned an invalid JSON response.`);
  }

  return parsed as T;
}

export async function tryParseJsonResponse<T = any>(res: Response): Promise<T | null> {
  if (!res.ok) return null;
  try {
    return await parseJsonResponse<T>(res);
  } catch {
    return null;
  }
}
