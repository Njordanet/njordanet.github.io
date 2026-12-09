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
