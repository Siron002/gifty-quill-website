/* ═══════════════════════════════════════════════════════
   GIFTY QUILL — review.js
   Customer review page: giftyquill.com/review.html?c=<code>
   No login needed; "Continue with Google" is optional (fills name +
   picture, saves email privately). Uses the public (publishable) key only.

   Photo files in the "review-photos" bucket:
     <link_id>/avatar-<random>.<webp|jpg>      profile photo, 256×256
     <link_id>/photo-<random>.<webp|jpg>       product photo, max 1600 px
     <link_id>/photo-<random>_t.<webp|jpg>     its thumbnail, max 400 px
   Thumbnail name = photo name with "_t" before the extension.
   ═══════════════════════════════════════════════════ */

(() => {
  'use strict';

  // Public key — safe to be in website code (database rules protect the data)
  const SUPABASE_URL = 'https://juwegqhvqkruguswoylv.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_XGViPQ_HKCLvxUwSM2mIPw_UiC1sN0Y';
  const BUCKET = 'review-photos';

  // "Client ID" from Google Cloud — public, safe here. Empty = Google button hidden.
  const GOOGLE_CLIENT_ID = '1010929192680-3cunhnnuf90k9qq3hr0ori2mo8ak8vih.apps.googleusercontent.com';

  const MAX_PHOTOS = 3;
  const PHOTO = { side: 1600, bytes: 200 * 1024 };
  const THUMB = { side: 400, bytes: 60 * 1024 };
  const AVATAR = { side: 256, bytes: 60 * 1024 };

  const $ = (id) => document.getElementById(id);
  let code = (new URLSearchParams(location.search).get('c') || '').trim().toLowerCase();

  let link = null;                       // { link_id, customer_name, product }
  const chosen = { avatar: null, photos: [] };
  let preparing = 0;                     // photos still being processed
  let sending = false;
  let auth = null;                       // Google customer: { token, email, name, picture } — memory only

  function apiHeaders(extra) {
    const h = { apikey: SUPABASE_KEY, ...extra };
    if (auth) h.Authorization = `Bearer ${auth.token}`;
    return h;
  }

  /* ─── Screens ───────────────────────────────────── */
  function show(id) {
    ['stateLoading', 'stateInvalid', 'reviewForm', 'stateDone'].forEach((s) => {
      $(s).hidden = s !== id;
    });
    window.scrollTo(0, 0);
  }

  /* ─── Supabase calls (plain fetch) ──────────────── */
  async function rpc(fn, args) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: apiHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(args),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error((data && data.message) || `Request failed (${res.status})`);
    return data;
  }

  async function upload(path, blob) {
    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${path}`, {
      method: 'POST',
      headers: apiHeaders({
        'Content-Type': blob.type,
        'x-upsert': 'false',
        'cache-control': 'max-age=31536000',
      }),
      body: blob,
    });
    if (res.ok) return;
    const data = await res.json().catch(() => ({}));
    const msg = `${data.message || ''} ${data.error || ''}`;
    // Already uploaded on an earlier try (same file, same name) → fine
    if (String(data.statusCode) === '409' || /already exists|duplicate/i.test(msg)) return;
    if (/jwt/i.test(msg)) throw new Error('JWT expired');
    throw new Error('A photo could not be uploaded. Please try again, or send the review without photos.');
  }

  /* ─── Photo processing (resize + re-encode = EXIF/GPS removed) ── */
  let webpSupported = null;

  function toBlob(canvas, type, quality) {
    return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
  }

  async function outputType() {
    if (webpSupported === null) {
      const c = document.createElement('canvas');
      c.width = c.height = 2;
      const b = await toBlob(c, 'image/webp', 0.8);
      webpSupported = !!b && b.type === 'image/webp';   // iPhone Safari gives PNG → use JPEG
    }
    return webpSupported ? 'image/webp' : 'image/jpeg';
  }

  async function decode(file) {
    if (window.createImageBitmap) {
      try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (_) { /* fall back */ }
    }
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('unreadable')); };
      img.src = url;
    });
  }

  function draw(src, maxSide, square) {
    const sw = src.naturalWidth || src.width;
    const sh = src.naturalHeight || src.height;
    let sx = 0, sy = 0, cw = sw, ch = sh;
    if (square) {
      const s = Math.min(sw, sh);
      sx = (sw - s) / 2; sy = (sh - s) / 2; cw = ch = s;
    }
    const scale = Math.min(1, maxSide / Math.max(cw, ch));
    const w = Math.max(1, Math.round(cw * scale));
    const h = Math.max(1, Math.round(ch * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';          // JPEG has no transparency
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, sx, sy, cw, ch, 0, 0, w, h);
    return canvas;
  }

  async function encode(src, { side, bytes }, square) {
    const type = await outputType();
    for (let s = side; s >= 160; s = Math.round(s * 0.75)) {
      const canvas = draw(src, s, square);
      for (const q of [0.82, 0.72, 0.62, 0.52, 0.42]) {
        const blob = await toBlob(canvas, type, q);
        if (blob && blob.size <= bytes) return blob;
      }
    }
    throw new Error('too big');
  }

  function randomId() {
    const a = new Uint8Array(6);
    crypto.getRandomValues(a);
    return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
  }

  async function prepare(file, kind) {
    const src = await decode(file);
    try {
      const ext = (await outputType()) === 'image/webp' ? 'webp' : 'jpg';
      const id = randomId();
      if (kind === 'avatar') {
        const full = await encode(src, AVATAR, true);
        return { name: `avatar-${id}.${ext}`, full, url: URL.createObjectURL(full) };
      }
      const full = await encode(src, PHOTO, false);
      const thumb = await encode(src, THUMB, false);
      return { name: `photo-${id}.${ext}`, thumbName: `photo-${id}_t.${ext}`, full, thumb, url: URL.createObjectURL(thumb) };
    } finally {
      if (src.close) src.close();
    }
  }

  /* ─── Photo pickers ─────────────────────────────── */
  function preview(item, round, onRemove) {
    const box = document.createElement('div');
    box.className = 'rv-preview' + (round ? ' rv-preview--round' : '');
    const img = document.createElement('img');
    img.src = item.url;
    img.alt = 'Chosen photo';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'rv-remove';
    btn.setAttribute('aria-label', 'Remove photo');
    btn.textContent = '×';
    btn.addEventListener('click', onRemove);
    box.append(img, btn);
    return box;
  }

  function renderPhotos() {
    const avatarBox = $('avatarPreview');
    avatarBox.replaceChildren();
    if (chosen.avatar) {
      avatarBox.append(preview(chosen.avatar, true, () => {
        URL.revokeObjectURL(chosen.avatar.url);
        chosen.avatar = null;
        renderPhotos();
      }));
    }
    const photosBox = $('photosPreview');
    photosBox.replaceChildren();
    chosen.photos.forEach((p, i) => {
      photosBox.append(preview(p, false, () => {
        URL.revokeObjectURL(p.url);
        chosen.photos.splice(i, 1);
        renderPhotos();
      }));
    });
    $('photosPick').hidden = chosen.photos.length >= MAX_PHOTOS;
    updateSubmit();
  }

  function setError(text) { $('formError').textContent = text || ''; }

  function updateSubmit() {
    const btn = $('submitBtn');
    btn.disabled = sending || preparing > 0;
    btn.textContent = sending ? 'Sending…' : preparing > 0 ? 'Preparing photos…' : 'Send Review';
  }

  const PHOTO_ERROR = 'This photo could not be used. Please choose a different photo (JPG or PNG works best).';

  $('avatarInput').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    preparing++; updateSubmit();
    try {
      const item = await prepare(file, 'avatar');
      if (chosen.avatar) URL.revokeObjectURL(chosen.avatar.url);
      chosen.avatar = item;
    } catch (_) {
      setError(PHOTO_ERROR);
    } finally {
      preparing--; renderPhotos();
    }
  });

  $('photosInput').addEventListener('change', async (e) => {
    const files = Array.from(e.target.files);
    e.target.value = '';
    if (!files.length) return;
    setError('');
    const room = MAX_PHOTOS - chosen.photos.length;
    if (files.length > room) setError(`You can add up to ${MAX_PHOTOS} photos. Only the first ${room} were added.`);
    for (const file of files.slice(0, room)) {
      preparing++; updateSubmit();
      try {
        const item = await prepare(file, 'photo');
        if (chosen.photos.length < MAX_PHOTOS) chosen.photos.push(item);
      } catch (_) {
        setError(PHOTO_ERROR);
      } finally {
        preparing--; renderPhotos();
      }
    }
  });

  /* ─── Continue with Google (optional) ───────────
     Our own button, always in English (Google's ready-made button follows
     each browser's Google language). Clicking goes to Google's sign-in page,
     which returns to review.html with an ID token — Google shows
     giftyquill.com, never the Supabase address. The token is swapped for a
     Supabase session that lives only in this page's memory and is ended
     after the review is sent. */
  const GOOGLE_TRIP = 'gq_google';       // sessionStorage key while away at Google
  let googleName = '';

  async function sha256Hex(text) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
  }

  function jwtPayload(token) {
    let b64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    b64 += '='.repeat((4 - (b64.length % 4)) % 4);
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))));
  }

  function googleAvailable() {
    try {
      return !!(GOOGLE_CLIENT_ID && window.crypto && crypto.subtle && window.sessionStorage);
    } catch (_) {
      return false;
    }
  }

  async function goToGoogle() {
    setError('');
    const rating = document.querySelector('input[name="rating"]:checked');
    const trip = {
      state: randomId() + randomId(),
      nonce: randomId() + randomId() + randomId(),
      code,
      draft: { rating: rating ? rating.value : '', body: $('body').value, name: $('displayName').value },
      hadPhotos: chosen.photos.length > 0 || !!(chosen.avatar && !chosen.avatar.fromGoogle),
    };
    try {
      sessionStorage.setItem(GOOGLE_TRIP, JSON.stringify(trip));
    } catch (_) {
      setError('Google sign-in is not available in this browser. You can still send your review without signing in.');
      return;
    }
    const params = new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID,
      redirect_uri: location.origin + location.pathname,
      response_type: 'id_token',
      scope: 'openid email profile',
      nonce: await sha256Hex(trip.nonce),
      state: trip.state,
      prompt: 'select_account',
      hl: 'en',
    });
    location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + params);
  }

  // Back from Google? (review.html#id_token=…&state=…  or  #error=…)
  function takeGoogleReturn() {
    const h = new URLSearchParams(location.hash.slice(1));
    if (!h.get('id_token') && !h.get('error')) return null;
    let trip = null;
    try { trip = JSON.parse(sessionStorage.getItem(GOOGLE_TRIP) || 'null'); } catch (_) { /* none */ }
    try { sessionStorage.removeItem(GOOGLE_TRIP); } catch (_) { /* ignore */ }
    // Take the token out of the address bar and history straight away
    history.replaceState(null, '', location.pathname + (trip && trip.code ? `?c=${trip.code}` : location.search));
    if (!trip || h.get('state') !== trip.state) return { trip, failed: true };
    return { trip, idToken: h.get('id_token'), cancelled: h.get('error') === 'access_denied', failed: !h.get('id_token') && h.get('error') !== 'access_denied' };
  }

  function restoreDraft(trip) {
    const d = trip && trip.draft;
    if (!d) return;
    if (/^[1-5]$/.test(d.rating)) $(`star${d.rating}`).checked = true;
    if (d.body) { $('body').value = d.body; $('bodyCount').textContent = d.body.length; }
    if (d.name) $('displayName').value = d.name;
    updateNamePreview();
  }

  async function signInWithGoogleToken(idToken, rawNonce) {
    setError('');
    try {
      const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=id_token`, {
        method: 'POST',
        headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: 'google', id_token: idToken, nonce: rawNonce }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.access_token) throw new Error('sign-in failed');
      const g = jwtPayload(idToken);
      auth = {
        token: data.access_token,
        email: (data.user && data.user.email) || g.email || '',
        name: (g.name || '').trim().slice(0, 40),
        picture: g.picture || '',
      };
    } catch (_) {
      setError('Google sign-in did not work. You can still send your review without signing in.');
      return;
    }

    $('signedInEmail').textContent = auth.email;
    $('signinBox').hidden = true;
    $('signedInBox').hidden = false;

    if (!$('displayName').value.trim() && auth.name) {
      $('displayName').value = auth.name;
      googleName = auth.name;
      updateNamePreview();
    }

    if (!chosen.avatar && auth.picture) {
      preparing++; updateSubmit();
      try {
        const url = auth.picture.replace(/=s\d+(-c)?$/, '=s256-c');   // bigger picture
        const blob = await (await fetch(url)).blob();
        const item = await prepare(new File([blob], 'google', { type: blob.type }), 'avatar');
        item.fromGoogle = true;
        if (!chosen.avatar) chosen.avatar = item;
        else URL.revokeObjectURL(item.url);
      } catch (_) {
        // No picture — the customer can still choose one
      } finally {
        preparing--; renderPhotos();
      }
    }
  }

  function endGoogleSession() {
    if (!auth) return;
    const token = auth.token;
    auth = null;
    fetch(`${SUPABASE_URL}/auth/v1/logout`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` },
    }).catch(() => {});
  }

  $('googleBtn').addEventListener('click', goToGoogle);

  $('googleSignOut').addEventListener('click', () => {
    endGoogleSession();
    if (chosen.avatar && chosen.avatar.fromGoogle) {
      URL.revokeObjectURL(chosen.avatar.url);
      chosen.avatar = null;
    }
    if (googleName && $('displayName').value === googleName) $('displayName').value = '';
    googleName = '';
    updateNamePreview();
    $('signedInBox').hidden = true;
    $('signinBox').hidden = false;
    renderPhotos();
  });

  /* ─── Name rule: empty or one letter → first letter + '***' ───
     Counts letters the way people see them, in any language:
     Tamil "கா" is one letter even though it is 2 characters inside. */
  const segmenter = window.Intl && Intl.Segmenter
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null;

  function letters(text) {
    return segmenter ? Array.from(segmenter.segment(text), (s) => s.segment) : Array.from(text);
  }

  function shownName() {
    const typed = $('displayName').value.trim();
    const typedLetters = letters(typed);
    if (typedLetters.length === 0) return (letters(link.customer_name.trim())[0] || '').toUpperCase() + '***';
    if (typedLetters.length === 1) return typedLetters[0].toUpperCase() + '***';
    return typed;
  }

  function updateNamePreview() {
    $('namePreview').textContent = shownName();
  }

  /* ─── Submit ────────────────────────────────────── */
  $('reviewForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (sending || preparing > 0) return;
    setError('');

    const ratingInput = document.querySelector('input[name="rating"]:checked');
    const body = $('body').value.trim();
    if (!ratingInput) { setError('Please choose a star rating.'); return; }
    if (!body) { setError('Please write a few words about your gift.'); $('body').focus(); return; }

    sending = true; updateSubmit();
    try {
      const folder = link.link_id;
      let avatarPath = null;
      const photoPaths = [];
      if (chosen.avatar) {
        avatarPath = `${folder}/${chosen.avatar.name}`;
        await upload(avatarPath, chosen.avatar.full);
      }
      for (const p of chosen.photos) {
        await upload(`${folder}/${p.name}`, p.full);
        await upload(`${folder}/${p.thumbName}`, p.thumb);
        photoPaths.push(`${folder}/${p.name}`);
      }
      await rpc('submit_review', {
        p_code: code,
        p_display_name: shownName(),   // exactly what the preview showed
        p_rating: Number(ratingInput.value),
        p_body: body,
        p_avatar_path: avatarPath,
        p_photo_paths: photoPaths,
      });
      endGoogleSession();
      show('stateDone');
    } catch (err) {
      if (/not valid or has already been used/i.test(err.message)) { endGoogleSession(); show('stateInvalid'); return; }
      if (/jwt/i.test(err.message)) {
        auth = null;
        $('signedInBox').hidden = true;
        $('signinBox').hidden = false;
        setError('Your Google sign-in has expired. Please continue with Google again, or press Send Review to send without it.');
        return;
      }
      setError(/fetch|network/i.test(err.message)
        ? 'No internet connection. Please check your connection and try again.'
        : err.message);
    } finally {
      sending = false; updateSubmit();
    }
  });

  $('body').addEventListener('input', () => { $('bodyCount').textContent = $('body').value.length; });
  $('displayName').addEventListener('input', updateNamePreview);

  /* ─── Start ─────────────────────────────────────── */
  async function start() {
    const back = takeGoogleReturn();
    if (back && back.trip && back.trip.code) code = back.trip.code;
    if (!/^[0-9a-f]{24}$/.test(code)) { show('stateInvalid'); return; }
    try {
      const rows = await rpc('get_review_link', { p_code: code });
      if (!rows || rows.length === 0) { show('stateInvalid'); return; }
      link = rows[0];
    } catch (_) {
      $('stateLoading').querySelector('p').textContent =
        'Could not open your review link. Please check your internet connection and reload this page.';
      return;
    }
    $('custName').textContent = link.customer_name;
    $('prodName').textContent = link.product;
    updateNamePreview();
    show('reviewForm');
    if (googleAvailable()) $('signinBox').hidden = false;

    if (back) {
      restoreDraft(back.trip);
      if (back.idToken) await signInWithGoogleToken(back.idToken, back.trip.nonce);
      const notes = [];
      if (back.failed) notes.push('Google sign-in did not finish. You can try again, or send your review without signing in.');
      if (back.trip && back.trip.hadPhotos) notes.push('Please add your photos again.');
      if (notes.length) setError([$('formError').textContent, ...notes].filter(Boolean).join(' '));
    }
  }

  start();
})();
