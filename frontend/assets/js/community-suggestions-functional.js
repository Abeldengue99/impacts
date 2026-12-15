(() => {
  const normalize = (value) => (value || '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('pt');
  const visible = (element) => Boolean(element && element.getClientRects().length);
  const statusText = (value) => /aderiste|aderir|participar|membro|join/i.test(value || '');

  function findHeading(label) {
    return [...document.querySelectorAll('h1,h2,h3,h4,[role="heading"]')]
      .find((element) => visible(element) && normalize(element.textContent) === normalize(label));
  }

  function findMyCommunities(heading) {
    for (let node = heading && heading.parentElement; node && node !== document.body; node = node.parentElement) {
      if ([...node.querySelectorAll('button,a,[role="button"]')].some((item) => statusText(item.textContent))) return node;
    }
    return null;
  }

  function findCommunityRows(section) {
    if (!section) return [];
    const actions = [...section.querySelectorAll('button,a,[role="button"]')]
      .filter((item) => visible(item) && statusText(item.textContent));
    const rows = [];
    actions.forEach((action) => {
      let node = action.parentElement;
      let row = null;
      while (node && node !== section) {
        const rowActions = [...node.querySelectorAll('button,a,[role="button"]')].filter((item) => statusText(item.textContent));
        const text = (node.innerText || node.textContent || '').trim();
        if (rowActions.length === 1 && text.length > 12 && text.length < 1200) { row = node; break; }
        node = node.parentElement;
      }
      if (row && !rows.includes(row)) rows.push(row);
    });
    return rows;
  }

  function extractTitle(row) {
    const choices = [...row.querySelectorAll('h1,h2,h3,h4,h5,strong,[class*="title"],[class*="name"]')]
      .map((element) => ({ element, text: (element.innerText || element.textContent || '').trim() }))
      .filter(({ text }) => text.length > 3 && text.length < 100 && !statusText(text));
    if (choices.length) return choices.sort((a, b) => a.text.length - b.text.length)[0].text;

    const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
    const snippets = [];
    while (walker.nextNode()) {
      const text = walker.currentNode.nodeValue.replace(/\s+/g, ' ').trim();
      if (text.length > 3 && text.length < 100 && !statusText(text)) snippets.push(text);
    }
    return snippets.sort((a, b) => a.length - b.length)[0] || 'Comunidade da Impactaao';
  }

  function extractDescription(row, title) {
    const descriptions = [...row.querySelectorAll('p,[class*="description"],[class*="bio"]')]
      .map((element) => (element.innerText || element.textContent || '').trim())
      .filter((text) => text.length > 24 && text.length < 1000 && text !== title && !/^(aderiste|aderir|participar)(\b|$)/i.test(text));
    if (descriptions.length) return descriptions.sort((a, b) => b.length - a.length)[0];
    const text = (row.innerText || row.textContent || '').replace(/\s+/g, ' ').trim();
    return text.replace(title, '').replace(/Aderiste|Aderir|Participar/gi, '').trim() || 'Conhece esta comunidade e partilha interesses com os seus membros.';
  }

  function communityData(rows) {
    return rows.map((row) => {
      const title = extractTitle(row);
      const action = [...row.querySelectorAll('button,a,[role="button"]')].find((item) => statusText(item.textContent));
      return { row, title, description: extractDescription(row, title), joined: /aderiste|membro/i.test(action?.textContent || '') };
    });
  }

  function makeCommunityCard(item, compact = false) {
    const card = document.createElement('article');
    card.className = `impacta-community-suggestion${compact ? ' is-compact' : ''}`;
    card.innerHTML = '<span class="impacta-community-suggestion-avatar" aria-hidden="true"></span><div class="impacta-community-suggestion-copy"><h3></h3><p></p><span class="impacta-community-suggestion-status"></span></div><button type="button" class="impacta-community-suggestion-open"></button>';
    card.querySelector('.impacta-community-suggestion-avatar').textContent = item.title.split(/\s+/).slice(0, 2).map((part) => part[0] || '').join('').toUpperCase();
    card.querySelector('h3').textContent = item.title;
    card.querySelector('p').textContent = item.description;
    card.querySelector('.impacta-community-suggestion-status').textContent = item.joined ? 'Já és membro' : 'Comunidade disponível';
    card.querySelector('button').textContent = 'Ver comunidade';
    card.querySelector('button').addEventListener('click', () => {
      item.row.scrollIntoView({ behavior: 'smooth', block: 'center' });
      item.row.classList.add('impacta-community-source-highlight');
      window.setTimeout(() => item.row.classList.remove('impacta-community-source-highlight'), 1500);
      const modal = document.querySelector('.impacta-community-explorer-modal');
      if (modal) modal.hidden = true;
    });
    return card;
  }

  function ensureModal() {
    let modal = document.querySelector('.impacta-community-explorer-modal');
    if (modal) return modal;
    modal = document.createElement('div');
    modal.className = 'impacta-community-explorer-modal';
    modal.hidden = true;
    modal.innerHTML = '<section class="impacta-community-explorer-dialog" role="dialog" aria-modal="true" aria-labelledby="impacta-community-explorer-title"><header><div><span>DESCOBRE E PARTICIPA</span><h2 id="impacta-community-explorer-title">Explorar comunidades</h2><p>Encontra grupos de estudo, interesses e projetos na Impactaao.</p></div><button type="button" class="impacta-community-explorer-close" aria-label="Fechar">×</button></header><label class="impacta-community-explorer-search"><span aria-hidden="true">⌕</span><input type="search" placeholder="Pesquisar comunidades" autocomplete="off"></label><div class="impacta-community-explorer-results"></div></section>';
    document.body.append(modal);
    modal.addEventListener('click', (event) => { if (event.target === modal) modal.hidden = true; });
    modal.querySelector('.impacta-community-explorer-close').addEventListener('click', () => { modal.hidden = true; });
    modal.querySelector('input').addEventListener('input', () => {
      const query = normalize(modal.querySelector('input').value);
      modal.querySelectorAll('.impacta-community-suggestion').forEach((card) => {
        card.hidden = query && !normalize(card.textContent).includes(query);
      });
    });
    document.addEventListener('keydown', (event) => { if (event.key === 'Escape') modal.hidden = true; });
    return modal;
  }

  function mount() {
    const suggestedHeading = findHeading('Comunidades sugeridas');
    const myHeading = findHeading('As minhas comunidades');
    if (!suggestedHeading || !myHeading) return;

    let panel = suggestedHeading.parentElement;
    while (panel && panel !== document.body && !normalize(panel.textContent).includes('ainda não há comunidades')) panel = panel.parentElement;
    if (!panel || panel === document.body) panel = suggestedHeading.parentElement?.parentElement;
    if (!panel) return;
    panel.classList.add('impacta-community-suggestions-panel');

    const rows = findCommunityRows(findMyCommunities(myHeading));
    const items = communityData(rows);
    let list = panel.querySelector('.impacta-community-suggestions-list');
    if (!list) {
      list = document.createElement('div');
      list.className = 'impacta-community-suggestions-list';
      panel.append(list);
    }
    const signature = items.map((item) => `${item.title}|${item.description}|${item.joined}`).join('||');
    if (list.dataset.signature !== signature) {
      list.dataset.signature = signature;
      list.replaceChildren(...items.map((item) => makeCommunityCard(item, true)));
    }

    const emptyTitle = [...panel.querySelectorAll('*')].find((element) =>
      element !== panel && normalize(element.textContent).startsWith('ainda não há comunidades')
    );
    const emptyDescription = [...panel.querySelectorAll('*')].find((element) =>
      element !== panel && normalize(element.textContent).startsWith('as comunidades disponíveis')
    );
    let emptyState = emptyTitle && emptyTitle.parentElement;
    while (emptyState && emptyState !== panel && emptyDescription && !emptyState.contains(emptyDescription)) emptyState = emptyState.parentElement;
    if (emptyState && emptyState !== panel) emptyState.hidden = items.length > 0;
    else {
      if (emptyTitle) emptyTitle.hidden = items.length > 0;
      if (emptyDescription) emptyDescription.hidden = items.length > 0;
    }

    const explore = [...panel.querySelectorAll('button,a,[role="button"]')]
      .find((element) => normalize(element.textContent) === 'explorar');
    if (explore && !explore.dataset.impactaExploreBound) {
      explore.dataset.impactaExploreBound = 'true';
      explore.classList.add('impacta-community-explore');
      explore.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopImmediatePropagation();
        const modal = ensureModal();
        const results = modal.querySelector('.impacta-community-explorer-results');
        results.replaceChildren(...items.map((item) => makeCommunityCard(item)));
        if (!items.length) results.innerHTML = '<div class="impacta-community-explorer-empty"><strong>Ainda não há comunidades para explorar</strong><p>As comunidades disponíveis vão aparecer aqui.</p></div>';
        modal.querySelector('input').value = '';
        modal.querySelectorAll('.impacta-community-suggestion').forEach((card) => { card.hidden = false; });
        modal.hidden = false;
        modal.querySelector('input').focus();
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
