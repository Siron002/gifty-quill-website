/* ═══════════════════════════════════════════════════════
   GIFTY QUILL — admin.js
   Owner page: make review links, approve / reject reviews, download backup.
   Sign-in: Supabase Auth (email + password). Only accounts listed in
   public.admins can see or change anything (database rules enforce it).
   ═══════════════════════════════════════════════════ */

(() => {
  'use strict';

  // Public key — safe to be in website code (database rules protect the data)
  const SUPABASE_URL = 'https://juwegqhvqkruguswoylv.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_XGViPQ_HKCLvxUwSM2mIPw_UiC1sN0Y';
  const REVIEW_URL = 'https://www.giftyquill.com/review.html?c=';
  const PHOTO_URL = `${SUPABASE_URL}/storage/v1/object/public/review-photos/`;

  const $ = (id) => document.getElementById(id);

  if (!window.supabase) {
    $('loadingView').textContent = 'Could not load the page. Please check your internet connection and reload.';
    return;
  }
  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

  let reviews = [];
  let links = [];

  /* ─── Small helpers ─────────────────────────────── */
  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    }
    node.append(...children.filter(Boolean));
    return node;
  }

  function fmtDate(iso) {
    return new Date(iso).toLocaleString('en-GB', {
      day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    });
  }

  // First letter as people see it, in any language (Tamil "கா" = one letter)
  const segmenter = window.Intl && Intl.Segmenter
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null;
  function firstLetter(text) {
    const t = (text || '').trim();
    if (segmenter) {
      for (const s of segmenter.segment(t)) return s.segment;
      return '';
    }
    return Array.from(t)[0] || '';
  }

  const stars = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);
  const thumbOf = (path) => path.replace(/\.(webp|jpg)$/, '_t.$1');
  const appError = (text) => { $('appMsg').textContent = text || ''; };

  function view(name) {
    $('loginView').hidden = name !== 'login';
    $('loadingView').hidden = name !== 'loading';
    $('appView').hidden = name !== 'app';
    $('signOutBtn').hidden = name !== 'app';
  }

  async function copy(text, btn) {
    try {
      await navigator.clipboard.writeText(text);
    } catch (_) {
      const t = el('textarea');
      t.value = text;
      document.body.append(t);
      t.select();
      document.execCommand('copy');
      t.remove();
    }
    const old = btn.textContent;
    btn.textContent = 'Copied ✓';
    setTimeout(() => { btn.textContent = old; }, 1500);
  }

  /* ─── WhatsApp ──────────────────────────────────── */
  function waMessage(name, product, url) {
    return `Hi ${name}! Thank you for choosing Gifty Quill 💛\n` +
      `We'd love to hear what you think of your ${product}. ` +
      `Please leave a quick review here (this link works once):\n${url}`;
  }

  function waLink(text, phone) {
    return `https://wa.me/${phone || ''}?text=${encodeURIComponent(text)}`;
  }

  // 0771234567 / 771234567 / +94 77 123 4567 → 94771234567
  function normalizePhone(raw) {
    let d = (raw || '').replace(/\D/g, '');
    if (!d) return '';
    if (d.startsWith('0')) d = '94' + d.slice(1);
    else if (d.length === 9) d = '94' + d;
    return d;
  }

  /* ─── Sign in / out ─────────────────────────────── */
  $('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('loginBtn');
    $('loginError').textContent = '';
    btn.disabled = true;
    const { error } = await sb.auth.signInWithPassword({
      email: $('loginEmail').value.trim(),
      password: $('loginPassword').value,
    });
    btn.disabled = false;
    $('loginPassword').value = '';
    if (error) {
      $('loginError').textContent = /invalid/i.test(error.message) ? 'Wrong email or password.' : error.message;
      return;
    }
    await enterApp();
  });

  $('signOutBtn').addEventListener('click', async () => {
    await sb.auth.signOut();
    view('login');
  });

  async function enterApp() {
    view('loading');
    const { data: isAdmin, error } = await sb.rpc('is_admin');
    if (error || isAdmin !== true) {
      await sb.auth.signOut();
      view('login');
      $('loginError').textContent = error
        ? 'Could not check your account. Please try again.'
        : 'This account is not allowed to manage reviews.';
      return;
    }
    view('app');
    await loadAll();
  }

  /* ─── Load data ─────────────────────────────────── */
  async function loadAll() {
    appError('');
    const [r, l] = await Promise.all([
      sb.from('reviews')
        .select('id, display_name, rating, body, product, avatar_path, photo_paths, status, created_at, reviewed_at, email, review_links(customer_name)')
        .order('created_at', { ascending: false }),
      sb.from('review_links')
        .select('id, code, customer_name, product, created_at, used_at')
        .order('created_at', { ascending: false }),
    ]);
    if (r.error || l.error) {
      appError('Could not load data: ' + (r.error || l.error).message);
      return;
    }
    reviews = r.data;
    links = l.data;
    renderReviews();
    renderLinks();
  }

  /* ─── Reviews ───────────────────────────────────── */
  function photoThumb(path) {
    return el('a', { href: PHOTO_URL + path, target: '_blank', rel: 'noopener noreferrer' },
      el('img', {
        src: PHOTO_URL + thumbOf(path),
        alt: 'Customer photo',
        loading: 'lazy',
        onerror: (e) => {               // no thumbnail → show the full photo
          if (!e.target.dataset.full) { e.target.dataset.full = '1'; e.target.src = PHOTO_URL + path; }
        },
      }));
  }

  function reviewCard(r) {
    const avatar = r.avatar_path
      ? el('img', { class: 'gq-avatar', src: PHOTO_URL + r.avatar_path, alt: '' })
      : el('div', { class: 'gq-avatar', text: firstLetter(r.display_name).toUpperCase() });
    const realName = r.review_links ? r.review_links.customer_name : '';

    // pending  → Approve / Reject
    // approved → Hide from website (kept in Hidden, never deleted)
    // hidden   → Show on website again
    // rejected → Approve
    const button = (text, gold, newStatus) => el('button', {
      type: 'button', class: `btn ${gold ? 'btn--gold' : 'btn--outline'} btn--sm`, text,
      onclick: (e) => setStatus(r.id, newStatus, e.currentTarget),
    });
    const actions = el('div', { class: 'gq-btn-row' });
    if (r.status === 'pending') actions.append(button('Approve', true, 'approved'), button('Reject', false, 'rejected'));
    if (r.status === 'approved') actions.append(button('Hide from website', false, 'hidden'));
    if (r.status === 'hidden') actions.append(button('Show on website again', true, 'approved'));
    if (r.status === 'rejected') actions.append(button('Approve', true, 'approved'));

    return el('article', { class: 'gq-review' },
      el('div', { class: 'gq-review__head' },
        avatar,
        el('div', null,
          el('div', { class: 'gq-name', text: r.display_name }),
          el('div', { class: 'gq-meta', text: `${r.product} · customer: ${realName} · ${fmtDate(r.created_at)}` }),
          r.email ? el('div', { class: 'gq-meta', text: `Google: ${r.email} (private)` }) : null)),
      el('div', { class: 'gq-stars', text: stars(r.rating), 'aria-label': `${r.rating} out of 5 stars` }),
      el('p', { class: 'gq-body', text: r.body }),
      r.photo_paths.length ? el('div', { class: 'gq-photos' }, ...r.photo_paths.map(photoThumb)) : null,
      actions);
  }

  function renderReviews() {
    const groups = [
      ['pending', 'listPending', 'No reviews waiting.'],
      ['approved', 'listApproved', 'No approved reviews yet.'],
      ['hidden', 'listHidden', 'No hidden reviews.'],
      ['rejected', 'listRejected', 'No rejected reviews.'],
    ];
    for (const [status, listId, emptyText] of groups) {
      const items = reviews.filter((r) => r.status === status);
      $(listId).replaceChildren(...(items.length
        ? items.map(reviewCard)
        : [el('p', { class: 'gq-empty', text: emptyText })]));
    }
    const pending = reviews.filter((r) => r.status === 'pending').length;
    $('pendingCount').textContent = pending ? String(pending) : '';
  }

  async function setStatus(id, status, btn) {
    btn.disabled = true;
    appError('');
    const reviewedAt = new Date().toISOString();
    const { data, error } = await sb.from('reviews')
      .update({ status, reviewed_at: reviewedAt })
      .eq('id', id)
      .select('id');
    if (error || !data || data.length !== 1) {
      appError('Could not update the review. ' + (error ? error.message : 'Please sign out and sign in again.'));
      btn.disabled = false;
      return;
    }
    const r = reviews.find((x) => x.id === id);
    r.status = status;
    r.reviewed_at = reviewedAt;
    renderReviews();
  }

  /* ─── Links ─────────────────────────────────────── */
  function renderLinks() {
    const rows = links.map((l) => {
      const msg = waMessage(l.customer_name, l.product, REVIEW_URL + l.code);
      const btns = el('div', { class: 'gq-btn-row' });
      if (!l.used_at) {
        btns.append(
          el('a', {
            class: 'btn btn--outline btn--sm', href: waLink(msg), target: '_blank',
            rel: 'noopener noreferrer', text: 'WhatsApp',
          }),
          el('button', {
            type: 'button', class: 'btn btn--outline btn--sm', text: 'Copy message',
            onclick: (e) => copy(msg, e.currentTarget),
          }));
      }
      return el('div', { class: 'gq-link-row' },
        el('div', null,
          el('div', { class: 'gq-name' },
            l.customer_name,
            el('span', {
              class: 'gq-badge' + (l.used_at ? ' gq-badge--used' : ''),
              text: l.used_at ? 'Reviewed' : 'Waiting',
            })),
          el('div', { class: 'gq-meta', text: `${l.product} · made ${fmtDate(l.created_at)}` })),
        btns);
    });
    $('listLinks').replaceChildren(...(rows.length
      ? rows
      : [el('p', { class: 'gq-empty', text: 'No links yet.' })]));
  }

  $('newLinkForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    appError('');
    const name = $('newName').value.trim();
    const product = $('newProduct').value.trim();
    if (!name || !product) { appError('Please fill in the customer name and product.'); return; }

    const btn = $('newLinkBtn');
    btn.disabled = true;
    const { data, error } = await sb.from('review_links')
      .insert({ customer_name: name, product })
      .select('id, code, customer_name, product, created_at, used_at')
      .single();
    btn.disabled = false;
    if (error) { appError('Could not create the link: ' + error.message); return; }

    links.unshift(data);
    renderLinks();

    const url = REVIEW_URL + data.code;
    const msg = waMessage(name, product, url);
    $('resultName').textContent = name;
    $('resultLink').value = url;
    $('resultWa').href = waLink(msg, normalizePhone($('newPhone').value));
    $('resultCopy').onclick = (ev) => copy(msg, ev.currentTarget);
    $('newResult').hidden = false;
    $('newLinkForm').reset();
  });

  /* ─── Backup ────────────────────────────────────── */
  $('backupBtn').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    appError('');
    const [r, l] = await Promise.all([
      sb.from('reviews').select('*').order('created_at'),
      sb.from('review_links').select('*').order('created_at'),
    ]);
    btn.disabled = false;
    if (r.error || l.error) {
      appError('Could not make the backup: ' + (r.error || l.error).message);
      return;
    }
    const backup = {
      exported_at: new Date().toISOString(),
      photo_base_url: PHOTO_URL,
      review_links: l.data,
      reviews: r.data,
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const a = el('a', {
      href: URL.createObjectURL(blob),
      download: `gifty-quill-reviews-backup-${new Date().toISOString().slice(0, 10)}.json`,
    });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });

  /* ─── Tabs ──────────────────────────────────────── */
  const tabs = document.querySelectorAll('.gq-tab');
  const panels = document.querySelectorAll('.gq-panel');
  tabs.forEach((tab) => tab.addEventListener('click', () => {
    const name = tab.dataset.tab;
    tabs.forEach((t) => t.setAttribute('aria-selected', String(t === tab)));
    panels.forEach((p) => { p.hidden = p.dataset.panel !== name; });
    if (name !== 'new' && name !== 'backup') loadAll();   // fresh data each time
  }));

  /* ─── Start ─────────────────────────────────────── */
  sb.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') view('login');
  });

  (async () => {
    const { data } = await sb.auth.getSession();
    if (data.session) await enterApp();
    else view('login');
  })();
})();
