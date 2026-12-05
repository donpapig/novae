(() => {
  'use strict';
  const { t } = window.AnvollLocale;
  const mast = document.querySelector('.mast');
  const toggle = mast.querySelector('.nav-toggle');
  const nav = document.getElementById('site-nav');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const languageButton = document.getElementById('language');
  const languageMenu = document.getElementById('language-menu');
  const languagePicker = languageButton.closest('.language-picker');
  const choices = [...languageMenu.querySelectorAll('[data-language]')];
  let languageAnimations = [];

  function setMenu(open) {
    if (open) closeLanguages(false);
    mast.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.querySelector('span').textContent = t(open ? 'Close' : 'Menu');
  }

  toggle.addEventListener('click', () => setMenu(toggle.getAttribute('aria-expanded') === 'false'));
  nav.addEventListener('click', event => { if (event.target.closest('a')) setMenu(false); });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && mast.classList.contains('is-open')) { setMenu(false); toggle.focus(); }
  });
  document.addEventListener('anvoll-language', () => setMenu(mast.classList.contains('is-open')));
  const desktop = matchMedia('(min-width: 1051px)');
  desktop.addEventListener('change', () => { if (desktop.matches) setMenu(false); });

  function closeLanguages(restoreFocus) {
    if (languageMenu.hasAttribute('inert')) return;
    if (restoreFocus) languageButton.focus({ preventScroll: true });
    languageButton.setAttribute('aria-expanded', 'false');
    languageMenu.setAttribute('inert', '');
  }

  function openLanguages(focusOn = languageMenu.querySelector('[aria-checked="true"]')) {
    setMenu(false);
    languageMenu.removeAttribute('inert');
    languageButton.setAttribute('aria-expanded', 'true');
    focusOn.focus({ preventScroll: true });
  }

  function revealTranslation() {
    for (const animation of languageAnimations) animation.cancel();
    languageAnimations = [];
    if (motion.matches || !languageButton.animate) return;
    const elements = document.querySelectorAll(
      '#language-code, .cinema-content > *, .opener-copy > *, .booking-banner .frame > *, ' +
      '.booking-panel [data-step]:not([hidden]) h2, #booking-complete:not([hidden]) h2'
    );
    for (const element of elements) {
      const rect = element.getBoundingClientRect();
      if (!rect.height || rect.bottom <= 0 || rect.top >= window.innerHeight) continue;
      languageAnimations.push(element.animate([
        { opacity: .3, transform: 'translateY(.42rem)' },
        { opacity: 1, transform: 'translateY(0)' }
      ], { duration: 390, delay: languageAnimations.length * 24, fill: 'backwards', easing: 'cubic-bezier(.19,.76,.22,1)' }));
    }
  }

  languageButton.addEventListener('click', () => {
    if (languageMenu.hasAttribute('inert')) openLanguages();
    else closeLanguages(true);
  });
  languageButton.addEventListener('keydown', event => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    openLanguages(event.key === 'ArrowDown' ? choices[0] : choices[choices.length - 1]);
  });
  languageMenu.addEventListener('click', event => {
    const option = event.target.closest('[data-language]');
    if (!option) return;
    const chosen = option.dataset.language;
    const changed = chosen !== window.AnvollLocale.lang;
    window.AnvollLocale.select(chosen);
    closeLanguages(true);
    if (changed) revealTranslation();
  });
  languageMenu.addEventListener('keydown', event => {
    if (event.key === 'Tab' || event.key === 'Escape') {
      closeLanguages(true);
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    const index = choices.indexOf(document.activeElement);
    let next;
    switch (event.key) {
      case 'ArrowDown': next = choices[(index + 1) % choices.length]; break;
      case 'ArrowUp': next = choices[(index + choices.length - 1) % choices.length]; break;
      case 'Home': next = choices[0]; break;
      case 'End': next = choices[choices.length - 1]; break;
      default:
        if (event.key.length !== 1 || event.key === ' ') return;
        next = choices.slice(index + 1).concat(choices.slice(0, index + 1))
          .find(option => option.textContent.toLowerCase().startsWith(event.key.toLowerCase()));
    }
    if (next) {
      event.preventDefault();
      next.focus({ preventScroll: true });
    }
  });
  document.addEventListener('pointerdown', event => {
    if (!languagePicker.contains(event.target)) closeLanguages(false);
  });
  document.addEventListener('focusin', event => {
    if (!languagePicker.contains(event.target)) closeLanguages(false);
  });
  window.addEventListener('pagehide', () => closeLanguages(false));
  motion.addEventListener('change', () => {
    if (motion.matches) for (const animation of languageAnimations) animation.cancel();
  });

  const gallery = document.getElementById('gallery');
  if (gallery) {
    const slides = [...gallery.querySelectorAll('[data-slide]')];
    const options = [...gallery.querySelectorAll('[data-scene]')];
    const play = gallery.querySelector('[data-play]');
    let current = 0;
    let paused = motion.matches;
    let onscreen = true;
    let timer;
    const dialogOpen = () => Boolean(document.querySelector('.film-dialog[open]'));

    function schedule() {
      clearTimeout(timer);
      gallery.classList.toggle('is-paused', paused);
      gallery.classList.toggle('is-away', !onscreen || document.hidden || dialogOpen());
      play.classList.toggle('is-paused', paused);
      play.setAttribute('aria-label', t(paused ? 'Play slideshow' : 'Pause slideshow'));
      if (!paused && onscreen && !document.hidden && !dialogOpen()) {
        timer = setTimeout(() => choose((current + 1) % slides.length), 6200);
      }
    }

    function choose(index) {
      current = index;
      slides.forEach((slide,i) => slide.setAttribute('aria-hidden', String(i !== current)));
      options.forEach((option,i) => option.setAttribute('aria-pressed', String(i === current)));
      schedule();
    }

    options.forEach((option,i) => option.addEventListener('click', () => choose(i)));
    play.addEventListener('click', () => { paused = !paused; schedule(); });
    motion.addEventListener('change', () => { paused = motion.matches; schedule(); });
    document.addEventListener('visibilitychange', schedule);
    document.addEventListener('anvoll-language', schedule);
    document.addEventListener('anvoll-film', schedule);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(([entry]) => { onscreen = entry.isIntersecting; schedule(); }).observe(gallery);
    }
    schedule();
  }

  const dialog = document.getElementById('film-dialog');
  if (dialog && typeof dialog.showModal === 'function') {
    const video = dialog.querySelector('video');
    let trigger;
    function subtitles() {
      for (const track of video.textTracks) {
        // The original already contains English captions.
        track.mode = track.language === window.AnvollLocale.lang && track.language !== 'en' ? 'showing' : 'disabled';
      }
    }
    for (const button of document.querySelectorAll('[data-film]')) {
      button.addEventListener('click', event => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        trigger = button;
        dialog.showModal();
        subtitles();
        video.play().catch(() => {});
        document.dispatchEvent(new Event('anvoll-film'));
      });
    }
    dialog.querySelector('.film-close').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', event => {
      if (event.target === dialog) {
        const rect = dialog.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
      }
    });
    dialog.addEventListener('close', () => {
      video.pause();
      trigger?.focus({ preventScroll: true });
      document.dispatchEvent(new Event('anvoll-film'));
    });
    document.addEventListener('anvoll-language', () => { if (dialog.open) subtitles(); });
  }

  if ('IntersectionObserver' in window) {
    const entrants = new IntersectionObserver(entries => {
      for (const item of entries) {
        if (!item.isIntersecting) continue;
        item.target.classList.add('entered');
        entrants.unobserve(item.target);
      }
    }, { threshold:.13 });
    document.querySelectorAll('.service-card,.photo-box').forEach(el => entrants.observe(el));
    const visible = new Set();
    let frame;
    function paint() {
      frame = null;
      if (motion.matches) return;
      for (const el of visible) {
        const rect = el.getBoundingClientRect();
        const offset = (innerHeight / 2 - rect.top - rect.height / 2) / (innerHeight + rect.height);
        el.style.setProperty('--travel', (Math.max(-.5, Math.min(.5, offset)) * 9).toFixed(2) + '%');
      }
    }
    function scroll() { if (!frame && visible.size && !motion.matches) frame = requestAnimationFrame(paint); }
    const moving = new IntersectionObserver(entries => {
      for (const item of entries) {
        if (item.isIntersecting) visible.add(item.target);
        else visible.delete(item.target);
      }
      scroll();
    });
    document.querySelectorAll('[data-pan]').forEach(el => moving.observe(el));
    window.addEventListener('scroll', scroll, { passive:true });
    window.addEventListener('resize', scroll, { passive:true });
    motion.addEventListener('change', scroll);
  }
})();

