/*
 * Google tag (gtag.js) for grab-all-files.app
 *
 * SETUP — GA_MEASUREMENT_ID below is the ID gtag.js is loaded and configured
 *         with: a GA4 Measurement ID ("G-XXXXXXXXXX") or a Google tag ID ("GT-...").
 *         While GA_MEASUREMENT_ID is left as the placeholder string this file
 *         short-circuits and no requests are made.
 *
 * Production guard:
 *   - Sends hits only on grab-all-files.app (prevents localhost / test runs
 *     from polluting production GA4). Append ?ga_debug=1 to enable DebugView
 *     explicitly in non-production environments.
 *
 * Consent Mode v2 defaults (set BEFORE the GA library loads):
 *   - EU/EEA + UK + CH visitors → analytics/ads denied by default. GA still
 *     receives cookieless "consent ping" hits so aggregate reporting works
 *     without writing identifiers. No banner is shown and consent update is
 *     never called, so wait_for_update is omitted to avoid a 500ms delay.
 *   - Everywhere else → analytics granted, ads denied (we don't run ads).
 *   - ads_data_redaction=true and url_passthrough=false are set explicitly.
 *   - GA4 discards IP addresses automatically by design (no anonymize_ip needed).
 */
(function () {
  /*
   * Load the Google tag by its own ID (GT-KVJKKX2V). Its destination is
   * G-JT57WKZNTP, the "Grab All Files" GA4 property (537272134).
   * G-JT57WKZNTP itself returned 404 from gtag/js when requested directly
   * (checked 2026-11-14), so it cannot be used as the loader ID.
   * Do not go back to G-QGGRXL6CX0: that was a second destination of the
   * same tag (property 537299395) and made every hit count twice. Its data
   * stream was deleted on 2026-11-14.
   */
  var GA_MEASUREMENT_ID = 'GT-KVJKKX2V';
  var PROD_HOST = 'grab-all-files.app';
  var PURCHASE_SRC_KEY = 'gaf-purchase-src';
  var PURCHASE_SRC_RE = /^(ext_cap|ext_divider|ext_buy|ext_overlay|ext_tab|site)$/;

  function sanitizePurchaseSrc(src, fallback) {
    return (typeof src === 'string' && PURCHASE_SRC_RE.test(src)) ? src : fallback;
  }

  function getPageLang() {
    var raw = (document.documentElement && document.documentElement.lang) || 'en';
    return String(raw).toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'en';
  }

  function getPlacement(el) {
    try {
      if (el.closest('header, .topbar, nav')) return 'header';
      if (el.closest('#pricing, .plan-grid, .pricing')) return 'pricing';
      if (el.closest('.hero, #hero')) return 'hero';
      if (el.closest('.final-cta, .cta-band, .cta-card, #cta')) return 'bottom_cta';
      if (el.closest('#faq')) return 'faq';
      if (el.closest('footer')) return 'footer';
    } catch (_) {}
    var p = window.location.pathname || '/';
    if (/\/security\.html$/i.test(p)) return 'security';
    if (/\/use-cases\//i.test(p)) return 'use_case';
    if (/\/uninstall\//i.test(p)) return 'uninstall';
    return 'body';
  }

  var debugMode = false;
  try {
    debugMode = /(?:^|[?&])ga_debug=1(?:&|$)/.test(window.location.search || '');
  } catch (_) {}

  var isEnabled = Boolean(
    GA_MEASUREMENT_ID &&
    GA_MEASUREMENT_ID !== 'G-XXXXXXXXXX' &&
    (window.location.hostname === PROD_HOST || debugMode)
  );

  // Always expose a safe API so page scripts work on localhost / offline too.
  if (!isEnabled) {
    window.gafAnalytics = {
      isEnabled: false,
      trackBeginCheckout: function (src) {
        try {
          sessionStorage.setItem(PURCHASE_SRC_KEY, sanitizePurchaseSrc(src, 'site'));
        } catch (_) {}
      },
      trackPurchase: function () {},
      trackEvent: function () {}
    };
    return;
  }

  var EU_REGIONS = [
    'AT','BE','BG','HR','CY','CZ','DK','EE','FI','FR','DE','GR','HU',
    'IE','IT','LV','LT','LU','MT','NL','PL','PT','RO','SK','SI','ES','SE',
    'IS','LI','NO','GB','CH'
  ];

  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  window.gtag = window.gtag || gtag;

  gtag('consent', 'default', {
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    analytics_storage: 'denied',
    region: EU_REGIONS
  });
  gtag('consent', 'default', {
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    analytics_storage: 'granted'
  });

  gtag('set', 'ads_data_redaction', true);
  gtag('set', 'url_passthrough', false);

  gtag('js', new Date());
  var cfg = {
    allow_ad_personalization_signals: false
  };
  if (debugMode) cfg.debug_mode = true;
  // The uninstall survey's address carries the extension version, language,
  // days since install and plan for the survey itself; GA only gets the bare path.
  try {
    if (/\/uninstall\//i.test(window.location.pathname || '')) {
      cfg.page_location = window.location.origin + window.location.pathname;
    }
  } catch (_) {}
  gtag('config', GA_MEASUREMENT_ID, cfg);

  var s = document.createElement('script');
  s.async = true;
  s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(GA_MEASUREMENT_ID);
  document.head.appendChild(s);

  function sendEvent(name, params) {
    if (!window.gtag || typeof name !== 'string' || !/^[a-z][a-z0-9_]{0,39}$/.test(name)) return;
    var out = {};
    if (params && typeof params === 'object') {
      var keys = Object.keys(params);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        if (params[k] !== undefined && params[k] !== null && params[k] !== '') {
          out[k] = params[k];
        }
      }
    }
    if (!out.page_lang) out.page_lang = getPageLang();
    window.gtag('event', name, out);
  }

  // Delegated click tracking for store CTAs, purchase CTAs, and sample links.
  // Captures only closed-vocabulary metadata (no PII, no query strings).
  document.addEventListener('click', function (e) {
    try {
      var target = e.target;
      if (!target || typeof target.closest !== 'function') return;
      var a = target.closest('a[href]');
      if (!a) return;
      var url = new URL(a.href, window.location.href);
      var host = url.hostname.toLowerCase();
      var pagePath = window.location.pathname || '/';
      var pageLang = getPageLang();

      var store = host === 'chromewebstore.google.com' ? 'chrome'
        : host === 'microsoftedge.microsoft.com' ? 'edge'
        : host === 'addons.mozilla.org' ? 'firefox'
        : null;
      if (store) {
        sendEvent('store_cta_click', {
          store: store,
          placement: getPlacement(a),
          page_lang: pageLang,
          page_path: pagePath,
          transport_type: 'beacon'
        });
        return;
      }

      if (host === window.location.hostname.toLowerCase()) {
        var destPath = url.pathname || '';
        if (/^\/purchase(?:\/|$)/i.test(destPath) && !/^\/purchase(?:\/|$)/i.test(pagePath)) {
          sendEvent('purchase_cta_click', {
            placement: getPlacement(a),
            page_lang: pageLang,
            page_path: pagePath,
            transport_type: 'beacon'
          });
          return;
        }
        var sampleMatch = destPath.match(/^\/samples\/[a-z_-]+\/([a-z0-9-]+)(?:\/|$)/i);
        if (sampleMatch && !/^\/samples\//i.test(pagePath)) {
          sendEvent('sample_click', {
            sample_id: sampleMatch[1].toLowerCase(),
            placement: getPlacement(a),
            page_lang: pageLang,
            page_path: pagePath,
            transport_type: 'beacon'
          });
        }
      }
    } catch (_) {}
  }, { passive: true });

  window.gafAnalytics = {
    isEnabled: true,

    /*
     * Fire on /purchase/ right before redirecting to Stripe Checkout.
     * Persists closed-vocabulary purchase_src in sessionStorage so the
     * subsequent purchase event on /purchase/success.html retains it.
     */
    trackBeginCheckout: function (src, lang) {
      var safeSrc = sanitizePurchaseSrc(src, 'site');
      try { sessionStorage.setItem(PURCHASE_SRC_KEY, safeSrc); } catch (_) {}
      sendEvent('begin_checkout', {
        value: 19.99,
        currency: 'USD',
        purchase_src: safeSrc,
        page_lang: (typeof lang === 'string' && lang) ? lang.toLowerCase().replace('_', '-') : getPageLang(),
        transport_type: 'beacon',
        items: [{
          item_id: 'gaf_lifetime',
          item_name: 'Grab All Files Lifetime License',
          price: 19.99,
          quantity: 1
        }]
      });
    },

    /*
     * Fire on /purchase/success.html ONLY after the backend verifies the
     * Stripe Checkout session (status === 'ready'). sessionHash is a one-way
     * SHA-256 prefix so the raw session_id credential never reaches GA4.
     */
    trackPurchase: function (sessionHash, opts) {
      opts = opts || {};
      var storedSrc = null;
      try {
        storedSrc = sessionStorage.getItem(PURCHASE_SRC_KEY);
        sessionStorage.removeItem(PURCHASE_SRC_KEY);
      } catch (_) {}
      var safeSrc = sanitizePurchaseSrc(opts.src || storedSrc, 'unknown');
      var val = (typeof opts.value === 'number' && isFinite(opts.value) && opts.value > 0) ? opts.value : 19.99;
      var cur = (typeof opts.currency === 'string' && /^[A-Z]{3}$/.test(opts.currency)) ? opts.currency : 'USD';
      sendEvent('purchase', {
        transaction_id: sessionHash || ('no-session-' + Date.now()),
        value: val,
        currency: cur,
        purchase_src: safeSrc,
        page_lang: getPageLang(),
        transport_type: 'beacon',
        items: [{
          item_id: 'gaf_lifetime',
          item_name: 'Grab All Files Lifetime License',
          price: val,
          quantity: 1
        }]
      });
    },

    trackEvent: sendEvent
  };
})();
