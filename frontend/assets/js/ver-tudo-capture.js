(function () {
  if (window.__impactaVerTudoCaptureInstalled) return;
  window.__impactaVerTudoCaptureInstalled = true;

  const normalize = value => String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

  window.addEventListener('click', event => {
    const path = event.composedPath().filter(node => node instanceof Element);
    const control = path.find(node => /^ver tudo\s*(?:→|\u2192)?$/i.test(normalize(node.innerText || node.textContent)));
    if (!control) return;

    const widget = path.map(node => node.closest('.desktop-widget-card--trending')).find(Boolean)
      || Array.from(document.querySelectorAll('aside, section, article, div'))
        .find(node => normalize(node.textContent).includes('topicos em alta') && node.contains(control));
    if (!widget) return;

    event.preventDefault();
    event.stopImmediatePropagation();
    window.setTimeout(() => window.ImpactaTopicsDirectory?.open(widget), 0);
  }, true);
})();
