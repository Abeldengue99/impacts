(() => {
  'use strict';

  const TEXT_SELECTOR = [
    'p',
    '.community-card__members',
    '[class*="description"]',
    '[class*="post-text"]',
    '[class*="post__text"]',
    '[class*="post-content"]',
    '[class*="post__content"]',
    '[class*="post-body"]',
    '[class*="publication-text"]',
    '[data-post-content]',
    '[data-community-description]'
  ].join(',');

  function isRelevant(element, text) {
    const community = element.closest('[class*="community"]');
    const post = element.closest('article, [data-post-id], [class*="post"], [class*="publication"]');
    const communityOrFeedPage = Boolean(document.querySelector('.community-hero-carousel, [class*="feed-page"], [class*="community-list"]'))
      || /as minhas comunidades|comunidades disponíveis/i.test(document.body?.innerText || '');
    if (!community && !post && !communityOrFeedPage) return false;
    if (community?.classList.contains('community-hero-carousel')) return false;
    const minimumLength = community || !post ? 120 : 170;
    return text.length >= minimumLength;
  }

  function addControl(element) {
    if (element.closest('.create-post-hashtag-guide')) return;
    if (element.dataset.impactaExpandable === 'true') return;
    if (element.querySelector('button, input, video, audio, figure')) return;

    const text = (element.innerText || element.textContent || '').replace(/\s+/g, ' ').trim();
    if (!text || !isRelevant(element, text)) return;

    element.dataset.impactaExpandable = 'true';
    element.classList.add('impacta-text-expander-content');

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'impacta-text-expander-toggle';
    button.textContent = 'Ver mais';
    button.setAttribute('aria-expanded', 'false');
    button.addEventListener('click', () => {
      const expanded = element.classList.toggle('is-expanded');
      button.textContent = expanded ? 'Ver menos' : 'Ver mais';
      button.setAttribute('aria-expanded', String(expanded));
    });

    const postCard = element.closest('.post-card, article[data-post-id], [data-post-id]');
    const hashtagRow = postCard?.querySelector(':scope > [data-post-hashtags], :scope > .post-card__hashtags');
    const hashtagFollowsContent = Boolean(hashtagRow && (element.compareDocumentPosition(hashtagRow) & Node.DOCUMENT_POSITION_FOLLOWING));
    (hashtagFollowsContent ? hashtagRow : element).insertAdjacentElement('afterend', button);
  }

  function scan(root = document) {
    if (root.nodeType === Node.ELEMENT_NODE && root.matches?.(TEXT_SELECTOR)) addControl(root);
    root.querySelectorAll?.(TEXT_SELECTOR).forEach(addControl);
  }

  function start() {
    scan();
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        record.addedNodes.forEach((node) => {
          if (node.nodeType === Node.ELEMENT_NODE) scan(node);
        });
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
