(function () {
  'use strict';

  const CHAT_LIMIT = 30;
  const messages = [];
  let mounted = false;
  let busy = false;

  const normalize = (value) => String(value || '').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-AO');

  function addMessage(role, text, options = {}) {
    const log = document.getElementById('impacta-assistant-log');
    if (!log) return;
    const item = { role, content: String(text || ''), action: options.action || null };
    messages.push(item);
    while (messages.length > CHAT_LIMIT) messages.shift();
    const bubble = document.createElement('div');
    bubble.className = `impacta-assistant-message impacta-assistant-message--${role}`;
    bubble.setAttribute('role', role === 'assistant' ? 'status' : 'note');
    bubble.textContent = item.content;
    log.appendChild(bubble);
    while (log.children.length > CHAT_LIMIT) log.firstElementChild?.remove();
    log.scrollTop = log.scrollHeight;
    return bubble;
  }

  function setBusy(value) {
    busy = value;
    const form = document.getElementById('impacta-assistant-form');
    const input = document.getElementById('impacta-assistant-input');
    const button = document.getElementById('impacta-assistant-send');
    if (form) form.setAttribute('aria-busy', String(value));
    if (input) input.disabled = value;
    if (button) button.disabled = value || !input?.value.trim();
    document.querySelectorAll('[data-assistant-prompt]').forEach((chip) => { chip.disabled = value; });
  }

  function visiblePosts(posts, currentUser = {}) {
    const ownId = String(currentUser.id || '');
    const ownHandle = normalize(currentUser.handle).replace(/^@/, '');
    return (Array.isArray(posts) ? posts : []).filter((post) => {
      const authorId = String(post?.userId || '');
      const authorHandle = normalize(post?.handle).replace(/^@/, '');
      if (ownId && authorId === ownId || ownHandle && authorHandle === ownHandle) return false;
      return String(post?.content || post?.sharedFrom?.content || post?.subject || post?.sharedFrom?.subject || '').trim()
        || post?.mediaType && post.mediaType !== 'none'
        || post?.mediaItems?.length;
    }).slice(0, 8);
  }

  async function summarizeFollowingFeed() {
    const currentUser = window.IMPACTA_DATA?.currentUser || {};
    // The API applies follow relationships, visibility rules, hidden-user settings and feed filters.
    // Its responses are no-store and the service worker does not intercept /api/ requests.
    const result = await window.ImpactaApi.feed('following');
    const posts = visiblePosts(result?.posts, currentUser);
    if (!posts.length) return 'Ainda não encontrei publicações de pessoas que segues. O resumo consulta a aba “A seguir” e respeita as permissões e filtros do teu feed.';

    const counts = new Map();
    for (const post of posts) {
      const tags = Array.isArray(post.hashtags) ? post.hashtags : [];
      const candidates = [post.subject, ...tags].map((value) => String(value || '').replace(/^#/, '').trim()).filter(Boolean);
      for (const topic of new Set(candidates)) counts.set(topic, (counts.get(topic) || 0) + 1);
    }
    const topics = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name]) => name);
    const mediaLabels = { video: 'Vídeo curto', image: 'Imagem', audio: 'Áudio-aula', document: 'Material de estudo', file: 'Ficheiro' };
    const highlights = posts.slice(0, 5).map((post) => {
      const author = String(post.userName || post.sharedFrom?.userName || 'Membro da comunidade').trim();
      const body = String(post.content || post.sharedFrom?.content || '').replace(/\s+/g, ' ').trim();
      const subject = String(post.subject || post.sharedFrom?.subject || '').trim();
      const media = mediaLabels[post.mediaType] || 'Publicação';
      const excerpt = (body || subject || media).slice(0, 150);
      return `• ${author}: ${excerpt}${(body || subject).length > 150 ? '…' : ''}`;
    });
    const topicLine = topics.length ? `Temas mais frequentes: ${topics.join(', ')}.` : '';
    return [`Resumo de ${posts.length} publicações recentes de pessoas que segues.`, topicLine, ...highlights,
      'Resumo local baseado no texto e nos temas; não analisa imagens, vídeos nem anexos.'].filter(Boolean).join('\n');
  }

  async function loadCurrentProfile() {
    const cached = window.IMPACTA_DATA?.currentUser || {};
    if (typeof window.ImpactaApi?.me !== 'function') return { user: cached, fresh: false };
    try {
      const result = await window.ImpactaApi.me({ cache: 'no-store' });
      if (!result?.user) return { user: cached, fresh: false };
      Object.assign(cached, result.user);
      return { user: cached, fresh: true };
    } catch (error) {
      if (error?.status === 401) throw error;
      return { user: cached, fresh: false };
    }
  }

  async function reviewProfile() {
    const { user, fresh } = await loadCurrentProfile();
    const fields = [
      ['nome profissional', user.name],
      ['identificador público', user.handle],
      ['foto de perfil', user.avatarUrl],
      ['área de estudo ou especialidade', user.faculty],
      ['formação ou grau académico', user.degree],
      ['ano académico', user.academicYear],
      ['instituição de ensino', user.university],
      ['cidade ou província', user.location],
      ['biografia', user.bio],
      ['área de interesse', user.contentArea],
      ['link profissional ou portfólio', user.socialLinks?.linkedin || user.socialLinks?.github || user.socialLinks?.website]
    ];
    const missing = fields.filter(([, value]) => !String(value || '').trim()).map(([label]) => label);
    const present = fields.filter(([, value]) => String(value || '').trim()).map(([label]) => label);
    const suggestions = [];
    if (!String(user.faculty || '').trim() || !String(user.degree || '').trim()) suggestions.push('indica a tua área e formação');
    if (!String(user.bio || '').trim()) suggestions.push('escreve uma bio com competências, ferramentas e um projecto realizado');
    if (!String(user.socialLinks?.linkedin || user.socialLinks?.github || user.socialLinks?.website || '').trim()) suggestions.push('adiciona um portfólio ou perfil profissional');
    return [
      fresh ? 'Perfil actualizado consultado agora.' : 'Usei os dados do perfil carregados nesta sessão.',
      present.length ? `Preenchido: ${present.join(', ')}.` : 'O perfil ainda tem pouca informação profissional.',
      missing.length ? `A completar: ${missing.join(', ')}.` : 'Os campos principais estão preenchidos.',
      suggestions.length ? `Sugestões: ${suggestions.join('; ')}.` : 'Mantém a formação e os links profissionais actualizados.',
      'Não alterei nem guardei dados. Podes completar o perfil em Definições da conta.'
    ].join('\n');
  }

  async function draftProfileBio() {
    const { user } = await loadCurrentProfile();
    const area = String(user.faculty || 'a tua área de estudo').trim();
    const degree = String(user.degree || '').trim();
    const direction = String(user.contentArea || area).trim();
    const education = degree ? `, com formação em ${degree}` : '';
    return `Rascunho local — revê antes de usar:\n\nSou estudante/profissional de ${area}${education}, com interesse em ${direction}. Tenho competências em [ferramentas e competências] e experiência em [projecto ou resultado]. Procuro uma oportunidade para aplicar os meus conhecimentos e continuar a crescer.\n\nCompleta os campos entre parênteses. O texto não é publicado nem guardado.`;
  }

  async function summarizeAvailableJobs() {
    const api = window.ImpactaApi;
    if (typeof api?.request !== 'function') throw new Error('Não foi possível abrir a lista de vagas. Tenta novamente.');
    const jobs = [];
    let offset = 0;
    let hasMore = true;
    let complete = true;
    const pageSize = 50;
    while (hasMore) {
      const params = new URLSearchParams({ limit: String(pageSize), offset: String(offset) });
      const response = await api.request(`/jobs?${params.toString()}`, { cache: 'no-store' });
      const page = Array.isArray(response?.jobs) ? response.jobs : [];
      jobs.push(...page);
      hasMore = response?.hasMore === true;
      const nextOffset = Number(response?.nextOffset);
      if (!hasMore) break;
      if (!page.length || !Number.isInteger(nextOffset) || nextOffset <= offset || offset >= 20000) {
        complete = false;
        break;
      }
      offset = nextOffset;
    }

    if (!jobs.length) return 'Não há vagas publicadas e dentro do prazo neste momento. Volta a consultar a área Vagas e estágios para ver novas oportunidades.';
    const typeLabels = {
      full_time: 'Tempo inteiro', part_time: 'Tempo parcial',
      internship_professional: 'Estágio profissional', internship_curricular: 'Estágio curricular',
      apprenticeship: 'Aprendizagem', volunteer: 'Voluntariado'
    };
    const modeLabels = { onsite: 'Presencial', hybrid: 'Híbrido', remote: 'Remoto' };
    const lines = jobs.map((job, index) => {
      const location = [job.city, job.province].filter(Boolean).join(', ') || 'Local não indicado';
      const deadline = job.applicationDeadline ? ` · prazo ${String(job.applicationDeadline).slice(0, 10)}` : '';
      const application = job.applicationMethod === 'internal' ? 'candidatura na Impactaao' : 'candidatura no site ou email do anúncio';
      return `${index + 1}. ${String(job.title || 'Oportunidade').trim()} — ${String(job.employerName || 'Entidade não indicada').trim()}; ${location}; ${typeLabels[job.jobType] || 'Oportunidade'}; ${modeLabels[job.workMode] || 'Modo a confirmar'}${deadline}; ${application}.`;
    });
    return [
      `Encontrei ${jobs.length} ${jobs.length === 1 ? 'vaga publicada' : 'vagas publicadas'} e dentro do prazo${complete ? '' : ' (a lista foi limitada pela API)'}:`,
      ...lines,
      'Para ver a descrição, os requisitos e os dados de candidatura, abre Vagas e estágios. As candidaturas externas são feitas no site ou email indicado no anúncio.'
    ].join('\n');
  }

  async function summarizeGamesLeaderboard() {
    const api = window.ImpactaApi;
    if (typeof api?.request !== 'function') throw new Error('Não foi possível abrir a classificação. Tenta novamente.');
    const response = await api.request('/games/leaderboard/overall?period=week', { cache: 'no-store' });
    const entries = Array.isArray(response?.entries) ? response.entries : [];
    if (!entries.length) return 'Ainda não há participantes visíveis na classificação geral dos últimos 7 dias. Só aparecem os utilizadores que activaram a participação e concluíram jogos.';
    const rows = entries.map((entry) => {
      const handle = entry.handle ? ` (@${String(entry.handle).replace(/^@/, '')})` : '';
      const games = Number(entry.gamesPlayed) || 0;
      const gameTypes = Number(entry.gameTypesPlayed) || 0;
      return `${entry.position}. ${entry.name || 'Membro Impactaao'}${handle} — ${Number(entry.score) || 0} pontos · ${games} ${games === 1 ? 'jogo' : 'jogos'} em ${gameTypes} ${gameTypes === 1 ? 'modalidade' : 'modalidades'}.`;
    });
    return [`Classificação geral dos jogos — últimos 7 dias · ${entries.length} ${entries.length === 1 ? 'participante' : 'participantes'}:`, ...rows,
      'A lista é pública para consulta; apenas resultados de quem autorizou aparecer são incluídos.'].join('\n');
  }

  function localAnswer(message) {
    const text = normalize(message);
    const asksForSummary = /\b(resum|resumo|resume|resumir|destaques|principais|novidades|analisa|analise|mostra|lista)\b/.test(text);
    const mentionsFeedOrFollowing = /\b(feed|publicacoes|publicacao|timeline|a seguir|quem sigo|que sigo|que eu sigo|pessoas que sigo|utilizadores que sigo|usuarios que sigo)\b/.test(text);
    if (asksForSummary && mentionsFeedOrFollowing) {
      return { action: 'feed', prompt: 'Resume as publicações recentes das pessoas que sigo', answer: null };
    }
    if (/\b(perfil|curriculo|cv)\b/.test(text)
        && /\b(vaga|emprego|recrut|carreira|melhor|revise|rever|otimiz|ajuda|organiza|completa)\b/.test(text)) {
      return { action: 'profile', prompt: 'Ajuda-me a melhorar o meu perfil para vagas', answer: null };
    }
    if (/\b(bio|biografia|sobre mim)\b/.test(text)
        && /\b(escrev|redig|rascunh|cria|ajuda|melhor|faz|prepara)\b/.test(text)) {
      return { action: 'bio', answer: null };
    }
    if (/\b(vaga|emprego|estagio|recrut|candidatura|carreira)\b/.test(text)
        && /\b(mostra|mostre|lista|resume|resumo|ver|disponiveis|abertas)\b/.test(text)) {
      return { action: 'jobs', answer: null };
    }
    if (/\b(vaga|emprego|estagio|recrut|candidatura|carreira)\b/.test(text)) {
      return { answer: 'Na área “Vagas e estágios” podes pesquisar por cargo, entidade, tipo de oportunidade, modo e província. Consulta os requisitos e o prazo. Para entidades externas, a candidatura segue pelo site ou email indicados no anúncio; as candidaturas internas ficam reservadas às vagas da Impactaao.' };
    }
    if (/\b(filtro|filtrar|preferencias do feed|personalizar feed)\b/.test(text)) {
      return { answer: 'No feed, abre “Filtros” para escolher áreas, perfis e tipo de conteúdo. Podes rever ou limpar os critérios quando quiseres; sem filtros, voltas a ver o feed geral.' };
    }
    if (/\b(classificacao|classificados|ranking)\b/.test(text)) {
      return { action: 'leaderboard', answer: null };
    }
    if (/\b(jogo|jogos|pontuacao|rainha|sudoku|zip|tango|sum)\b/.test(text)) {
      return { answer: 'Encontras os jogos educativos no menu principal. A classificação é pública para consulta; o teu nome e resultado aparecem se activares “Participar na classificação” nas opções do jogo.' };
    }
    if (/\b(offline|biblioteca|guardar)\b/.test(text)) {
      return { answer: 'Os materiais guardados aparecem em “Biblioteca offline” no feed. Essa função conserva uma cópia neste dispositivo; para abrir o conteúdo noutro navegador, usa o material original enquanto estiver disponível na publicação.' };
    }
    if (/\b(idioma|lingua|traduz)\b/.test(text)) {
      return { answer: 'Podes mudar o idioma no controlo “Idioma” do menu lateral ou em Definições da conta. A interface acompanha o idioma escolhido; publicações e mensagens de outras pessoas podem continuar no idioma original.' };
    }
    if (/\b(estudar|estudo|plano de estudo|aprender|exame|prova)\b/.test(text)) {
      return { answer: 'Para organizar o estudo, escolhe um objectivo, divide-o em sessões curtas, alterna leitura com perguntas de recuperação e reserva tempo para rever os erros. Se me disseres a disciplina, o prazo e o tempo diário disponível, preparo um plano simples.' };
    }
    if (/\b(publicacao|publicar|hashtag|hasteg|foto|video|material)\b/.test(text)) {
      return { answer: 'Usa “Criar” para publicar texto, imagem, vídeo curto, PDF ou áudio-aula. Escolhe a área temática e acrescenta hashtags relevantes, por exemplo #DireitoAngolano ou #EngenhariaCivil. Evita dados pessoais de terceiros e confirma os direitos dos ficheiros que partilhares.' };
    }
    if (/\b(comunidade|chat|membro|mensagem)\b/.test(text)) {
      return { answer: 'Em “Comunidades de estudantes” podes encontrar comunidades e abrir o chat depois de obteres acesso. As conversas privadas ficam separadas do assistente e nunca são usadas por este resumo local.' };
    }
    return { answer: 'Posso ajudar a resumir o feed visível, rever o perfil para vagas, encontrar funcionalidades da Impactaao ou organizar um plano de estudo. Escolhe uma sugestão abaixo ou diz-me o que procuras.' };
  }

  async function processMessage(message, selectedAction = null) {
    addMessage('user', message);
    setBusy(true);
    const pending = addMessage('assistant', 'A analisar…', { pending: true });
    try {
      const intent = selectedAction ? { action: selectedAction } : localAnswer(message);
      let answer = intent.answer;
      if (intent.action === 'feed') answer = await summarizeFollowingFeed();
      if (intent.action === 'profile') answer = await reviewProfile();
      if (intent.action === 'bio') answer = await draftProfileBio();
      if (intent.action === 'jobs') answer = await summarizeAvailableJobs();
      if (intent.action === 'leaderboard') answer = await summarizeGamesLeaderboard();
      pending.textContent = answer || 'Não consegui preparar uma resposta agora. Tenta novamente.';
    } catch (error) {
      pending.textContent = error?.status === 401
        ? 'A tua sessão terminou. Inicia sessão novamente para consultar o feed.'
        : error?.message || 'Não consegui ligar à Impactaao para consultar o feed. Tenta novamente.';
      pending.classList.add('impacta-assistant-message--error');
    } finally {
      setBusy(false);
      const input = document.getElementById('impacta-assistant-input');
      const send = document.getElementById('impacta-assistant-send');
      if (input && send) send.disabled = !input.value.trim();
      document.getElementById('impacta-assistant-log')?.scrollTo({ top: Number.MAX_SAFE_INTEGER, behavior: 'smooth' });
    }
  }

  function mount() {
    if (mounted || !window.IMPACTA_DATA?.currentUser || !document.body) return;
    mounted = true;
    const shell = document.createElement('div');
    shell.id = 'impacta-assistant-root';
    shell.innerHTML = `
      <button class="impacta-assistant-launcher" id="impacta-assistant-launcher" type="button" aria-label="Abrir Assistente Impactaao" aria-haspopup="dialog" aria-expanded="false">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v2m0 14v2M3 12h2m14 0h2M5.64 5.64l1.42 1.42m9.88 9.88 1.42 1.42m0-12.72-1.42 1.42m-9.88 9.88-1.42 1.42"/><circle cx="12" cy="12" r="6"/><path d="M10 12h4m-2-2v4"/></svg>
        <span>Assistente</span>
      </button>
      <div class="impacta-assistant-backdrop" id="impacta-assistant-backdrop" hidden></div>
      <section class="impacta-assistant-panel" id="impacta-assistant-panel" role="dialog" aria-modal="true" aria-labelledby="impacta-assistant-title" hidden>
        <header class="impacta-assistant-header">
          <div class="impacta-assistant-brand"><span class="impacta-assistant-mark" aria-hidden="true">✦</span><div><h2 id="impacta-assistant-title">Assistente Impactaao</h2><p>Aprendizagem, carreira e comunidade</p></div></div>
          <button type="button" class="impacta-assistant-close" id="impacta-assistant-close" aria-label="Fechar assistente">×</button>
        </header>
        <div class="impacta-assistant-privacy" role="note"><strong>Privado nesta sessão.</strong> Só consulto dados da Impactaao quando pedes; a conversa não é guardada.</div>
        <div class="impacta-assistant-prompts" aria-label="Sugestões">
          <button type="button" data-assistant-prompt="feed">Resumo de A seguir</button>
          <button type="button" data-assistant-prompt="profile">Rever perfil</button>
          <button type="button" data-assistant-prompt="bio">Criar bio</button>
          <button type="button" data-assistant-prompt="jobs">Ver vagas</button>
          <button type="button" data-assistant-prompt="leaderboard">Ver classificação</button>
          <button type="button" data-assistant-prompt="study">Plano de estudo</button>
        </div>
        <div class="impacta-assistant-log" id="impacta-assistant-log" role="log" aria-live="polite" aria-relevant="additions text"></div>
        <form class="impacta-assistant-form" id="impacta-assistant-form">
          <label class="sr-only" for="impacta-assistant-input">Escreve uma pergunta</label>
          <textarea id="impacta-assistant-input" rows="1" maxlength="1000" placeholder="Como posso ajudar-te?"></textarea>
          <button id="impacta-assistant-send" type="submit" aria-label="Enviar pergunta" disabled>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 4 17 8-17 8 3-8-3-8Zm3 8h14"/></svg>
          </button>
        </form>
      </section>`;
    document.body.appendChild(shell);

    const launcher = document.getElementById('impacta-assistant-launcher');
    const panel = document.getElementById('impacta-assistant-panel');
    const backdrop = document.getElementById('impacta-assistant-backdrop');
    const input = document.getElementById('impacta-assistant-input');
    const form = document.getElementById('impacta-assistant-form');
    let focusReturnTarget = null;
    let placementFrame = 0;

    launcher.hidden = true;
    function placeLauncher() {
      placementFrame = 0;
      const isMobile = window.matchMedia('(max-width: 760px)').matches;
      const destination = isMobile
        ? document.querySelector('.mobile-more__panel')
        : document.querySelector('.user-context-menu') || document.querySelector('.impacta-account-actions-menu');
      if (!destination) {
        launcher.hidden = true;
        return;
      }

      if (launcher.parentElement !== destination) destination.prepend(launcher);
      launcher.hidden = false;
      launcher.setAttribute('role', 'menuitem');
      launcher.classList.toggle('mobile-more__item', isMobile);
      launcher.classList.toggle('context-menu-item', !isMobile && destination.matches('.user-context-menu'));
      launcher.classList.toggle('impacta-account-action', !isMobile && destination.matches('.impacta-account-actions-menu'));
      if (isMobile) launcher.dataset.mobileMoreProxy = 'assistant-launcher';
      else delete launcher.dataset.mobileMoreProxy;
      launcher.querySelector('svg')?.classList.toggle('impacta-account-action-icon', !isMobile && destination.matches('.impacta-account-actions-menu'));
    }

    function scheduleLauncherPlacement() {
      if (placementFrame) return;
      placementFrame = window.requestAnimationFrame(placeLauncher);
    }

    const placementObserver = new MutationObserver((records) => {
      const targetAdded = records.some((record) => [...record.addedNodes].some((node) => {
        if (!(node instanceof Element)) return false;
        return node.matches('.mobile-more__panel, .user-context-menu, .impacta-account-actions-menu')
          || node.querySelector('.mobile-more__panel, .user-context-menu, .impacta-account-actions-menu');
      }));
      if (targetAdded) scheduleLauncherPlacement();
    });
    placementObserver.observe(document.documentElement, { childList: true, subtree: true });
    window.matchMedia('(max-width: 760px)').addEventListener?.('change', scheduleLauncherPlacement);
    scheduleLauncherPlacement();

    const close = () => {
      panel.hidden = true;
      backdrop.hidden = true;
      launcher.setAttribute('aria-expanded', 'false');
      document.body.classList.remove('impacta-assistant-open');
      const target = focusReturnTarget?.isConnected ? focusReturnTarget : launcher;
      if (target.closest('[hidden]')) launcher.closest('.mobile-more')?.querySelector('.mobile-more__trigger')?.focus();
      else target.focus();
    };
    const open = () => {
      const mobileMenu = launcher.closest('.mobile-more__panel');
      const userMenu = launcher.closest('.user-context-menu');
      const accountMenu = launcher.closest('.impacta-account-actions-menu');
      if (mobileMenu) {
        const wrapper = document.getElementById(mobileMenu.dataset.mobileMoreOwner);
        const trigger = wrapper?.querySelector('.mobile-more__trigger');
        focusReturnTarget = trigger || launcher;
        if (trigger && !mobileMenu.hidden) trigger.click();
      } else if (userMenu) {
        const trigger = document.getElementById('desktop-user-more-btn');
        focusReturnTarget = trigger || launcher;
        userMenu.classList.remove('open');
        trigger?.setAttribute('aria-expanded', 'false');
      } else if (accountMenu) {
        const trigger = accountMenu.parentElement?.querySelector('.impacta-account-actions-trigger');
        focusReturnTarget = trigger || launcher;
        accountMenu.hidden = true;
        trigger?.setAttribute('aria-expanded', 'false');
      } else {
        focusReturnTarget = launcher;
      }
      panel.hidden = false;
      backdrop.hidden = false;
      launcher.setAttribute('aria-expanded', 'true');
      document.body.classList.add('impacta-assistant-open');
      input.focus();
      if (!messages.length) addMessage('assistant', 'Olá! Escolhe uma opção ou escreve o que precisas. Posso consultar vagas e classificação, resumir o teu feed ou ajudar com o perfil.');
    };

    launcher.addEventListener('click', open);
    document.getElementById('impacta-assistant-close')?.addEventListener('click', close);
    backdrop.addEventListener('click', close);
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !panel.hidden) close();
    });
    input.addEventListener('input', () => {
      const send = document.getElementById('impacta-assistant-send');
      if (send) send.disabled = busy || !input.value.trim();
      input.style.height = 'auto';
      input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
    });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        form.requestSubmit();
      }
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const value = input.value.trim();
      if (!value || busy) return;
      input.value = '';
      input.style.height = 'auto';
      void processMessage(value);
    });
    shell.querySelectorAll('[data-assistant-prompt]').forEach((button) => {
      button.addEventListener('click', () => {
        if (busy) return;
        const action = button.dataset.assistantPrompt;
        const prompts = {
          feed: 'Resume as publicações recentes das pessoas que sigo e destaca os principais temas.',
          profile: 'Ajuda-me a melhorar o meu perfil para encontrar vagas.',
          bio: 'Ajuda-me a redigir uma bio profissional para o meu perfil.',
          jobs: 'Mostra-me um resumo de todas as vagas disponíveis.',
          leaderboard: 'Mostra-me a classificação geral dos jogos dos últimos 7 dias.',
          study: 'Ajuda-me a organizar um plano de estudo.'
        };
        const message = prompts[action];
        if (!message) return;
        if (action === 'study') {
          void processMessage(message);
          return;
        }
        void processMessage(message, action);
      });
    });

    document.addEventListener('impacta:assistant-open', open);
  }

  window.ImpactaAssistant = { open: () => document.dispatchEvent(new Event('impacta:assistant-open')) };
  window.addEventListener('impacta:app-ready', mount);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
  else mount();
})();
