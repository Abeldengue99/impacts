/* SEO dinâmico apenas para as páginas públicas. Em endereços locais, evita indexação acidental. */
(() => {
  const host = window.location.hostname.toLowerCase();
  const isPrivateAddress = (name) => {
    if (!name || name === 'localhost' || name.endsWith('.localhost') || name.endsWith('.local') || name.endsWith('.test') || name.endsWith('.invalid') || name.endsWith('.example')) return true;
    if (/^(\d{1,3}\.){3}\d{1,3}$/.test(name)) {
      const octets = name.split('.').map(Number);
      return octets[0] === 10 || octets[0] === 127 || octets[0] === 0 ||
        (octets[0] === 192 && octets[1] === 168) ||
        (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
        (octets[0] === 169 && octets[1] === 254);
    }
    return false;
  };
  const ensureMeta = (selector, attribute, key, value) => {
    let element = document.head.querySelector(selector);
    if (!element) {
      element = document.createElement('meta');
      element.setAttribute(attribute, key);
      document.head.appendChild(element);
    }
    element.content = value;
  };
  const ensureLink = (rel, href) => {
    let element = document.head.querySelector(`link[rel="${rel}"]`);
    if (!element) {
      element = document.createElement('link');
      element.rel = rel;
      document.head.appendChild(element);
    }
    element.href = href;
  };

  if (window.location.protocol !== 'https:' || isPrivateAddress(host)) {
    ensureMeta('meta[name="robots"]', 'name', 'robots', 'noindex, nofollow');
    return;
  }

  const path = window.location.pathname;
  const isInfo = /\/info\.html$/i.test(path);
  const section = isInfo ? new URLSearchParams(window.location.search).get('section') : '';
  const publicSections = new Set(['privacy', 'terms', 'cookies', 'help', 'manuals', 'technical', 'support', 'developer']);
  const canonicalUrl = new URL(path, window.location.origin);
  if (/\/index\.html$/i.test(canonicalUrl.pathname)) canonicalUrl.pathname = canonicalUrl.pathname.replace(/index\.html$/i, '');
  if (isInfo && publicSections.has(section)) canonicalUrl.searchParams.set('section', section);
  ensureLink('canonical', canonicalUrl.href);
  ensureMeta('meta[name="robots"]', 'name', 'robots', 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1');
  ensureMeta('meta[property="og:url"]', 'property', 'og:url', canonicalUrl.href);
  const imageUrl = new URL('../assets/images/impactaao-social-card.png', window.location.href).href;
  const logoUrl = new URL('../public/icons/impactaao-logo.png?v=1.0.2', window.location.href).href;
  ensureMeta('meta[property="og:image"]', 'property', 'og:image', imageUrl);
  ensureMeta('meta[name="twitter:image"]', 'name', 'twitter:image', imageUrl);

  if (isInfo && publicSections.has(section)) {
    const pages = {
      privacy: ['Privacidade | Impactaao', 'Consulta a política de privacidade da Impactaao e percebe como protegemos os teus dados.'],
      terms: ['Termos de utilização | Impactaao', 'Consulta as regras de utilização da comunidade educativa Impactaao.'],
      cookies: ['Cookies | Impactaao', 'Saiba como a Impactaao utiliza cookies e tecnologias semelhantes.'],
      help: ['Ajuda | Impactaao', 'Encontra respostas e apoio para utilizar a comunidade educativa Impactaao.'],
      manuals: ['Manuais da Impactaao', 'Consulta guias para criar a conta, publicar, participar em comunidades e guardar materiais.'],
      technical: ['Informações técnicas | Impactaao', 'Consulta requisitos, compatibilidade, arquitectura e funcionamento técnico da Impactaao.'],
      support: ['Suporte técnico | Impactaao', 'Pede ajuda para resolver dificuldades de acesso ou utilização da Impactaao.'],
      developer: ['Sobre a Impactaao | Equipa de desenvolvimento', 'Conhece o projecto Impactaao e a pessoa responsável pelo seu desenvolvimento.']
    };
    document.title = pages[section][0];
    ensureMeta('meta[name="description"]', 'name', 'description', pages[section][1]);
    ensureMeta('meta[property="og:title"]', 'property', 'og:title', pages[section][0]);
    ensureMeta('meta[property="og:description"]', 'property', 'og:description', pages[section][1]);
  }

  const structuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'Organization', name: 'Impactaao', description: 'Aproximar pessoas, conhecimento e oportunidades.', url: new URL('./', window.location.href).href, logo: logoUrl, areaServed: { '@type': 'Country', name: 'Angola' }, knowsLanguage: 'pt-AO' },
      { '@type': 'WebSite', name: 'Impactaao', description: 'Aproximar pessoas, conhecimento e oportunidades.', url: new URL('./', window.location.href).href, inLanguage: 'pt-AO' },
      { '@type': 'WebPage', name: document.title, description: document.querySelector('meta[name="description"]')?.content || '', url: canonicalUrl.href, inLanguage: 'pt-AO', isPartOf: { '@type': 'WebSite', name: 'Impactaao', url: new URL('./', window.location.href).href } }
    ]
  };
  let jsonLd = document.getElementById('impacta-seo-jsonld');
  if (!jsonLd) {
    jsonLd = document.createElement('script');
    jsonLd.id = 'impacta-seo-jsonld';
    jsonLd.type = 'application/ld+json';
    document.head.appendChild(jsonLd);
  }
  jsonLd.textContent = JSON.stringify(structuredData);
})();
