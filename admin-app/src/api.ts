import type {
  AuthMeResponse,
  CreatePostInput,
  IntegrationsStatus,
  MediaUploadResult,
  NotebookSettings,
  PostRecord,
  PreviewRequest,
  PreviewResponse,
  PublishOptions,
  PublishResponse,
  SubscriberRecord,
  TagRecord,
  UpdatePostInput,
} from './types';

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('Accept', 'application/json');

  const res = await fetch(path, {
    ...init,
    credentials: 'same-origin',
    headers,
  });

  if (res.status === 401 && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('njorda:unauthorized'));
  }

  const text = await res.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = {};
    }
  }

  if (!res.ok) {
    const errMsg =
      typeof data.error === 'string' && data.error.trim()
        ? data.error
        : `Request failed (${res.status})`;
    throw new ApiError(errMsg, res.status);
  }

  return data as T;
}

export const api = {
  // Auth
  getAuthMe(): Promise<AuthMeResponse> {
    return apiFetch<AuthMeResponse>('/api/auth/me');
  },

  logout(): Promise<{ ok: boolean }> {
    return apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
  },

  // Posts
  listPosts(params?: { status?: string; tag?: string; q?: string }): Promise<{ posts: PostRecord[] }> {
    const search = new URLSearchParams();
    if (params?.status) search.set('status', params.status);
    if (params?.tag) search.set('tag', params.tag);
    if (params?.q) search.set('q', params.q);
    const qs = search.toString();
    return apiFetch<{ posts: PostRecord[] }>(`/api/admin/posts${qs ? `?${qs}` : ''}`);
  },

  getPost(id: string): Promise<{ post: PostRecord }> {
    return apiFetch<{ post: PostRecord }>(`/api/admin/posts/${encodeURIComponent(id)}`);
  },

  createPost(input: CreatePostInput): Promise<{ post: PostRecord }> {
    return apiFetch<{ post: PostRecord }>('/api/admin/posts', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updatePost(
    id: string,
    input: UpdatePostInput
  ): Promise<{ post: PostRecord; redirectCreated?: string }> {
    return apiFetch<{ post: PostRecord; redirectCreated?: string }>(
      `/api/admin/posts/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(input),
      }
    );
  },

  deletePost(id: string): Promise<{ ok: boolean }> {
    return apiFetch<{ ok: boolean }>(`/api/admin/posts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  publishPost(id: string, opts: PublishOptions): Promise<PublishResponse> {
    return apiFetch<PublishResponse>(`/api/admin/posts/${encodeURIComponent(id)}/publish`, {
      method: 'POST',
      body: JSON.stringify(opts),
    });
  },

  sendNewsletterTest(
    id: string,
    email?: string
  ): Promise<{ ok: boolean; simulated?: boolean; toEmail: string }> {
    return apiFetch<{ ok: boolean; simulated?: boolean; toEmail: string }>(
      `/api/admin/posts/${encodeURIComponent(id)}/newsletter-test`,
      {
        method: 'POST',
        body: JSON.stringify(email ? { email } : {}),
      }
    );
  },

  renderPreview(payload: PreviewRequest): Promise<PreviewResponse> {
    return apiFetch<PreviewResponse>('/api/admin/preview', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // Media (R2)
  async uploadMedia(file: File, altText = ''): Promise<MediaUploadResult> {
    const form = new FormData();
    form.append('file', file);
    if (altText.trim()) {
      // Backend media.ts reads form.alt; send both keys for compatibility
      form.append('alt', altText.trim());
      form.append('alt_text', altText.trim());
    }
    return apiFetch<MediaUploadResult>('/api/admin/media/upload', {
      method: 'POST',
      body: form,
    });
  },

  // Tags / Categories
  listTags(): Promise<{ tags: TagRecord[] }> {
    return apiFetch<{ tags: TagRecord[] }>('/api/admin/tags');
  },

  createTag(input: { name: string; slug: string; description?: string }): Promise<{ tag: TagRecord }> {
    return apiFetch<{ tag: TagRecord }>('/api/admin/tags', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateTag(
    slug: string,
    input: { name?: string; description?: string }
  ): Promise<{ tag: TagRecord }> {
    return apiFetch<{ tag: TagRecord }>(`/api/admin/tags/${encodeURIComponent(slug)}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    });
  },

  deleteTag(slug: string, reassignTo?: string): Promise<{ ok: boolean }> {
    const qs = reassignTo ? `?reassignTo=${encodeURIComponent(reassignTo)}` : '';
    return apiFetch<{ ok: boolean }>(`/api/admin/tags/${encodeURIComponent(slug)}${qs}`, {
      method: 'DELETE',
    });
  },

  // Subscribers
  async listSubscribers(): Promise<{
    subscribers: SubscriberRecord[];
    counts: { confirmed: number; pending: number; unsubscribed: number };
  }> {
    const res = await apiFetch<{
      subscribers: SubscriberRecord[];
      counts?: { confirmed: number; pending: number; unsubscribed: number };
    }>('/api/admin/subscribers');

    const counts = res.counts ?? {
      confirmed: res.subscribers.filter((s) => s.status === 'confirmed').length,
      pending: res.subscribers.filter((s) => s.status === 'pending').length,
      unsubscribed: res.subscribers.filter((s) => s.status === 'unsubscribed').length,
    };

    return { subscribers: res.subscribers, counts };
  },

  deleteSubscriber(id: string): Promise<{ ok: boolean }> {
    return apiFetch<{ ok: boolean }>(`/api/admin/subscribers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  getSubscribersExportUrl(): string {
    return '/api/admin/subscribers/export.csv';
  },

  // Settings & Integrations
  getSettings(): Promise<{ settings: NotebookSettings }> {
    return apiFetch<{ settings: NotebookSettings }>('/api/admin/settings');
  },

  updateSettings(updates: Partial<NotebookSettings>): Promise<{ settings: NotebookSettings }> {
    return apiFetch<{ settings: NotebookSettings }>('/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify(updates),
    });
  },

  getIntegrationsStatus(): Promise<IntegrationsStatus> {
    return apiFetch<IntegrationsStatus>('/api/admin/integrations/status');
  },

  testBluesky(): Promise<{ ok: boolean; handle?: string; did?: string; error?: string }> {
    return apiFetch<{ ok: boolean; handle?: string; did?: string; error?: string }>(
      '/api/admin/integrations/bluesky/test',
      { method: 'POST' }
    );
  },

  getThreadsStartUrl(): string {
    return '/api/admin/integrations/threads/start';
  },
};
