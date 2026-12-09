export type PostStatus = 'draft' | 'published';

export interface TagRecord {
  slug: string;
  name: string;
  description: string;
  created_at: string;
  post_count?: number;
}

export interface PostRecord {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  excerpt: string;
  markdown: string;
  cover_image_url: string;
  cover_image_alt: string;
  tag_slug: string;
  tag_name?: string;
  status: PostStatus;
  published_at: string | null;
  pub_year: string;
  pub_month: string;
  pub_day: string;
  word_count: number;
  reading_time_min: number;
  newsletter_sent_at: string | null;
  bluesky_uri: string | null;
  bluesky_url: string | null;
  threads_id: string | null;
  threads_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface SubscriberRecord {
  id: string;
  email: string;
  status: 'pending' | 'confirmed' | 'unsubscribed';
  confirm_token: string;
  unsubscribe_token: string;
  resend_contact_id: string | null;
  created_at: string;
  confirmed_at: string | null;
  unsubscribed_at: string | null;
}

export interface NotebookSettings {
  notebook_title: string;
  notebook_tagline: string;
  reply_email: string;
  giscus_repo: string;
  giscus_repo_id: string;
  giscus_category: string;
  giscus_category_id: string;
  threads_user_id?: string;
  threads_username?: string;
  threads_token_expires_at?: string;
}

export interface AdminSession {
  sub: string;
  email?: string;
  name?: string;
  isDev?: boolean;
  iat: number;
  exp: number;
}

export interface AuthMeResponse {
  authenticated: boolean;
  session: AdminSession | null;
}

export interface CreatePostInput {
  title: string;
  slug?: string;
  subtitle?: string;
  excerpt?: string;
  markdown: string;
  cover_image_url?: string;
  cover_image_alt?: string;
  tag_slug: string;
}

export interface UpdatePostInput {
  title?: string;
  slug?: string;
  subtitle?: string;
  excerpt?: string;
  markdown?: string;
  cover_image_url?: string;
  cover_image_alt?: string;
  tag_slug?: string;
  published_at?: string;
}

export interface PublishOptions {
  publishedAt?: string;
  sendNewsletter: 'none' | 'full' | 'excerpt';
  postToBluesky: boolean;
  blueskyText?: string;
  postToThreads: boolean;
  threadsText?: string;
}

export interface PublishResults {
  newsletter: { status: string; broadcastId?: string; error?: string };
  bluesky: { status: string; uri?: string; url?: string; error?: string };
  threads: { status: string; id?: string; url?: string; error?: string };
}

export interface PublishResponse {
  post: PostRecord;
  results: PublishResults;
}

export interface MediaUploadResult {
  id: string;
  key: string;
  url: string;
  contentType: string;
  byteSize: number;
}

export interface PreviewRequest {
  title: string;
  subtitle: string;
  markdown: string;
  tag_slug: string;
  cover_image_url: string;
  cover_image_alt: string;
  published_at?: string;
}

export interface PreviewResponse {
  html: string;
  renderedBody: string;
  wordCount: number;
  readingTimeMin: number;
}

export interface IntegrationsStatus {
  appleConfigured: boolean;
  devAuthBypass: boolean;
  resendConfigured: boolean;
  resendAudienceConfigured: boolean;
  blueskyConfigured: boolean;
  blueskyHandle: string | null;
  threadsAppConfigured: boolean;
  threadsConnected: boolean;
  threadsUsername: string | null;
  threadsTokenExpiresAt: string | null;
  analytics?: {
    configured: boolean;
    measurementId: string | null;
    gatewayPath: string;
  };
}

export interface GalleryItem {
  src: string;
  alt: string;
  caption: string;
}
