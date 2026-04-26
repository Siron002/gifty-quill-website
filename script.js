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

});