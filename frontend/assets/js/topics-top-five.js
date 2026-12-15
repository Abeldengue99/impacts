(() => {
  const normalize = (value) => (value || '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('pt');
  const visible = (element) => Boolean(element && element.getClientRects().length);

  function collectRows(scope) {
    const candidates = [...scope.querySelectorAll('*')].filter((element) => {
      const text = normalize(element.innerText || element.textContent);
      return text.length < 260 && /#[-\wÀ-ÿ]+/.test(text) && /publicaç/.test(text);
    });
    const ranked = candidates.filter((element) => /^\d{1,2}\s+#/.test(normalize(element.innerText || element.textContent)));
    const source = ranked.length >= 5 ? ranked : candidates;
    const set = new Set(source);
    const rows = source.filter((element) => ![...element.children].some((child) => set.has(child)));
    return [...new Set(rows)];
  }

  function findPanelAndButton(heading) {
    for (let node = heading.parentElement; node && node !== document.body; node = node.parentElement) {
      const rows = collectRows(node);
      const button = [...node.querySelectorAll('button,a,[role="button"]')].find((element) => {
        const label = normalize(element.textContent);
        return label.startsWith('ver tudo') || label.startsWith('ver mais') || label.startsWith('ver menos');
      });
      if (rows.length >= 5 && button) return { panel: node, rows, button };
    }
    return null;
  }

  function mount() {
    const heading = [...document.querySelectorAll('h1,h2,h3,h4,[role="heading"]')]
      .find((element) => visible(element) && normalize(element.textContent) === 'tópicos em alta');
    if (!heading) return;
    const result = findPanelAndButton(heading);
    if (!result) return;
    const { panel, rows, button } = result;
    panel.classList.add('impacta-topics-panel');
    const expanded = button.dataset.impactaTopicsExpanded === 'true';
    rows.forEach((row, index) => {
      row.classList.add('impacta-topic-row');
      if (index >= 5) row.hidden = !expanded;
    });

    let list = rows[0].parentElement;
    while (list && list !== panel && !rows.every((row) => list.contains(row))) list = list.parentElement;
    if (list && list !== panel) list.classList.add('impacta-topics-list');

    button.classList.add('impacta-topics-more-button');
    button.setAttribute('aria-expanded', String(expanded));
    if (list && list !== panel) button.setAttribute('aria-controls', 'impacta-topics-list');
    if (list && list !== panel && !list.id) list.id = 'impacta-topics-list';
    const label = expanded ? 'Ver menos ↑' : 'Ver mais →';
    if (button.textContent.trim() !== label) button.textContent = label;

    if (!button.dataset.impactaTopicsBound) {
      button.dataset.impactaTopicsBound = 'true';
      button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopImmediatePropagation();
        const nextExpanded = button.dataset.impactaTopicsExpanded !== 'true';
        button.dataset.impactaTopicsExpanded = String(nextExpanded);
        button.setAttribute('aria-expanded', String(nextExpanded));
        rows.forEach((row, index) => { if (index >= 5) row.hidden = !nextExpanded; });
        button.textContent = nextExpanded ? 'Ver menos ↑' : 'Ver mais →';
      }, true);
    }
  }

  let queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; mount(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', schedule, { once: true });
  else schedule();
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
})();
