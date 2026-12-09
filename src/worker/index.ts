import { Hono, type Context, type Next } from 'hono';
import { authRoutes } from './auth/apple';
import { logEvent } from './env';
import { apiRoutes } from './routes/api';
import { blogRoutes } from './routes/blog';
import { mediaAdminRoutes, mediaPublicRoutes } from './routes/media';
import { refreshThreadsTokenIfNeeded } from './services/threads';

const app = new Hono<{ Bindings: Env }>();

app.use('*', async (c, next) => {
  const url = new URL(c.req.url);
  if (url.hostname === 'www.njorda.net') {
    url.hostname = 'njorda.net';
    url.protocol = 'https:';
    return c.redirect(url.toString(), 301);
  }
  await next();
});

const noStoreMiddleware = async (c: Context<{ Bindings: Env }>, next: Next) => {
  await next();
  if (!c.res) return;
  const status = c.res.status;
  if (status === 301 || status === 302) return;
  const currentCc = c.res.headers.get('Cache-Control') || '';
  if (currentCc.includes('immutable')) return;
  c.res.headers.set('Cache-Control', 'no-cache, no-store, must-revalidate');
  c.res.headers.set('Pragma', 'no-cache');
  c.res.headers.set('CDN-Cache-Control', 'no-store');
};

app.use('/blog', noStoreMiddleware);
app.use('/blog/*', noStoreMiddleware);
app.use('/api/*', noStoreMiddleware);

app.onError((err, c) => {
  const message = err instanceof Error ? err.message : 'Internal server error';
  logEvent('error', 'worker.unhandled_error', {
    path: c.req.path,
    method: c.req.method,
    message,
  });

  if (c.req.path.startsWith('/api/')) {
    return c.json({ error: message }, 500);
  }
  return c.text('Internal Server Error', 500);
});

app.route('/', mediaPublicRoutes);
app.route('/api/auth', authRoutes);
app.route('/api/admin/media', mediaAdminRoutes);
app.route('/api', apiRoutes);
app.route('/', blogRoutes);

app.all('*', (c) => c.env.ASSETS.fetch(c.req.raw));

export default {
  fetch: app.fetch,
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(refreshThreadsTokenIfNeeded(env));
  },
} satisfies ExportedHandler<Env>;
