import { renderMarkdownForEmail, escapeHtml } from '../../shared/markdown';
import type { NotebookSettings, PostRecord, SubscriberRecord } from '../../shared/types';
import { getSettings } from '../db';
import { getSecret, logEvent } from '../env';

const RESEND_API_BASE = 'https://api.resend.com';

function randomToken(bytes = 24): string {
  const buf = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

function buildPostUrl(post: PostRecord, origin: string): string {
  const base = origin.replace(/\/+$/, '');
  return `${base}/blog/${post.pub_year}/${post.pub_month}/${post.pub_day}/${post.slug}`;
}

function wrapNewsletterHtml(options: {
  post: PostRecord;
  innerHtml: string;
  origin: string;
  settings: NotebookSettings;
  unsubscribePlaceholderOrUrl: string;
}): string {
  const { post, innerHtml, origin, settings, unsubscribePlaceholderOrUrl } = options;
  const base = origin.replace(/\/+$/, '');
  const postUrl = buildPostUrl(post, base);
  const coverUrl = post.cover_image_url
    ? post.cover_image_url.startsWith('/')
      ? `${base}${post.cover_image_url}`
      : post.cover_image_url
    : '';

  const coverBlock = coverUrl
    ? `<div style="margin:0 0 24px;"><img src="${escapeHtml(coverUrl)}" alt="${escapeHtml(post.cover_image_alt || post.title)}" style="width:100%;height:auto;border-radius:8px;display:block;"></div>`
    : '';

  const subtitleBlock = post.subtitle
    ? `<p style="margin:0 0 18px;font-size:17px;line-height:1.5;color:#555d4f;">${escapeHtml(post.subtitle)}</p>`
    : '';

  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f4f1ea;color:#272d22;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <div style="max-width:620px;margin:0 auto;padding:32px 20px;">
    <div style="background:#ffffff;border:1px solid #dfd8ca;border-radius:12px;padding:32px 28px;">
      <div style="margin-bottom:20px;padding-bottom:14px;border-bottom:1px solid #ece6da;">
        <a href="${escapeHtml(base)}/blog" style="font-size:13px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#4e6339;text-decoration:none;">${escapeHtml(settings.notebook_title)}</a>
      </div>
      <h1 style="margin:0 0 10px;font-size:28px;line-height:1.25;color:#1f241c;">
        <a href="${escapeHtml(postUrl)}" style="color:#1f241c;text-decoration:none;">${escapeHtml(post.title)}</a>
      </h1>
      ${subtitleBlock}
      <div style="margin:0 0 24px;font-size:13px;color:#6d7566;">
        <span>${escapeHtml(post.tag_name || post.tag_slug)}</span> &middot; <span>${post.reading_time_min} min read</span> &middot; <a href="${escapeHtml(postUrl)}" style="color:#4e6339;">Read on the web</a>
      </div>
      ${coverBlock}
      ${innerHtml}
      <hr style="border:none;border-top:1px solid #e7e1d5;margin:32px 0 20px;">
      <p style="margin:0 0 8px;font-size:13px;line-height:1.6;color:#626b5c;">
        Reply directly to this email (<a href="mailto:${escapeHtml(settings.reply_email)}" style="color:#4e6339;">${escapeHtml(settings.reply_email)}</a>) or read in your browser at <a href="${escapeHtml(postUrl)}" style="color:#4e6339;">njorda.net</a>.
      </p>
      <p style="margin:0;font-size:12px;color:#7e8677;">
        <a href="${unsubscribePlaceholderOrUrl}" style="color:#7e8677;text-decoration:underline;">Unsubscribe</a>
      </p>
    </div>
  </div>
</body>
</html>`;
}

async function resendRequest<T>(
  apiKey: string,
  path: string,
  init: { method: string; body?: unknown }
): Promise<T> {
  const res = await fetch(`${RESEND_API_BASE}${path}`, {
    method: init.method,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Resend API error (${res.status} ${path}): ${text}`);
  }
  return text ? (JSON.parse(text) as T) : ({} as T);
}

