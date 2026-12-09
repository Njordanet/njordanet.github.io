export interface RuntimeSecrets {
  APPLE_TEAM_ID?: string;
  APPLE_KEY_ID?: string;
  APPLE_WEB_CLIENT_ID?: string;
  APPLE_PRIVATE_KEY?: string;
  APPLE_ALLOWED_SUB?: string;
  APPLE_ALLOWED_EMAILS?: string;
  RESEND_API_KEY?: string;
  RESEND_AUDIENCE_ID?: string;
  BLUESKY_HANDLE?: string;
  BLUESKY_APP_PASSWORD?: string;
  THREADS_APP_ID?: string;
  THREADS_APP_SECRET?: string;
  GA_MEASUREMENT_ID?: string;
  GA_GATEWAY_PATH?: string;
}

export interface AnalyticsConfig {
  measurementId: string;
  gatewayPath: string;
}

export type WorkerEnv = Env & RuntimeSecrets;

export function getAnalyticsConfig(env: Env): AnalyticsConfig {
  const rawId = (env as WorkerEnv).GA_MEASUREMENT_ID;
  const rawPath = (env as WorkerEnv).GA_GATEWAY_PATH;
  const measurementId = typeof rawId === 'string' ? rawId.trim() : '';
  const gatewayRaw = typeof rawPath === 'string' && rawPath.trim().length > 0 ? rawPath.trim() : '/metrics';
  const gatewayPath = gatewayRaw.startsWith('/') ? gatewayRaw.replace(/\/+$/, '') : `/${gatewayRaw.replace(/\/+$/, '')}`;
  return { measurementId, gatewayPath: gatewayPath || '/metrics' };
}

export function getSecret(env: Env, key: keyof RuntimeSecrets): string | undefined {
  const value = (env as WorkerEnv)[key];
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

export function getSiteOrigin(request: Request, env: Env): string {
  const reqUrl = new URL(request.url);
  if (reqUrl.hostname === 'localhost' || reqUrl.hostname === '127.0.0.1') {
    return reqUrl.origin;
  }
  return (env.SITE_ORIGIN || reqUrl.origin).replace(/\/+$/, '');
}

export function isHttpsRequest(request: Request): boolean {
  const url = new URL(request.url);
  return url.protocol === 'https:' || request.headers.get('x-forwarded-proto') === 'https';
}

export function logEvent(
  level: 'info' | 'warn' | 'error',
  event: string,
  details: Record<string, unknown> = {}
): void {
  const payload = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    event,
    ...details,
  });
  if (level === 'error') {
    console.error(payload);
  } else if (level === 'warn') {
    console.warn(payload);
  } else {
    console.log(payload);
  }
}

export function parseCookies(request: Request): Record<string, string> {
  const header = request.headers.get('cookie') || '';
  const cookies: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      cookies[name] = decodeURIComponent(val);
    } catch {
      cookies[name] = val;
    }
  }
  return cookies;
}
