/*
  Contribute popup. One script for every page:
  - Next.js pages load it from app/layout.tsx.
  - Static pages (public/course/index.html, public/training-plan.html) load it with a script tag.

  The popup shows once per visitor, then stays hidden for HIDE_DAYS.
  The contact email comes from /api/contact (env NEXT_PUBLIC_CONTACT_EMAIL).
  With no email set, the popup shows the GitHub link only.
*/
(function () {
  'use strict';

  var KEY = 'orc-contribute-popup';
  var HIDE_DAYS = 30;
  var DELAY_MS = 5000;
  var REPO_URL = 'https://github.com/LaylinesSteve/open-source-ai-running-coach';
  var SKIP_PATHS = /^\/app\/admin(\/|$)/;

  if (window.__orcContribute) return;
  window.__orcContribute = true;

  if (window.top !== window.self) return;
  if (SKIP_PATHS.test(location.pathname)) return;

  function readLast() {
    try {
      return Number(localStorage.getItem(KEY)) || 0;
    } catch (e) {
      return Date.now(); // No storage: do not show the popup on every page.
    }
  }

  function remember() {
    try {
      localStorage.setItem(KEY, String(Date.now()));
    } catch (e) {
      /* Storage is blocked. */
    }
  }

  if (Date.now() - readLast() < HIDE_DAYS * 24 * 60 * 60 * 1000) return;

  function getEmail() {
    if (!window.fetch) return Promise.resolve('');
    return fetch('/api/contact', { headers: { Accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : {}; })
      .then(function (d) { return d && typeof d.email === 'string' ? d.email : ''; })
      .catch(function () { return ''; });
  }

  var CSS =
    '.orc-cp{position:fixed;z-index:2147483000;right:20px;bottom:20px;width:340px;max-width:calc(100vw - 24px);' +
    'box-sizing:border-box;background:#141414;color:#f5f5f5;border:1px solid #262626;border-top:3px solid #e85d04;' +
    'border-radius:14px;padding:18px 18px 16px;box-shadow:0 18px 50px rgba(0,0,0,.55);' +
    "font:400 14px/1.5 Inter,Syne,system-ui,-apple-system,'Segoe UI',sans-serif;text-align:left;" +
    'opacity:0;transform:translateY(12px);transition:opacity .35s ease,transform .35s ease,bottom .2s ease}' +
    '.orc-cp.orc-in{opacity:1;transform:none}' +
    '.orc-cp *{box-sizing:border-box}' +
    '.orc-cp .orc-cp-eyebrow{margin:0 0 2px;font-size:11px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:#e85d04}' +
    ".orc-cp h2{margin:0 28px 6px 0;font:400 28px/1.05 'Bebas Neue','Barlow Condensed','Arial Narrow',sans-serif;letter-spacing:.02em;color:#fff}" +
    '.orc-cp p{margin:0 0 12px;color:#c4c4c4}' +
    '.orc-cp-x{position:absolute;top:8px;right:8px;width:36px;height:36px;border:0;border-radius:8px;background:transparent;' +
    'color:#a3a3a3;font:400 22px/1 system-ui,sans-serif;cursor:pointer}' +
    '.orc-cp-x:hover{background:#262626;color:#fff}' +
    '.orc-cp-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}' +
    '.orc-cp-go{display:inline-flex;align-items:center;min-height:40px;padding:0 16px;border-radius:10px;background:#e85d04;' +
    'color:#fff;font-weight:700;text-decoration:none}' +
    '.orc-cp-go:hover{background:#ff6b1a}' +
    '.orc-cp-later{min-height:40px;padding:0 12px;border:1px solid #333;border-radius:10px;background:transparent;color:#d4d4d4;' +
    'font-family:inherit;font-size:14px;font-weight:600;line-height:1;cursor:pointer}' +
    '.orc-cp-later:hover{border-color:#525252;color:#fff}' +
    '.orc-cp .orc-cp-mail{margin:12px 0 0;font-size:13px;color:#a3a3a3}' +
    '.orc-cp-mail a{color:#e85d04;text-decoration:none;word-break:break-all}' +
    '.orc-cp-mail a:hover{text-decoration:underline}' +
    '.orc-cp a:focus-visible,.orc-cp button:focus-visible{outline:2px solid #fff;outline-offset:2px}' +
    '.orc-cp-peek{display:none;width:100%;margin:0;padding:0 40px 0 0;border:0;background:transparent;color:inherit;' +
    'font:inherit;text-align:left;cursor:pointer}' +
    ".orc-cp-peek b{display:block;font:400 21px/1.1 'Bebas Neue','Barlow Condensed','Arial Narrow',sans-serif;letter-spacing:.02em;color:#fff}" +
    '.orc-cp-peek span{display:block;font-size:12.5px;line-height:1.35;color:#a3a3a3}' +
    '.orc-cp-peek i{font-style:normal;color:#e85d04;font-weight:600}' +
    /* Phones: start as a slim bar, so the popup does not cover page controls. A tap opens the full card. */
    '@media (max-width:600px){.orc-cp{left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));width:auto;' +
    'padding:14px 14px 12px;max-height:calc(100vh - 24px);overflow:auto}.orc-cp h2{font-size:24px}' +
    '.orc-cp p{font-size:13.5px;margin-bottom:10px}.orc-cp .orc-cp-mail{margin-top:10px}' +
    '.orc-cp.orc-cp-min{padding:9px 12px 10px 14px;border-radius:12px}' +
    '.orc-cp.orc-cp-min .orc-cp-body{display:none}.orc-cp.orc-cp-min .orc-cp-peek{display:block}' +
    '.orc-cp.orc-cp-min .orc-cp-x{top:50%;transform:translateY(-50%);right:6px}}' +
    '@media (prefers-reduced-motion:reduce){.orc-cp{transition:none}}' +
    '@media print{.orc-cp{display:none}}';

  function el(tag, attrs, text) {
    var n = document.createElement(tag);
    for (var k in attrs) if (Object.prototype.hasOwnProperty.call(attrs, k)) n.setAttribute(k, attrs[k]);
    if (text) n.textContent = text;
    return n;
  }

  // Height of a fixed or sticky bar at the bottom of the screen (for example the
  // strength tracker's bar). The popup sits above it, so it does not cover its buttons.
  function bottomBarHeight(box) {
    var h = window.innerHeight;
    var w = window.innerWidth;
    var top = h;
    var xs = [16, w / 2, w - 16];
    for (var i = 0; i < xs.length; i++) {
      var list = document.elementsFromPoint ? document.elementsFromPoint(xs[i], h - 2) : [];
      var n = null;
      for (var j = 0; j < list.length; j++) {
        if (!box.contains(list[j])) { n = list[j]; break; }
      }
      while (n && n !== document.body && n !== document.documentElement) {
        var pos = getComputedStyle(n).position;
        if (pos === 'fixed' || pos === 'sticky') {
          var r = n.getBoundingClientRect();
          // Only bars in the lower part of the screen; skip full-screen overlays.
          if (r.bottom >= h - 2 && r.top > h * 0.4) top = Math.min(top, r.top);
          break;
        }
        n = n.parentElement;
      }
    }
    return Math.max(0, Math.round(h - top));
  }

  function show(email) {
    if (document.querySelector('.orc-cp')) return;

    var style = el('style', { 'data-orc-cp': '' });
    style.textContent = CSS;
    document.head.appendChild(style);

    // orc-cp-min only has an effect on phones (see the CSS): there the popup starts as a slim bar.
    var box = el('aside', {
      class: 'orc-cp orc-cp-min',
      role: 'dialog',
      'aria-modal': 'false',
      'aria-labelledby': 'orc-cp-title',
    });

    var close = el('button', { type: 'button', class: 'orc-cp-x', 'aria-label': 'Close' }, '\u00d7');
    box.appendChild(close);

    var peek = el('button', { type: 'button', class: 'orc-cp-peek', 'aria-controls': 'orc-cp-body' });
    peek.appendChild(el('b', {}, 'Want to help build this?'));
    var peekLine = el('span', {}, 'Free, useful and fun tools for runners and coaches. ');
    peekLine.appendChild(el('i', {}, 'Tell me more \u2192'));
    peek.appendChild(peekLine);
    box.appendChild(peek);

    var body = el('div', { class: 'orc-cp-body', id: 'orc-cp-body' });
    box.appendChild(body);

    body.appendChild(el('p', { class: 'orc-cp-eyebrow' }, 'Open source'));
    body.appendChild(el('h2', { id: 'orc-cp-title' }, 'Want to help build this?'));
    body.appendChild(
      el(
        'p',
        {},
        'Our tools are meant to be free, useful and fun \u2014 for runners and running coaches. ' +
          'We\u2019re looking for people to collaborate with as we build this resource for the running community.'
      )
    );

    var row = el('div', { class: 'orc-cp-row' });
    var go = el('a', { class: 'orc-cp-go', href: REPO_URL, target: '_blank', rel: 'noopener' }, 'Join us on GitHub');
    var later = el('button', { type: 'button', class: 'orc-cp-later' }, 'Maybe later');
    row.appendChild(go);
    row.appendChild(later);
    body.appendChild(row);

    if (email) {
      var mail = el('p', { class: 'orc-cp-mail' }, 'Or say hi at ');
      var subject = encodeURIComponent('I want to help with Open Running Coach');
      mail.appendChild(el('a', { href: 'mailto:' + email + '?subject=' + subject }, email));
      body.appendChild(mail);
    }

    var queued = false;
    function place() {
      queued = false;
      var base = window.innerWidth <= 600 ? 12 : 20;
      box.style.bottom = 'calc(' + (base + bottomBarHeight(box)) + 'px + env(safe-area-inset-bottom, 0px))';
    }
    function queuePlace() {
      if (queued) return;
      queued = true;
      requestAnimationFrame(place);
    }

    function dismiss() {
      remember();
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', queuePlace);
      window.removeEventListener('resize', queuePlace);
      box.classList.remove('orc-in');
      setTimeout(function () {
        if (box.parentNode) box.parentNode.removeChild(box);
        if (style.parentNode) style.parentNode.removeChild(style);
      }, 350);
    }

    function onKey(e) {
      if (e.key === 'Escape') dismiss();
    }

    peek.addEventListener('click', function () {
      box.classList.remove('orc-cp-min');
      go.focus();
    });
    close.addEventListener('click', dismiss);
    later.addEventListener('click', dismiss);
    go.addEventListener('click', remember);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', queuePlace, { passive: true });
    window.addEventListener('resize', queuePlace);

    document.body.appendChild(box);
    place();
    remember(); // Shown once: the visitor does not see it again for HIDE_DAYS.
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { box.classList.add('orc-in'); });
    });
  }

  function start() {
    setTimeout(function () {
      if (Date.now() - readLast() < HIDE_DAYS * 24 * 60 * 60 * 1000) return;
      getEmail().then(show);
    }, DELAY_MS);
  }

  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
})();
