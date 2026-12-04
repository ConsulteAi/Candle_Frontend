import axios, { AxiosError } from "axios";
import { cookies, headers } from "next/headers";
import { env } from "@/lib/env";

/**
 * Server-side HTTP Client
 * Used for Server Actions to communicate with Backend
 * Handles Cookies and Refresh Token automatically
 */

const serverAxios = axios.create({
  baseURL: env.baseApiUrl,
  timeout: 30000,
  headers: {
    "Content-Type": "application/json",
  },
});

const isRefreshRequest = (url?: string) => {
  if (!url) return false;
  return url.includes("/auth/refresh");
};

// Rotas com limite de tentativas por usuário: o 429 vai direto para a action, pois cada
// retry silencioso gasta mais uma tentativa do usuário e atrasa o aviso.
const NO_429_RETRY_PATHS = [
  "/auth/refresh",
  "/auth/login",
  "/auth/register",
  "/auth/reset-password",
  "/users/me/password",
];

const skips429Retry = (url?: string) =>
  !!url && NO_429_RETRY_PATHS.some((path) => url.includes(path));

const generateCsrfToken = () => crypto.randomUUID().replace(/-/g, "");

// ---------------------------------------------------------------------------
// Refresh coalescing, keyed by refresh token
//
// Multiple concurrent Server Actions of the SAME session (e.g. Promise.all) can
// all receive 401 at once. Refresh tokens are single-use, so they must share one
// /auth/refresh call. The module is shared by every user served by this Node
// instance, so the key is the refresh token itself: a request only ever awaits a
// refresh started from its own refresh token and never receives credentials
// produced from someone else's.
// ---------------------------------------------------------------------------

type RefreshResult = { accessToken: string; refreshToken: string };

const inflightRefreshes = new Map<string, Promise<RefreshResult>>();

function refreshOnce(refreshToken: string): Promise<RefreshResult> {
  const existing = inflightRefreshes.get(refreshToken);
  if (existing) return existing;

  const promise = (async () => {
    try {
      const response = await serverAxios.post<RefreshResult>("/auth/refresh", {
        refreshToken,
      });
      if (!response.data?.accessToken) {
        throw new Error("Refresh failed: No access token returned");
      }
      return response.data;
    } finally {
      inflightRefreshes.delete(refreshToken);
    }
  })();

  inflightRefreshes.set(refreshToken, promise);
  return promise;
}

// Request Interceptor: Add Access Token from Cookies & User-Agent & Tenant Domain
serverAxios.interceptors.request.use(async (config) => {
  try {
    const cookieStore = await cookies();
    const headersList = await headers();
    const token = cookieStore.get("accessToken")?.value;
    const userAgent = headersList.get("user-agent");
    const forwardedFor = headersList.get("x-forwarded-for");
    const realIp = headersList.get("x-real-ip");

    // Extract host for multi-tenant resolution
    let currentDomain = headersList.get("host");
    if (currentDomain) {
      currentDomain = currentDomain.split(":")[0]; // localhost:3000 -> localhost
    }

    if (config.headers) {
      if (token && !isRefreshRequest(config.url) && !config.headers.Authorization) {
        config.headers.Authorization = `Bearer ${token}`;
      }
      if (userAgent) {
        config.headers["User-Agent"] = userAgent;
      }
      if (forwardedFor) {
        config.headers["X-Forwarded-For"] = forwardedFor;
      }
      if (realIp) {
        config.headers["X-Real-IP"] = realIp;
      }

      // Inject the Tenant Domain header for the backend
      config.headers["X-Tenant-Domain"] = currentDomain || "consultaai.net.br"; // Fallback
    }

  } catch (error) {
    // Ignore error if cookies/headers fail (e.g. static generation)
    console.warn("Could not access request context in serverHttpClient", error);
  }
  return config;
});

// Response Interceptor: Handle 401, 429 & Refresh Token
serverAxios.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as any;

    // Handle 429 Too Many Requests with exponential backoff retry
    if (error.response?.status === 429 && !skips429Retry(originalRequest?.url)) {
      const maxRetries = 3;
      originalRequest._429RetryCount = originalRequest._429RetryCount || 0;

      if (originalRequest._429RetryCount < maxRetries) {
        originalRequest._429RetryCount++;

        // Exponential backoff: 1000ms, 2000ms, 4000ms
        const delay = 1000 * Math.pow(2, originalRequest._429RetryCount - 1);

        if (process.env.NODE_ENV !== 'production') {
          console.warn(`[serverHttpClient] 429 received, retrying in ${delay}ms (attempt ${originalRequest._429RetryCount}/${maxRetries})`);
        }

        await new Promise((resolve) => setTimeout(resolve, delay));

        return serverAxios(originalRequest);
      }
    }

    // If 401 Unauthorized and not a refresh request itself
    if (
      error.response?.status === 401 &&
      !originalRequest._retry &&
      !isRefreshRequest(originalRequest?.url)
    ) {
      originalRequest._retry = true;

      try {
        const cookieStore = await cookies();
        const refreshToken = cookieStore.get("refreshToken")?.value;
        if (!refreshToken) {
          try {
            cookieStore.delete("accessToken");
            cookieStore.delete("refreshToken");
            cookieStore.delete("csrfToken");
          } catch (e) {
            // Ignore cookie errors inside Server Components
          }
          return Promise.reject(error);
        }

        const { accessToken: newAccessToken, refreshToken: newRefreshToken } =
          await refreshOnce(refreshToken);

        // Update cookies
        const isProduction = process.env.NODE_ENV === "production";
        const cookieOptions = {
          httpOnly: true,
          secure: isProduction,
          sameSite: "lax" as const,
          path: "/",
          priority: "high" as const,
        };

        const csrfCookieOptions = {
          httpOnly: false,
          secure: isProduction,
          sameSite: "lax" as const,
          path: "/",
          priority: "high" as const,
        };

        try {
          cookieStore.set("accessToken", newAccessToken, {
            ...cookieOptions,
            maxAge: 60 * 60 * 24,
          });
          cookieStore.set("refreshToken", newRefreshToken, {
            ...cookieOptions,
            maxAge: 60 * 60 * 24 * 7,
          });
          cookieStore.set("csrfToken", generateCsrfToken(), {
            ...csrfCookieOptions,
            maxAge: 60 * 60 * 24 * 7,
          });
        } catch (e) {
          // Ignore cookie errors — the retry below will succeed via header
        }

        // Retry the original request that triggered the refresh
        if (originalRequest.headers) {
          originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
        }
        return serverAxios(originalRequest);
      } catch (refreshError) {
        // Failure is scoped to this refresh token: only requests that awaited
        // the same refresh see this error. Do NOT delete cookies here. In a serverless environment, each
        // invocation sees only its own request-snapshot of cookies — so the
        // "compare before deleting" guard is always true and would erase valid
        // tokens that a concurrent winning invocation just wrote. Clearing the
        // session is the client's responsibility once it receives the error.
        return Promise.reject(refreshError);
      }
    }

    return Promise.reject(error);
  },
);

export const serverHttpClient = serverAxios;
