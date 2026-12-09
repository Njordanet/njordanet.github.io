/**
 * blog-client.js — Client interactivity for Njorda's Notebook (/blog)
 */
(function () {
  var initializedGlobal = false;
  var initialGiscusSynced = false;

  function getActiveTheme() {
    var attr = document.documentElement.getAttribute('data-theme');
    if (attr === 'dark' || attr === 'light') return attr;
    try {
      var saved = localStorage.getItem('njorda_theme');
      if (saved === 'dark' || saved === 'light') return saved;
    } catch (e) {}
    return 'light';
  }

  function sendGiscusTheme(theme) {
    var iframe = document.querySelector('iframe.giscus-frame');
    if (!iframe || !iframe.contentWindow) return;
    var giscusTheme = theme === 'dark' ? 'dark' : 'light';
    iframe.contentWindow.postMessage(
      { giscus: { setConfig: { theme: giscusTheme } } },
      'https://giscus.app'
    );
  }

  function copyToClipboard(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) resolve();
        else reject(new Error('Copy failed'));
      } catch (err) {
        reject(err);
      }
    });
  }

  function initSearch() {
    var input = document.getElementById('blogSearchInput');
    var list = document.getElementById('blogPostList');
    if (!input || !list || input.dataset.nbBound === '1') return;
    input.dataset.nbBound = '1';

    var emptyEl = document.getElementById('blogEmptyFilter');
    var countEl = document.getElementById('blogVisibleCount');
    var form = input.closest('form');
    var cards = Array.prototype.slice.call(list.querySelectorAll('[data-post-card]'));
    var searchTimer = null;
    var lastTrackedQuery = '';

    function trackSearchNow(visibleCount) {
      var q = (input.value || '').trim();
      if (q.length < 2 || q === lastTrackedQuery) return;
      lastTrackedQuery = q;
      if (typeof window.njordaTrack === 'function') {
        window.njordaTrack('search', {
          search_term: q,
          results_count: visibleCount,
        });
      }
    }

    function applyFilter(immediateTrack) {
      var raw = (input.value || '').trim().toLowerCase();
      var terms = raw ? raw.split(/\s+/).filter(Boolean) : [];
      var visible = 0;

      cards.forEach(function (card) {
        var haystack = (card.getAttribute('data-search') || card.textContent || '').toLowerCase();
        var matches = terms.every(function (term) {
          return haystack.indexOf(term) !== -1;
        });
        card.hidden = !matches;
        card.style.display = matches ? '' : 'none';
        if (matches) visible++;
      });

      if (emptyEl) {
        emptyEl.hidden = !(cards.length > 0 && visible === 0);
      }
      if (countEl) {
        countEl.textContent = String(visible);
      }

      if (searchTimer) {
        window.clearTimeout(searchTimer);
        searchTimer = null;
      }
      if (immediateTrack) {
        trackSearchNow(visible);
      } else if ((input.value || '').trim().length >= 2) {
        searchTimer = window.setTimeout(function () {
          trackSearchNow(visible);
        }, 750);
      }
    }

    input.addEventListener('input', function () {
      applyFilter(false);
    });
    input.addEventListener('search', function () {
      applyFilter(true);
    });

    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        applyFilter(true);
      });
    }

    if (input.value && input.value.trim()) {
      applyFilter(true);
    }
  }

  function hydrateInlineSubscribeWidgets() {
    var widgets = document.querySelectorAll('[data-subscribe-widget]');
    widgets.forEach(function (widget) {
      if (widget.querySelector('form[data-subscribe-form]')) return;

      var form = document.createElement('form');
      form.className = 'nb-subscribe-form';
      form.setAttribute('data-subscribe-form', '');

      var input = document.createElement('input');
      input.type = 'email';
      input.name = 'email';
      input.required = true;
      input.placeholder = 'you@example.com';
      input.setAttribute('aria-label', 'Email address');
      input.className = 'nb-subscribe-input';

      var btn = document.createElement('button');
      btn.type = 'submit';
      btn.className = 'nb-subscribe-btn';
      btn.textContent = 'Subscribe';

      var status = document.createElement('div');
      status.className = 'nb-subscribe-status';
      status.setAttribute('aria-live', 'polite');

      form.appendChild(input);
      form.appendChild(btn);
      widget.appendChild(form);
      widget.appendChild(status);
    });
  }

  function initSubscribeForms() {
    hydrateInlineSubscribeWidgets();

    var forms = document.querySelectorAll('form[data-subscribe-form]');
    forms.forEach(function (form) {
      if (form.dataset.nbBound === '1') return;
      form.dataset.nbBound = '1';

      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var emailInput = form.querySelector('input[type="email"]');
        var submitBtn = form.querySelector('button[type="submit"]');
        var container = form.closest('.nb-inline-subscribe, .nb-subscribe-card, .box-body') || form.parentElement;
        var statusEl = container ? container.querySelector('.nb-subscribe-status') : null;

        var email = emailInput ? emailInput.value.trim() : '';
        if (!email) return;

        var actionLocation = form.closest('.nb-inline-subscribe')
          ? 'inline'
          : document.querySelector('.nb-article')
            ? 'post_footer'
            : 'blog_index';
        var analyticsCtx =
          window.njordaAnalytics && typeof window.njordaAnalytics.getContext === 'function'
            ? window.njordaAnalytics.getContext()
            : null;
        var postSlug = analyticsCtx && analyticsCtx.post_slug ? analyticsCtx.post_slug : undefined;

        if (typeof window.njordaTrack === 'function') {
          window.njordaTrack('newsletter_subscribe_submit', {
            action_location: actionLocation,
            post_slug: postSlug,
          });
        }

        var originalBtnText = submitBtn ? submitBtn.textContent : 'Subscribe';
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.textContent = 'Subscribing…';
        }
        if (statusEl) {
          statusEl.className = 'nb-subscribe-status is-loading';
          statusEl.textContent = 'Sending confirmation link…';
        }

        fetch('/api/newsletter/subscribe', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({ email: email }),
        })
          .then(function (res) {
            return res
              .json()
              .catch(function () {
                return {};
              })
              .then(function (data) {
                return { ok: res.ok, status: res.status, data: data };
              });
          })
          .then(function (result) {
            if (!result.ok) {
              throw new Error(
                (result.data && (result.data.error || result.data.message)) ||
                  'Could not subscribe right now. Please try again.'
              );
            }
            if (typeof window.njordaTrack === 'function') {
              window.njordaTrack('sign_up', {
                method: 'newsletter',
                status: (result.data && result.data.status) || 'pending',
                action_location: actionLocation,
                post_slug: postSlug,
              });
            }
            if (statusEl) {
              statusEl.className = 'nb-subscribe-status is-success';
              statusEl.textContent =
                (result.data && result.data.message) ||
                'Check your email to confirm your subscription.';
            }
            if (emailInput) emailInput.value = '';
          })
          .catch(function (err) {
            if (typeof window.njordaTrack === 'function') {
              window.njordaTrack('newsletter_subscribe_error', {
                action_location: actionLocation,
                error_type: err && err.message ? err.message : 'subscription_failed',
                post_slug: postSlug,
              });
            }
            if (statusEl) {
              statusEl.className = 'nb-subscribe-status is-error';
              statusEl.textContent = err && err.message ? err.message : 'Subscription failed.';
            }
          })
          .finally(function () {
            if (submitBtn) {
              submitBtn.disabled = false;
              submitBtn.textContent = originalBtnText;
            }
          });
      });
    });
  }

  function initPostLightbox() {
    var imgs = Array.prototype.slice.call(document.querySelectorAll('.nb-prose img, .nb-gallery img'));
    imgs = imgs.filter(function (img) {
      if (img.closest('.nb-inline-subscribe')) return false;
      var anchor = img.closest('a');
      if (anchor) {
        var href = anchor.getAttribute('href') || '';
        if (!/\.(?:png|jpe?g|webp|gif|avif)(?:[?#].*)?$/i.test(href)) {
          return false;
        }
      }
      return Boolean(img.getAttribute('src'));
    });

    if (!imgs.length) return;

    var modal = document.getElementById('nbLightbox');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'nbLightbox';
      modal.className = 'lightbox-modal';
      modal.setAttribute('aria-hidden', 'true');
      modal.innerHTML =
        '<div class="lightbox-content" role="dialog" aria-modal="true" aria-label="Image viewer">' +
        '  <button type="button" class="lightbox-close" id="nbLightboxClose" title="Close (Esc)" aria-label="Close">&times;</button>' +
        '  <button type="button" class="lightbox-nav-btn lightbox-prev" id="nbLightboxPrev" title="Previous image" aria-label="Previous image">&lsaquo;</button>' +
        '  <button type="button" class="lightbox-nav-btn lightbox-next" id="nbLightboxNext" title="Next image" aria-label="Next image">&rsaquo;</button>' +
        '  <div class="lightbox-image-wrap"><img id="nbLightboxImg" src="" alt=""></div>' +
        '  <div class="lightbox-info nb-lightbox-info">' +
        '    <span class="lightbox-location" id="nbLightboxCaption"></span>' +
        '    <span class="nb-lightbox-counter" id="nbLightboxCounter"></span>' +
        '  </div>' +
        '</div>';
      document.body.appendChild(modal);
    }

    var lbImg = document.getElementById('nbLightboxImg');
    var lbCaption = document.getElementById('nbLightboxCaption');
    var lbCounter = document.getElementById('nbLightboxCounter');
    var closeBtn = document.getElementById('nbLightboxClose');
    var prevBtn = document.getElementById('nbLightboxPrev');
    var nextBtn = document.getElementById('nbLightboxNext');
    var currentIndex = -1;

    function getCaption(img) {
      var figure = img.closest('figure');
      if (figure) {
        var cap = figure.querySelector('figcaption');
        if (cap && cap.textContent.trim()) return cap.textContent.trim();
      }
      return (img.getAttribute('alt') || '').trim();
    }

    function openAt(idx, trigger) {
      if (idx < 0 || idx >= imgs.length) return;
      currentIndex = idx;
      var target = imgs[idx];
      lbImg.src = target.currentSrc || target.getAttribute('src') || '';
      lbImg.alt = target.getAttribute('alt') || '';
      lbCaption.textContent = getCaption(target);
      lbCounter.textContent = imgs.length > 1 ? idx + 1 + ' / ' + imgs.length : '';

      var showNav = imgs.length > 1;
      prevBtn.style.display = showNav ? 'flex' : 'none';
      nextBtn.style.display = showNav ? 'flex' : 'none';

      modal.classList.add('active');
      modal.setAttribute('aria-hidden', 'false');
      document.body.style.overflow = 'hidden';

      if (typeof window.njordaTrack === 'function') {
        var analyticsCtx =
          window.njordaAnalytics && typeof window.njordaAnalytics.getContext === 'function'
            ? window.njordaAnalytics.getContext()
            : null;
        window.njordaTrack('blog_image_open', {
          post_slug: analyticsCtx && analyticsCtx.post_slug ? analyticsCtx.post_slug : undefined,
          image_alt: lbImg.alt || lbCaption.textContent || 'image',
          image_index: idx + 1,
          image_count: imgs.length,
          action_location: trigger || 'click',
        });
      }
    }

    function close() {
      modal.classList.remove('active');
      modal.setAttribute('aria-hidden', 'true');
      lbImg.src = '';
      document.body.style.overflow = '';
    }

    function showPrev(trigger) {
      if (imgs.length <= 1) return;
      openAt((currentIndex - 1 + imgs.length) % imgs.length, trigger || 'prev');
    }

    function showNext(trigger) {
      if (imgs.length <= 1) return;
      openAt((currentIndex + 1) % imgs.length, trigger || 'next');
    }

    imgs.forEach(function (img, idx) {
      if (img.dataset.nbZoomBound === '1') return;
      img.dataset.nbZoomBound = '1';
      img.addEventListener('click', function (e) {
        e.preventDefault();
        openAt(idx, 'click');
      });
    });

    if (modal.dataset.nbBound !== '1') {
      modal.dataset.nbBound = '1';
      closeBtn.addEventListener('click', close);
      prevBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        showPrev('prev');
      });
      nextBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        showNext('next');
      });
      modal.addEventListener('click', function (e) {
        if (e.target === modal) close();
      });

      var touchStartX = 0;
      var touchStartY = 0;
      modal.addEventListener(
        'touchstart',
        function (e) {
          touchStartX = e.changedTouches[0].screenX;
          touchStartY = e.changedTouches[0].screenY;
        },
        { passive: true }
      );
      modal.addEventListener(
        'touchend',
        function (e) {
          var dx = e.changedTouches[0].screenX - touchStartX;
          var dy = e.changedTouches[0].screenY - touchStartY;
          if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
            if (dx < 0) showNext('swipe');
            else showPrev('swipe');
          }
        },
        { passive: true }
      );

      document.addEventListener('keydown', function (e) {
        if (!modal.classList.contains('active')) return;
        if (e.key === 'Escape') close();
        else if (e.key === 'ArrowLeft') showPrev('keyboard');
        else if (e.key === 'ArrowRight') showNext('keyboard');
      });
    }
  }

  function initDevLoginForm() {
    var form = document.getElementById('devLoginForm');
    if (!form || form.dataset.nbBound === '1') return;
    form.dataset.nbBound = '1';

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var btn = form.querySelector('button[type="submit"]');
      var errEl = document.getElementById('loginErrorBox');
      var origText = btn ? btn.textContent : 'Local Dev Preview Sign-In';
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Signing in…';
      }
      if (errEl) {
        errEl.hidden = true;
        errEl.textContent = '';
      }

      fetch(form.getAttribute('action') || '/api/auth/dev-login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      })
        .then(function (res) {
          if (!res.ok) {
            return res
              .json()
              .catch(function () {
                return {};
              })
              .then(function (data) {
                throw new Error(data.error || 'Local dev sign-in failed.');
              });
          }
          window.location.assign('/blog/admin');
        })
        .catch(function (err) {
          if (errEl) {
            errEl.hidden = false;
            errEl.textContent = err && err.message ? err.message : 'Sign-in failed.';
          }
          if (btn) {
            btn.disabled = false;
            btn.textContent = origText;
          }
        });
    });
  }

  function bindGlobalListenersOnce() {
    if (initializedGlobal) return;
    initializedGlobal = true;

    // Keyboard shortcut '/' to focus search
    document.addEventListener('keydown', function (e) {
      var searchInput = document.getElementById('blogSearchInput');
      if (!searchInput) return;

      var active = document.activeElement;
      var isEditable =
        active &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          active.tagName === 'SELECT' ||
          active.isContentEditable);

      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !isEditable) {
        e.preventDefault();
        searchInput.focus();
        searchInput.select();
      } else if (e.key === 'Escape' && active === searchInput) {
        if (searchInput.value) {
          searchInput.value = '';
          searchInput.dispatchEvent(new Event('input', { bubbles: true }));
        } else {
          searchInput.blur();
        }
      }
    });

    // Delegated click handlers for copy-code and copy-link buttons
    document.addEventListener('click', function (e) {
      var copyCodeBtn = e.target && e.target.closest ? e.target.closest('.nb-copy-code') : null;
      if (copyCodeBtn) {
        var wrap = copyCodeBtn.closest('.nb-code-wrap');
        var codeEl = wrap ? wrap.querySelector('pre code') || wrap.querySelector('pre') : null;
        if (codeEl) {
          copyToClipboard(codeEl.textContent || '')
            .then(function () {
              var prev = copyCodeBtn.textContent;
              copyCodeBtn.textContent = 'Copied!';
              copyCodeBtn.classList.add('is-copied');
              setTimeout(function () {
                copyCodeBtn.textContent = prev === 'Copied!' ? 'Copy' : prev;
                copyCodeBtn.classList.remove('is-copied');
              }, 1800);
            })
            .catch(function () {});
        }
        return;
      }

      var copyLinkBtn = e.target && e.target.closest ? e.target.closest('[data-copy-link]') : null;
      if (copyLinkBtn) {
        var targetUrl = copyLinkBtn.getAttribute('data-copy-link') || window.location.href;
        copyToClipboard(targetUrl)
          .then(function () {
            var prev = copyLinkBtn.getAttribute('data-orig-label') || copyLinkBtn.textContent;
            copyLinkBtn.setAttribute('data-orig-label', prev);
            copyLinkBtn.textContent = 'Copied link!';
            setTimeout(function () {
              copyLinkBtn.textContent = prev;
            }, 2000);
          })
          .catch(function () {});
      }
    });

    // Live Giscus theme sync
    window.addEventListener('njorda:theme-change', function (e) {
      var theme = e && e.detail && e.detail.theme ? e.detail.theme : getActiveTheme();
      sendGiscusTheme(theme);
    });

    // Sync initial theme once Giscus posts its first message
    window.addEventListener('message', function (e) {
      if (e.origin !== 'https://giscus.app') return;
      if (!e.data || typeof e.data !== 'object' || !('giscus' in e.data)) return;
      if (!initialGiscusSynced) {
        initialGiscusSynced = true;
        sendGiscusTheme(getActiveTheme());
      }
    });
  }

  function initBlogPage() {
    bindGlobalListenersOnce();
    initSearch();
    initSubscribeForms();
    initPostLightbox();
    initDevLoginForm();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initBlogPage);
  } else {
    initBlogPage();
  }

  window.addEventListener('pageshow', initBlogPage);
})();
