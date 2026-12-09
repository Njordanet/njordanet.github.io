(function () {
  'use strict';

  var EMAIL_RE = /\S+@\S+\.\S+/g;
  var MAX_STR_LEN = 100;

  function safeLocalStorageGet(key) {
    try {
      return window.localStorage ? window.localStorage.getItem(key) : null;
    } catch (_e) {
      return null;
    }
  }

  function getMetaContent(name) {
    var el = document.querySelector('meta[name="' + name + '"]');
    return el ? (el.getAttribute('content') || '').trim() : '';
  }

  function sanitizeValue(val) {
    if (val === undefined || val === null) return undefined;
    if (typeof val === 'number') {
      return Number.isFinite(val) ? val : undefined;
    }
    if (typeof val === 'boolean') return val;
    var s = String(val).replace(EMAIL_RE, '[redacted]').replace(/\s+/g, ' ').trim();
    if (!s) return undefined;
    if (s.length > MAX_STR_LEN) {
      s = s.slice(0, MAX_STR_LEN);
    }
    return s;
  }

  function sanitizeParams(params) {
    var out = {};
    if (!params || typeof params !== 'object') return out;
    var keys = Object.keys(params);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var clean = sanitizeValue(params[k]);
      if (clean !== undefined) {
        out[k] = clean;
      }
    }
    return out;
  }

  function deriveStaticPageContext(pathname) {
    var p = (pathname || '/').replace(/\/+$/, '') || '/';
    if (p === '/' || p === '/index.html') {
      return { pageType: 'home', contentGroup: 'Site' };
    }
    if (p === '/about.html' || p === '/about') {
      return { pageType: 'about', contentGroup: 'Site' };
    }
    if (p === '/tech.html' || p === '/tech') {
      return { pageType: 'tech', contentGroup: 'Site' };
    }
    if (p === '/gallery.html' || p === '/gallery') {
      return { pageType: 'gallery', contentGroup: 'Gallery' };
    }
    return { pageType: 'other', contentGroup: 'Site' };
  }

  function readPageContext() {
    var scriptEl = document.getElementById('njorda-page-context');
    if (scriptEl && scriptEl.textContent) {
      try {
        var parsed = JSON.parse(scriptEl.textContent);
        if (parsed && typeof parsed === 'object') {
          return parsed;
        }
      } catch (_e) {
        // Fallback to pathname derivation
      }
    }
    return deriveStaticPageContext(window.location.pathname);
  }

  var pathname = window.location.pathname || '/';
  var ctx = readPageContext();

  // Hard bail-out for private/admin/preview pages
  if (
    pathname.indexOf('/blog/admin') === 0 ||
    pathname === '/plex.html' ||
    ctx.disabled === true ||
    ctx.isPreview === true
  ) {
    return;
  }

  var gaCfg = window.__NJORDA_GA__ || {};
  var measurementId = (gaCfg.measurementId || getMetaContent('njorda-ga-id') || '').trim();
  if (!measurementId) {
    return;
  }

  var gatewayPath = (gaCfg.gatewayPath || getMetaContent('njorda-ga-gateway') || '/metrics')
    .trim()
    .replace(/\/+$/, '');
  if (!gatewayPath) gatewayPath = '/metrics';
  if (gatewayPath.charAt(0) !== '/') gatewayPath = '/' + gatewayPath;

  var isInternal =
    Boolean(ctx.internalTraffic) || safeLocalStorageGet('njorda_internal_traffic') === '1';
  var isDebug = false;
  try {
    isDebug = new URLSearchParams(window.location.search).get('ga_debug') === '1';
  } catch (_e) {
    isDebug = false;
  }

  var host = (window.location.hostname || '').toLowerCase();
  var isProdHost = host === 'njorda.net' || host === 'www.njorda.net';

  if (!isProdHost) {
    window['ga-disable-' + measurementId] = true;
  } else {
    var scriptSrc = gaCfg.scriptPath || gatewayPath + '/gtag/js?id=' + encodeURIComponent(measurementId);
    var alreadyLoaded = Boolean(
      document.querySelector('script[src*="/gtag/js?id="], script[src*="' + gatewayPath + '/"]')
    );
    if (!alreadyLoaded) {
      var s = document.createElement('script');
      s.async = true;
      s.src = scriptSrc;
      document.head.appendChild(s);
    }
  }

  window.dataLayer = window.dataLayer || [];
  if (typeof window.gtag !== 'function') {
    window.gtag = function () {
      window.dataLayer.push(arguments);
    };
  }

  if (!isProdHost || isDebug) {
    window.__njordaTrackedEvents = window.__njordaTrackedEvents || [];
  }

  function getActiveTheme() {
    return document.documentElement.getAttribute('data-theme') || 'light';
  }

  function track(eventName, params) {
    if (!eventName) return;
    var merged = Object.assign(
      {
        page_type: ctx.pageType || 'other',
        site_theme: getActiveTheme(),
      },
      params || {}
    );
    if (isDebug) {
      merged.debug_mode = true;
    }
    var clean = sanitizeParams(merged);
    if (window.__njordaTrackedEvents) {
      window.__njordaTrackedEvents.push({
        event: eventName,
        params: clean,
        ts: Date.now(),
      });
    }
    window.gtag('event', eventName, clean);
  }

  window.njordaTrack = track;
  window.njordaAnalytics = {
    track: track,
    getContext: function () {
      return Object.assign({}, ctx);
    },
    isInternalTraffic: function () {
      return isInternal;
    },
    sanitizeParams: sanitizeParams,
  };

  if (!window.__njordaGaInitialized) {
    window.__njordaGaInitialized = true;
    window.gtag('js', new Date());
    var configParams = {
      send_page_view: false,
      content_group: ctx.contentGroup || 'Site',
    };
    if (isInternal) {
      configParams.traffic_type = 'internal';
    }
    if (isDebug) {
      configParams.debug_mode = true;
    }
    window.gtag('config', measurementId, configParams);
  }

  // Enriched page_view
  var pageViewParams = {
    content_group: ctx.contentGroup || 'Site',
    page_type: ctx.pageType || 'other',
    site_theme: getActiveTheme(),
  };
  if (ctx.pageType === 'blog_post') {
    pageViewParams.post_slug = ctx.post_slug;
    pageViewParams.post_title = ctx.post_title;
    pageViewParams.post_tag = ctx.post_tag;
    pageViewParams.post_tag_slug = ctx.post_tag_slug;
    pageViewParams.published_date = ctx.published_date;
    pageViewParams.word_count = ctx.word_count;
    pageViewParams.reading_time_min = ctx.reading_time_min;
  } else if (ctx.pageType === 'blog_tag') {
    pageViewParams.post_tag = ctx.tagName;
    pageViewParams.post_tag_slug = ctx.tagSlug;
  }
  track('page_view', pageViewParams);

  // Newsletter status auto-events
  if (ctx.pageType === 'newsletter_confirm' && ctx.newsletterOk === true) {
    track('newsletter_confirm', { method: 'double_opt_in' });
  } else if (ctx.pageType === 'newsletter_unsubscribe' && ctx.newsletterOk === true) {
    track('newsletter_unsubscribe', { method: 'email_link' });
  }

  // Theme toggle listener (user-initiated only)
  window.addEventListener('njorda:theme-change', function (e) {
    var detail = e && e.detail ? e.detail : null;
    if (!detail || detail.userInitiated !== true) return;
    track('theme_toggle', {
      from_theme: detail.fromTheme || 'light',
      to_theme: detail.theme || getActiveTheme(),
      site_theme: detail.theme || getActiveTheme(),
    });
  });

  // Blog post specific tracking
  if (ctx.pageType === 'blog_post' && !ctx.isPreview) {
    track('blog_post_view', {
      post_slug: ctx.post_slug,
      post_title: ctx.post_title,
      post_tag: ctx.post_tag,
      post_tag_slug: ctx.post_tag_slug,
      published_date: ctx.published_date,
      word_count: ctx.word_count,
      reading_time_min: ctx.reading_time_min,
      has_cover_image: Boolean(ctx.has_cover_image),
    });

    var activeReadSec = 0;
    var maxPercent = 0;
    var firedThresholds = { 25: false, 50: false, 75: false, 100: false };
    var readCompleteFired = false;
    var minReadSec = Math.max(8, Math.min(Math.round((ctx.reading_time_min || 1) * 15), 45));

    function checkReadComplete() {
      if (readCompleteFired) return;
      if (maxPercent >= 85 && activeReadSec >= minReadSec) {
        readCompleteFired = true;
        track('blog_read_complete', {
          post_slug: ctx.post_slug,
          post_title: ctx.post_title,
          post_tag: ctx.post_tag,
          word_count: ctx.word_count,
          reading_time_min: ctx.reading_time_min,
          active_read_sec: activeReadSec,
        });
        if (readTimer) {
          window.clearInterval(readTimer);
          readTimer = null;
        }
      }
    }

    function computeProsePercent() {
      var prose = document.querySelector('.nb-prose');
      if (!prose) return 0;
      var rect = prose.getBoundingClientRect();
      var proseTop = window.scrollY + rect.top;
      var proseHeight = prose.offsetHeight || rect.height || 0;
      var viewportH = window.innerHeight || document.documentElement.clientHeight || 0;
      if (proseHeight <= 0) return 0;
      var totalScrollable = proseHeight - viewportH;
      if (totalScrollable <= 20) {
        return rect.top < viewportH ? 100 : 0;
      }
      var scrolled = window.scrollY - proseTop;
      var pct = Math.round((scrolled / totalScrollable) * 100);
      if (pct < 0) pct = 0;
      if (pct > 100) pct = 100;
      return pct;
    }

    var scrollScheduled = false;
    function evaluateScrollProgress() {
      scrollScheduled = false;
      var pct = computeProsePercent();
      if (pct > maxPercent) {
        maxPercent = pct;
      }
      var milestones = [25, 50, 75, 100];
      for (var i = 0; i < milestones.length; i++) {
        var m = milestones[i];
        if (!firedThresholds[m] && maxPercent >= m) {
          firedThresholds[m] = true;
          track('blog_read_progress', {
            post_slug: ctx.post_slug,
            post_title: ctx.post_title,
            post_tag: ctx.post_tag,
            percent_scrolled: m,
            active_read_sec: activeReadSec,
          });
        }
      }
      checkReadComplete();
    }

    function onScrollOrResize() {
      if (scrollScheduled) return;
      scrollScheduled = true;
      window.requestAnimationFrame(evaluateScrollProgress);
    }

    window.addEventListener('scroll', onScrollOrResize, { passive: true });
    window.addEventListener('resize', onScrollOrResize, { passive: true });
    window.setTimeout(evaluateScrollProgress, 300);

    var readTimer = window.setInterval(function () {
      if (document.visibilityState === 'visible') {
        activeReadSec += 1;
        checkReadComplete();
      }
    }, 1000);

    // Giscus comments visibility & interaction
    var commentsEl = document.getElementById('comments');
    if (commentsEl && typeof window.IntersectionObserver === 'function') {
      var commentsViewed = false;
      var observer = new window.IntersectionObserver(
        function (entries) {
          for (var i = 0; i < entries.length; i++) {
            if (entries[i].isIntersecting && !commentsViewed) {
              commentsViewed = true;
              track('blog_comments_view', {
                post_slug: ctx.post_slug,
                post_title: ctx.post_title,
                post_tag: ctx.post_tag,
              });
              observer.disconnect();
              break;
            }
          }
        },
        { threshold: 0.25 }
      );
      observer.observe(commentsEl);
    }

    var commentInteracted = false;
    window.addEventListener('blur', function () {
      if (commentInteracted) return;
      var active = document.activeElement;
      if (active && active.matches && active.matches('iframe.giscus-frame')) {
        commentInteracted = true;
        track('blog_comment_interact', {
          post_slug: ctx.post_slug,
          post_title: ctx.post_title,
          post_tag: ctx.post_tag,
        });
      }
    });
  }

  function extractSlugFromHref(href) {
    if (!href) return '';
    try {
      var u = new URL(href, window.location.origin);
      var parts = u.pathname.replace(/\/+$/, '').split('/');
      return parts[parts.length - 1] || '';
    } catch (_e) {
      return '';
    }
  }

  function getLinkLocation(el) {
    if (!el || !el.closest) return 'body';
    if (el.closest('nav')) return 'nav';
    if (el.closest('.quick-links')) return 'quick_links';
    if (el.closest('.nb-masthead-link')) return 'masthead';
    if (el.closest('.nb-breadcrumb')) return 'breadcrumb';
    if (el.closest('footer')) return 'footer';
    if (el.closest('.nb-prose')) return 'article_body';
    return 'body';
  }

  // Delegated click tracking
  document.addEventListener(
    'click',
    function (e) {
      var target = e.target;
      if (!target || !target.closest) return;

      // 1. Copy code button
      var copyCodeBtn = target.closest('.nb-copy-code');
      if (copyCodeBtn) {
        var wrap = copyCodeBtn.closest('.nb-code-wrap');
        var headerEl = wrap ? wrap.querySelector('.nb-code-header span, .nb-code-header') : null;
        var codeEl = wrap ? wrap.querySelector('pre code') : null;
        var lang = '';
        if (headerEl && headerEl.textContent) {
          lang = headerEl.textContent.replace(/copy|copied!?/gi, '').trim().toLowerCase();
        }
        if (!lang && codeEl && codeEl.className) {
          var m = codeEl.className.match(/language-([a-z0-9_-]+)/i);
          if (m) lang = m[1].toLowerCase();
        }
        track('code_copy', {
          post_slug: ctx.post_slug,
          post_title: ctx.post_title,
          post_tag: ctx.post_tag,
          code_language: lang || 'text',
        });
        return;
      }

      // 2. Reply & Share bar
      var replyBtn = target.closest('.nb-reply-bar a.nb-reply-btn, .nb-reply-bar button.nb-reply-btn');
      if (replyBtn) {
        var method = 'other';
        var href = replyBtn.getAttribute('href') || '';
        if (replyBtn.hasAttribute('data-copy-link')) {
          method = 'copy_link';
        } else if (href.indexOf('mailto:') === 0) {
          method = 'email';
        } else if (href.indexOf('bsky.app') !== -1) {
          method = 'bluesky';
        } else if (href.indexOf('threads.net') !== -1 || href.indexOf('threads.com') !== -1) {
          method = 'threads';
        }
        track('share', {
          method: method,
          content_type: 'blog_post',
          item_id: ctx.post_slug,
          post_slug: ctx.post_slug,
          post_title: ctx.post_title,
          post_tag: ctx.post_tag,
        });
        return;
      }

      var link = target.closest('a[href]');
      if (!link) return;

      var rawHref = link.getAttribute('href') || '';
      if (!rawHref) return;

      // 3. Footnotes
      if (rawHref.indexOf('#fn-') === 0 || link.classList.contains('nb-fn-back')) {
        track('blog_footnote_click', {
          post_slug: ctx.post_slug,
          footnote_id: rawHref.replace(/^#/, ''),
          nav_type: link.classList.contains('nb-fn-back') ? 'back' : 'ref',
        });
        return;
      }

      // 4. Related & Adjacent post navigation
      var adjLink = link.closest('.nb-adjacent-card--prev, .nb-adjacent-card--next, .nb-related-card');
      if (adjLink) {
        var navType = adjLink.classList.contains('nb-adjacent-card--prev')
          ? 'prev'
          : adjLink.classList.contains('nb-adjacent-card--next')
            ? 'next'
            : 'related';
        var titleNode = adjLink.querySelector('.nb-adjacent-title, .nb-related-title');
        track('blog_related_click', {
          post_slug: ctx.post_slug,
          link_url: rawHref,
          link_text: titleNode ? titleNode.textContent : link.textContent,
          nav_type: navType,
        });
        return;
      }

      // 5. Tag filter pills/tabs
      if (
        link.classList.contains('nb-tag-tab') ||
        link.classList.contains('nb-category-pill') ||
        link.closest('.nb-breadcrumb a[href^="/blog/tag/"]')
      ) {
        var tagSlug = extractSlugFromHref(rawHref);
        if (rawHref === '/blog' || rawHref === '/blog/') {
          tagSlug = 'all';
        }
        track('blog_tag_filter', {
          post_tag: link.textContent,
          post_tag_slug: tagSlug,
          action_location: link.classList.contains('nb-tag-tab')
            ? 'tag_tabs'
            : link.closest('.nb-breadcrumb')
              ? 'breadcrumb'
              : 'post_card',
        });
        return;
      }

      // 6. Blog post clicks (index list or homepage recent posts)
      if (
        link.closest('#blogPostList .nb-post-title') ||
        link.classList.contains('nb-post-thumb-link') ||
        link.classList.contains('recent-post-title')
      ) {
        var isRecent = link.classList.contains('recent-post-title');
        var postSlug = link.getAttribute('data-post-slug') || extractSlugFromHref(rawHref);
        var postTag = link.getAttribute('data-post-tag') || '';
        var posAttr = link.getAttribute('data-position');
        var position = posAttr ? parseInt(posAttr, 10) : undefined;
        var card = link.closest('[data-post-card], .recent-post-item');
        if (!postTag && card) {
          var pill = card.querySelector('.nb-category-pill, .recent-post-tag');
          if (pill) postTag = pill.textContent;
        }
        if (!position && card && card.parentElement) {
          var siblings = Array.prototype.slice.call(card.parentElement.children);
          var idx = siblings.indexOf(card);
          if (idx >= 0) position = idx + 1;
        }
        var postTitle = link.textContent;
        if (link.classList.contains('nb-post-thumb-link') && card) {
          var titleA = card.querySelector('.nb-post-title a');
          if (titleA) postTitle = titleA.textContent;
        }
        var actionLoc = isRecent
          ? 'home_recent'
          : ctx.pageType === 'blog_tag'
            ? 'blog_tag'
            : ctx.pageType === 'blog_archive'
              ? 'blog_archive'
              : 'blog_index';
        track('blog_post_click', {
          post_slug: postSlug,
          post_title: postTitle,
          post_tag: postTag,
          position: position,
          action_location: actionLoc,
        });
        return;
      }

      // 7. RSS link clicks
      if (rawHref === '/blog/rss.xml' || rawHref.endsWith('/blog/rss.xml')) {
        var rssLoc = link.closest('.nb-subscribe-card')
          ? 'subscribe_card'
          : link.closest('footer')
            ? 'footer'
            : link.closest('.nb-blog-header, .nb-masthead')
              ? 'blog_header'
              : 'other';
        track('rss_click', { action_location: rssLoc });
        return;
      }

      // 8. Outbound clicks vs internal nav clicks
      var parsedUrl = null;
      try {
        parsedUrl = new URL(link.href, window.location.href);
      } catch (_e) {
        parsedUrl = null;
      }
      if (!parsedUrl) return;

      if (
        (parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:') &&
        parsedUrl.origin !== window.location.origin
      ) {
        track('outbound_click', {
          link_url: parsedUrl.href,
          link_domain: parsedUrl.hostname,
          link_text: link.textContent,
          link_location: getLinkLocation(link),
          post_slug: ctx.post_slug,
        });
        return;
      }

      if (
        !link.classList.contains('footer-admin-link') &&
        parsedUrl.pathname.indexOf('/blog/admin') !== 0 &&
        (link.closest('nav') ||
          link.closest('.quick-links') ||
          link.closest('.nb-masthead-link') ||
          link.closest('.nb-breadcrumb') ||
          link.closest('footer'))
      ) {
        track('nav_click', {
          link_text: link.textContent,
          link_url: parsedUrl.pathname,
          link_location: getLinkLocation(link),
        });
      }
    },
    true
  );
})();
