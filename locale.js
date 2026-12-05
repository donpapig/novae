(() => {
  'use strict';
  const languages = ['en', 'fr', 'es', 'de'];
  const locales = { en: 'en-GB', fr: 'fr-FR', es: 'es-ES', de: 'de-DE' };
  const copy = window.anvollCopy;
  const options = [...document.querySelectorAll('#language-menu [data-language]')];
  const currentName = document.getElementById('language-name');
  const textNodes = [];
  const attributes = [];
  const links = [];
  let language = 'en';

  // An option's default value otherwise changes when its visible label is translated.
  document.querySelectorAll('option:not([value])').forEach(option => { option.value = option.textContent; });
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.parentElement.closest('script,style,textarea,[data-languages]')) continue;
    const original = node.nodeValue;
    const key = original.trim();
    if (Object.hasOwn(copy, key)) {
      textNodes.push({ node, key, leading: original.slice(0, original.indexOf(key)), trailing: original.slice(original.indexOf(key) + key.length) });
    }
  }
  for (const name of ['aria-label', 'alt', 'title', 'placeholder']) {
    for (const element of document.querySelectorAll('[' + name + ']')) {
      const key = element.getAttribute(name);
      if (Object.hasOwn(copy, key)) attributes.push({ element, name, key });
    }
  }
  const description = document.querySelector('meta[name="description"]');
  attributes.push({ element: description, name: 'content', key: description.content });
  const pageTitle = document.title;
  for (const element of document.querySelectorAll('a[href]')) {
    const raw = element.getAttribute('href');
    if (!/^(?:\.\/(?:index\.html)?|[a-z0-9-]+\.html)(?:[?#]|$)/i.test(raw)) continue;
    const path = location.protocol === 'file:' && raw === './' ? 'index.html' : raw;
    links.push({ element, url: new URL(path, location.href) });
  }

  function t(key) {
    return language === 'en' ? key : (copy[key]?.[languages.indexOf(language) - 1] ?? key);
  }

  function use(chosen, updateUrl) {
    language = languages.includes(chosen) ? chosen : 'en';
    document.documentElement.lang = language;
    document.getElementById('language-code').textContent = language.toUpperCase();
    for (const option of options) {
      const selected = option.dataset.language === language;
      option.setAttribute('aria-checked', String(selected));
      if (selected) {
        currentName.lang = language;
        currentName.textContent = option.textContent;
      }
    }
    document.title = t(pageTitle);
    for (const {node, key, leading, trailing} of textNodes) node.nodeValue = leading + t(key) + trailing;
    for (const {element, name, key} of attributes) element.setAttribute(name, t(key));
    for (const {element, url} of links) {
      const next = new URL(url);
      next.searchParams.set('lang', language);
      element.setAttribute('href', next.pathname + next.search + next.hash);
    }
    if (updateUrl) {
      const url = new URL(location.href);
      url.searchParams.set('lang', language);
      // Embedded or file previews can restrict history updates.
      try { history.replaceState(history.state, '', url); } catch {}
    }
    try { localStorage.setItem('anvoll-language', language); } catch {}
    document.dispatchEvent(new CustomEvent('anvoll-language', { detail: language }));
  }

  window.AnvollLocale = {
    t,
    get lang() { return language; },
    get locale() { return locales[language]; },
    select(chosen) {
      if (chosen !== language && languages.includes(chosen)) use(chosen, true);
    }
  };
  let remembered;
  try { remembered = localStorage.getItem('anvoll-language'); } catch {}
  const query = new URLSearchParams(location.search).get('lang');
  use(languages.includes(query) ? query : remembered, false);
  window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    const urlChoice = new URLSearchParams(location.search).get('lang');
    if (languages.includes(urlChoice)) use(urlChoice, false);
  });
})();

