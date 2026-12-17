/* ═══════════════════════════════════════════════════════
   GIFTY QUILL — script.js
   Phase 1: Navbar + Scroll Reveal + WhatsApp Float
   ═══════════════════════════════════════════════════ */

document.addEventListener('DOMContentLoaded', () => {

  /* ─────────────────────────────────────────────────
     NAVBAR — add .scrolled class on scroll
  ───────────────────────────────────────────────── */
  const navbar = document.getElementById('navbar');

  const handleNavbarScroll = () => {
    if (window.scrollY > 40) {
      navbar.classList.add('scrolled');
    } else {
      navbar.classList.remove('scrolled');
    }
  };

  window.addEventListener('scroll', handleNavbarScroll, { passive: true });

  /* ─────────────────────────────────────────────────
     SCROLL REVEAL — fade up on entering viewport
     Add class="reveal" to any element to animate it
  ───────────────────────────────────────────────── */
  const revealEls = document.querySelectorAll(
    '.why__card, .product-card, .step, .payment__col, .readymade__item, .visit__col, .section-title, .section-label, .section-sub'
  );

  revealEls.forEach(el => el.classList.add('reveal'));

  const revealObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry, i) => {
      if (entry.isIntersecting) {
        setTimeout(() => {
          entry.target.classList.add('visible');
        }, i * 80);
        revealObserver.unobserve(entry.target);
      }
    });
  }, {
    threshold: 0.12,
    rootMargin: '0px 0px -40px 0px'
  });

  revealEls.forEach(el => revealObserver.observe(el));

  /* ─────────────────────────────────────────────────
     FLOATING WHATSAPP BUTTON — hide on footer CTA
     so it doesn't overlap the main CTA button
  ───────────────────────────────────────────────── */
  const waFloat = document.getElementById('whatsappFloat');
  const footerCta = document.querySelector('.footer-cta');

  if (waFloat && footerCta) {
    const waObserver = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          waFloat.style.opacity = '0';
          waFloat.style.pointerEvents = 'none';
        } else {
          waFloat.style.opacity = '1';
          waFloat.style.pointerEvents = 'auto';
        }
      });
    }, { threshold: 0.3 });

    waObserver.observe(footerCta);
  }

  /* ─────────────────────────────────────────────────
     SMOOTH SCROLL — navbar logo → hero
  ───────────────────────────────────────────────── */
  document.querySelectorAll('a[href^="#"]').forEach(anchor => {
    anchor.addEventListener('click', (e) => {
      const target = document.querySelector(anchor.getAttribute('href'));
      if (target) {
        e.preventDefault();
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  });

  /* ─────────────────────────────────────────────────
     CUSTOMER REVIEWS — approved reviews from Supabase
     Public key only; the database returns approved
     reviews and never any email or private details.
     The section stays hidden until there is a review.
  ───────────────────────────────────────────────── */
  const reviewsSection = document.getElementById('reviews');
  if (reviewsSection) loadReviews(reviewsSection);

});

const SUPABASE_URL = 'https://juwegqhvqkruguswoylv.supabase.co';
const SUPABASE_KEY = 'sb_publishable_XGViPQ_HKCLvxUwSM2mIPw_UiC1sN0Y';
const REVIEW_PHOTO_URL = `${SUPABASE_URL}/storage/v1/object/public/review-photos/`;
const REVIEWS_PER_PAGE = 6;

async function loadReviews(section) {
  let reviews;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/get_approved_reviews`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: '{}',
    });
    if (!res.ok) return;
    reviews = await res.json();
  } catch (_) {
    return;                       // offline or service down → section stays hidden
  }
  if (!Array.isArray(reviews) || reviews.length === 0) return;

  const avg = reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length;
  const summary = document.getElementById('reviewsSummary');
  const strong = document.createElement('strong');
  strong.textContent = `★ ${avg.toFixed(1)} out of 5`;
  summary.replaceChildren(strong, ` · ${reviews.length} review${reviews.length === 1 ? '' : 's'}`);

  const grid = document.getElementById('reviewsGrid');
  const moreBtn = document.getElementById('reviewsMore');
  let shown = 0;
  const showNext = () => {
    reviews.slice(shown, shown + REVIEWS_PER_PAGE).forEach((r) => grid.append(reviewCard(r)));
    shown = Math.min(shown + REVIEWS_PER_PAGE, reviews.length);
    moreBtn.hidden = shown >= reviews.length;
    addReadMore(grid);
  };
  moreBtn.addEventListener('click', showNext);

  section.hidden = false;
  showNext();
}

function firstLetter(text) {
  const t = (text || '').trim();
  if (window.Intl && Intl.Segmenter) {
    for (const s of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(t)) return s.segment;
    return '';
  }
  return Array.from(t)[0] || '';
}

function reviewCard(r) {
  const make = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };

  const card = make('article', 'review-card');

  let avatar;
  if (r.avatar_path) {
    avatar = make('img', 'review-card__avatar');
    avatar.src = REVIEW_PHOTO_URL + r.avatar_path;
    avatar.alt = '';
    avatar.loading = 'lazy';
  } else {
    avatar = make('div', 'review-card__avatar', firstLetter(r.display_name).toUpperCase());
  }

  const name = make('div', 'review-card__name', r.display_name);
  name.append(make('span', 'review-card__verified', '✓ Verified buyer'));
  const date = new Date(r.created_at).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
  const who = make('div');
  who.append(name, make('div', 'review-card__meta', `${r.product} · ${date}`));
  const head = make('div', 'review-card__head');
  head.append(avatar, who);

  const stars = make('div', 'review-card__stars', '★'.repeat(r.rating) + '☆'.repeat(5 - r.rating));
  stars.setAttribute('aria-label', `${r.rating} out of 5 stars`);

  card.append(head, stars, make('p', 'review-card__body review-card__body--clamped', r.body));

  if (r.photo_paths && r.photo_paths.length) {
    const photos = make('div', 'review-card__photos');
    r.photo_paths.forEach((path) => {
      const a = make('a');
      a.href = REVIEW_PHOTO_URL + path;
      a.target = '_blank';
      a.rel = 'noopener';
      const img = make('img');
      img.src = REVIEW_PHOTO_URL + path.replace(/\.(webp|jpg)$/, '_t.$1');   // small version
      img.alt = `Photo from ${r.display_name}'s review`;
      img.loading = 'lazy';
      img.addEventListener('error', () => {                                  // no small version → full photo
        if (!img.dataset.full) { img.dataset.full = '1'; img.src = a.href; }
      });
      a.append(img);
      photos.append(a);
    });
    card.append(photos);
  }
  return card;
}

// "Read more" only on reviews that are cut off
function addReadMore(grid) {
  grid.querySelectorAll('.review-card__body--clamped').forEach((body) => {
    if (body.dataset.checked) return;
    body.dataset.checked = '1';
    if (body.scrollHeight <= body.clientHeight + 2) {
      body.classList.remove('review-card__body--clamped');
      return;
    }
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'review-card__toggle';
    btn.textContent = 'Read more';
    btn.addEventListener('click', () => {
      const open = body.classList.toggle('review-card__body--clamped');
      btn.textContent = open ? 'Read more' : 'Show less';
    });
    body.after(btn);
  });
}