export async function subscribeEmail(
  env: Env,
  rawEmail: string,
  origin: string
): Promise<{ status: 'pending' | 'already_confirmed'; message: string }> {
  const email = rawEmail.trim().toLowerCase();
  const existing = await env.DB.prepare('SELECT * FROM subscribers WHERE email = ?')
    .bind(email)
    .first<SubscriberRecord>();

  if (existing && existing.status === 'confirmed') {
    return {
      status: 'already_confirmed',
      message: 'You are already subscribed to Njorda’s Notebook.',
    };
  }

  const now = new Date().toISOString();
  const id = existing?.id ?? crypto.randomUUID();
  const confirmToken = randomToken(24);
  const unsubscribeTokenVal = existing?.unsubscribe_token ?? randomToken(24);

  await env.DB.prepare(
    `INSERT INTO subscribers (id, email, status, confirm_token, unsubscribe_token, created_at)
     VALUES (?, ?, 'pending', ?, ?, ?)
     ON CONFLICT(email) DO UPDATE SET
       status = 'pending',
       confirm_token = excluded.confirm_token,
       unsubscribe_token = excluded.unsubscribe_token,
       unsubscribed_at = NULL`
  )
    .bind(id, email, confirmToken, unsubscribeTokenVal, now)
    .run();

  const settings = await getSettings(env.DB);
  const confirmUrl = `${origin.replace(/\/+$/, '')}/blog/newsletter/confirm?token=${encodeURIComponent(confirmToken)}`;
  const resendKey = getSecret(env, 'RESEND_API_KEY');

  if (!resendKey) {
    const isLocal = origin.includes('localhost') || origin.includes('127.0.0.1');
    if (isLocal) {
      logEvent('info', 'newsletter.subscribe.local_confirm_link', { email, confirmUrl });
      return {
        status: 'pending',
        message: 'Check your inbox (or local dev worker logs) to confirm your subscription.',
      };
    }
    throw new Error('RESEND_API_KEY is not configured.');
  }

  await resendRequest(resendKey, '/emails', {
    method: 'POST',
    body: {
      from: env.NEWSLETTER_FROM,
      reply_to: settings.reply_email,
      to: [email],
      subject: `Confirm your subscription to ${settings.notebook_title}`,
      html: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:540px;margin:0 auto;padding:24px;color:#272d22;">
        <h2 style="margin:0 0 12px;">Confirm your subscription</h2>
        <p style="line-height:1.6;margin:0 0 20px;">Click the button below to start receiving new essays and field notes from <strong>${escapeHtml(settings.notebook_title)}</strong>.</p>
        <p style="margin:0 0 24px;"><a href="${escapeHtml(confirmUrl)}" style="display:inline-block;padding:12px 20px;background:#4e6339;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:700;">Confirm subscription</a></p>
        <p style="font-size:13px;color:#626b5c;">Or copy this link: ${escapeHtml(confirmUrl)}</p>
      </div>`,
      text: `Confirm your subscription to ${settings.notebook_title}:\n\n${confirmUrl}`,
    },
  });

  logEvent('info', 'newsletter.subscribe.confirmation_sent', { email });
  return {
    status: 'pending',
    message: 'Almost done — check your email to confirm your subscription.',
  };
}

export async function confirmSubscription(
  env: Env,
  token: string
): Promise<{ ok: boolean; message: string }> {
  const subscriber = await env.DB.prepare('SELECT * FROM subscribers WHERE confirm_token = ?')
    .bind(token)
    .first<SubscriberRecord>();

  if (!subscriber) {
    return {
      ok: false,
      message: 'This confirmation link is invalid or has already expired.',
    };
  }

  const now = new Date().toISOString();
  let resendContactId = subscriber.resend_contact_id;
  const resendKey = getSecret(env, 'RESEND_API_KEY');
  const audienceId = getSecret(env, 'RESEND_AUDIENCE_ID');

  if (resendKey && audienceId) {
    try {
      const created = await resendRequest<{ id?: string }>(
        resendKey,
        `/audiences/${audienceId}/contacts`,
        {
          method: 'POST',
          body: { email: subscriber.email, unsubscribed: false },
        }
      );
      if (created.id) {
        resendContactId = created.id;
      }
    } catch (err) {
      logEvent('error', 'newsletter.confirm.resend_sync_failed', {
        email: subscriber.email,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  await env.DB.prepare(
    `UPDATE subscribers
     SET status = 'confirmed',
         confirmed_at = COALESCE(confirmed_at, ?),
         unsubscribed_at = NULL,
         resend_contact_id = ?
     WHERE id = ?`
  )
    .bind(now, resendContactId, subscriber.id)
    .run();

  logEvent('info', 'newsletter.confirmed', { subscriberId: subscriber.id });
  return {
    ok: true,
    message: 'Your subscription is confirmed. Welcome to Njorda’s Notebook!',
  };
}

export async function unsubscribeToken(
  env: Env,
  token: string
): Promise<{ ok: boolean; message: string }> {
  const subscriber = await env.DB.prepare('SELECT * FROM subscribers WHERE unsubscribe_token = ?')
    .bind(token)
    .first<SubscriberRecord>();

  if (!subscriber) {
    return {
      ok: false,
      message: 'This unsubscribe link is invalid.',
    };
  }

  const now = new Date().toISOString();
  const resendKey = getSecret(env, 'RESEND_API_KEY');
  const audienceId = getSecret(env, 'RESEND_AUDIENCE_ID');

  if (resendKey && audienceId) {
    try {
      if (subscriber.resend_contact_id) {
        await resendRequest(
          resendKey,
          `/audiences/${audienceId}/contacts/${subscriber.resend_contact_id}`,
          {
            method: 'PATCH',
            body: { unsubscribed: true },
          }
        );
      } else {
        await resendRequest(resendKey, `/audiences/${audienceId}/contacts`, {
          method: 'POST',
          body: { email: subscriber.email, unsubscribed: true },
        });
      }
    } catch (err) {
      logEvent('error', 'newsletter.unsubscribe.resend_sync_failed', {
        subscriberId: subscriber.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  await env.DB.prepare(
    `UPDATE subscribers
     SET status = 'unsubscribed', unsubscribed_at = ?
     WHERE id = ?`
  )
    .bind(now, subscriber.id)
    .run();

  logEvent('info', 'newsletter.unsubscribed', { subscriberId: subscriber.id });
  return {
    ok: true,
    message: 'You have been unsubscribed and will no longer receive newsletter emails.',
  };
}

export async function sendTestNewsletter(
  env: Env,
  post: PostRecord,
  toEmail: string,
  origin: string
): Promise<{ ok: boolean; simulated?: boolean }> {
  const settings = await getSettings(env.DB);
  const innerHtml = renderMarkdownForEmail(post.markdown, origin);
  const html = wrapNewsletterHtml({
    post,
    innerHtml,
    origin,
    settings,
    unsubscribePlaceholderOrUrl: `${origin.replace(/\/+$/, '')}/blog`,
  });

  const resendKey = getSecret(env, 'RESEND_API_KEY');
  if (!resendKey) {
    const isLocal = origin.includes('localhost') || origin.includes('127.0.0.1');
    if (isLocal) {
      logEvent('info', 'newsletter.test.local_simulated', {
        toEmail,
        subject: `[TEST] ${post.title}`,
        htmlLength: html.length,
      });
      return { ok: true, simulated: true };
    }
    throw new Error('RESEND_API_KEY is not configured.');
  }

  await resendRequest(resendKey, '/emails', {
    method: 'POST',
    body: {
      from: env.NEWSLETTER_FROM,
      reply_to: settings.reply_email,
      to: [toEmail],
      subject: `[TEST] ${post.title}`,
      html,
    },
  });

  logEvent('info', 'newsletter.test.sent', { postId: post.id, toEmail });
  return { ok: true };
}

export async function sendPostBroadcast(
  env: Env,
  post: PostRecord,
  mode: 'full' | 'excerpt',
  origin: string
): Promise<{ broadcastId: string; sentAt: string }> {
  const resendKey = getSecret(env, 'RESEND_API_KEY');
  const audienceId = getSecret(env, 'RESEND_AUDIENCE_ID');
  if (!resendKey || !audienceId) {
    throw new Error('RESEND_API_KEY and RESEND_AUDIENCE_ID are required to send a broadcast.');
  }

  const settings = await getSettings(env.DB);
  const postUrl = buildPostUrl(post, origin);
  const innerHtml =
    mode === 'full'
      ? renderMarkdownForEmail(post.markdown, origin)
      : `<p style="margin:0 0 20px;font-size:16px;line-height:1.7;color:#272d22;">${escapeHtml(post.excerpt || post.subtitle)}</p>
         <p style="margin:0 0 12px;"><a href="${escapeHtml(postUrl)}" style="display:inline-block;padding:12px 20px;background:#4e6339;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:700;">Read the full essay &rarr;</a></p>`;

  const html = wrapNewsletterHtml({
    post,
    innerHtml,
    origin,
    settings,
    unsubscribePlaceholderOrUrl: '{{{RESEND_UNSUBSCRIBE_URL}}}',
  });

  const created = await resendRequest<{ id: string }>(resendKey, '/broadcasts', {
    method: 'POST',
    body: {
      audience_id: audienceId,
      from: env.NEWSLETTER_FROM,
      reply_to: settings.reply_email,
      subject: post.title,
      html,
    },
  });

  await resendRequest(resendKey, `/broadcasts/${created.id}/send`, {
    method: 'POST',
    body: {},
  });

  const sentAt = new Date().toISOString();
  await env.DB.prepare('UPDATE posts SET newsletter_sent_at = ? WHERE id = ?')
    .bind(sentAt, post.id)
    .run();

  logEvent('info', 'newsletter.broadcast.sent', {
    postId: post.id,
    broadcastId: created.id,
    mode,
  });

  return { broadcastId: created.id, sentAt };
}
