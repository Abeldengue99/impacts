(function () {
  'use strict';

  const state = {
    games: [], gameDate: '', selectedType: 'quiz', period: 'today', scope: 'players',
    leaderboard: [], leaderboardLoading: false, leaderboardError: '',
    leaderboardOptIn: false, requestId: 0, progressWrites: Object.create(null), selectedPatch: 0, selectedCell: null
  };

  const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
  const api = () => window.ImpactaApi;
  const gameByType = (type) => state.games.find((game) => game.type === type);
  const locale = () => ['pt-AO', 'en', 'fr'].includes(window.I18n?.currentLang) ? window.I18n.currentLang : 'pt-AO';

  function normalizeAnswers(value, questionCount) {
    const answers = Array(questionCount).fill(null);
    if (!Array.isArray(value)) return answers;
    value.slice(0, questionCount).forEach((answer, index) => {
      if (typeof answer === 'string' && /^[a-d]$/.test(answer)) answers[index] = answer;
    });
    return answers;
  }

  function notify(type, message) {
    if (window.Toast?.[type]) window.Toast[type](message);
    else window.ImpactaNotifications?.show(message, type);
  }

  function formatDate(value) {
    if (!value) return '';
    const date = new Date(`${String(value).slice(0, 10)}T12:00:00`);
    return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat(locale(), { dateStyle: 'full' }).format(date);
  }

  function formatDuration(value) {
    const totalSeconds = Math.max(0, Math.floor(Number(value || 0) / 1000));
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    if (locale() === 'en') return minutes ? `${minutes} min ${String(seconds).padStart(2, '0')} sec` : `${seconds} sec`;
    if (locale() === 'fr') return minutes ? `${minutes} min ${String(seconds).padStart(2, '0')} s` : `${seconds} s`;
    return minutes ? `${minutes} min ${String(seconds).padStart(2, '0')} s` : `${seconds} s`;
  }

  function render() {
    return `<main class="page-content games-page">
      <header class="games-heading">
        <div><span class="games-kicker">APRENDE A JOGAR</span><h1>Jogos educativos</h1>
          <p>Um desafio rápido por dia para aprender, treinar o raciocínio e competir com a comunidade.</p>
          <span class="games-date" data-games-date>A preparar o desafio de hoje…</span>
        </div>
        <div class="games-heading-mark" aria-hidden="true">✦</div>
      </header>

      <section class="games-daily-grid" data-games-list aria-label="Desafios diários">
        <div class="games-loading" role="status"><span class="games-spinner" aria-hidden="true"></span>A preparar os desafios…</div>
      </section>

      <section class="games-active" data-games-active hidden aria-live="polite"></section>

      <section class="games-leaderboard" aria-labelledby="games-leaderboard-title">
        <header class="games-section-heading"><div><span class="games-kicker">COMPETIÇÃO SAUDÁVEL</span><h2 id="games-leaderboard-title">Classificação</h2>
          <p>Todos podem consultar. A classifica&ccedil;&atilde;o de Pessoas soma os resultados de todos os jogos no per&iacute;odo; a de Institui&ccedil;&otilde;es considera o jogo seleccionado. S&oacute; entram resultados de quem activou a participa&ccedil;&atilde;o.</p></div></header>
        <div class="games-rank-controls">
          <div class="games-rank-tabs" role="group" aria-label="Período da classificação">
            <button type="button" data-game-period="today" aria-pressed="true">Hoje</button>
            <button type="button" data-game-period="week" aria-pressed="false">7 dias</button>
          </div>
          <div class="games-rank-tabs" role="group" aria-label="Tipo de classificação">
            <button type="button" data-game-scope="players" aria-pressed="true">Pessoas</button>
            <button type="button" data-game-scope="institutions" aria-pressed="false">Instituições</button>
          </div>
        </div>
        <div class="games-rank-content" data-games-ranking role="status" aria-live="polite">
          <div class="games-loading"><span class="games-spinner" aria-hidden="true"></span>A carregar a classificação…</div>
        </div>
      </section>

      <aside class="games-privacy-card">
        <div><strong>Queres aparecer na classificação?</strong><p>Ao participar, o teu nome, foto do perfil e pontuação ficam visíveis para todos os utilizadores. O teu resultado também soma pontos para a tua instituição.</p></div>
        <label class="games-switch"><input type="checkbox" data-game-opt-in /><span class="games-switch__track" aria-hidden="true"></span><span>Participar</span></label>
      </aside>
    </main>`;
  }

  function renderCards(container) {
    const list = container.querySelector('[data-games-list]');
    if (!list) return;
    list.innerHTML = state.games.map((game) => {
      const status = game.attempt?.status || 'not_started';
      const completed = status === 'completed';
      const active = status === 'in_progress';
      const action = completed ? 'Ver resultado' : active ? 'Continuar' : 'Jogar agora';
      const marks = { quiz: 'Q', logic: '∑', sumbreak: '21', zip: '↗', patches: '▦', sudoku: '6×6', tango: '◐', queens: '♛' };
      const mark = marks[game.type] || '✦';
      const categoryCopy = game.type === 'quiz' ? `${game.questions.length} perguntas · 2–4 min`
        : game.type === 'logic' ? '1 sequência · 1–2 min' : '1 puzzle diário · classificação';
      return `<article class="games-card games-card--${escape(game.type)} ${completed ? 'is-complete' : ''}">
        <div class="games-card__top"><span class="games-card__mark" aria-hidden="true">${mark}</span><span class="games-card__streak">${Number(game.streak || 0)} dias <span aria-hidden="true">🔥</span></span></div>
        <h2 data-translate-ignore>${escape(game.title)}</h2><p data-translate-ignore>${escape(game.subtitle)}</p>
        <span class="games-card__meta">${categoryCopy}</span>
        ${completed ? `<div class="games-card__result"><strong>${game.puzzle ? 'Puzzle concluído' : `${Number(game.attempt.correctCount || 0)}/${Number(game.attempt.questionCount || game.questions.length)} certas`}</strong><span>${Number(game.attempt.score || 0)} pontos</span></div>` : ''}
        <button type="button" class="games-primary" data-game-open="${escape(game.type)}">${action}<span aria-hidden="true">→</span></button>
      </article>`;
    }).join('');
  }

  function defaultPuzzleState(game) {
    const puzzle = game.puzzle || {};
    if (game.type === 'sumbreak') return { moves: [] };
    if (game.type === 'zip') return { path: [puzzle.checkpoints?.[0]?.cell ?? 0] };
    if (game.type === 'patches') return { assignment: Array(16).fill(-1) };
    if (game.type === 'sudoku') return { grid: [...(puzzle.givens || Array(36).fill(0))] };
    if (game.type === 'tango') return { grid: [...(puzzle.givens || Array(36).fill(2))] };
    return { grid: Array(36).fill(0) };
  }

  function puzzleState(game) {
    const saved = game.attempt?.answers?.[0];
    if (typeof saved === 'string') {
      try {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
      } catch (_) { /* A fresh board is safer than rendering malformed saved data. */ }
    }
    return defaultPuzzleState(game);
  }

  function sumbreakBoard(game, puzzle) {
    const board = [...(game.puzzle?.initial || [])];
    (puzzle.moves || []).forEach(([source, target]) => {
      if (board[source] && board[target] && board[source] === board[target]) {
        board[target] += board[source];
        board[source] = 0;
      }
    });
    return board;
  }

  function puzzleCell(index, content, extra = '', attrs = '') {
    return `<button type="button" class="games-puzzle-cell ${extra}" data-puzzle-cell="${index}" ${attrs}>${content}</button>`;
  }

  function puzzleCoordinate(index, size = 6) {
    return `${String.fromCharCode(65 + Math.floor(index / size))}${(index % size) + 1}`;
  }

  function renderPuzzle(game) {
    const puzzle = game.puzzle || {};
    const current = puzzleState(game);
    let board = '';
    let tools = '';
    let boardClass = `games-puzzle-board games-puzzle-board--${game.type}`;
    if (game.type === 'sumbreak') {
      const cells = sumbreakBoard(game, current);
      board = cells.map((value, index) => puzzleCell(index, value || '', `${value ? 'is-number' : 'is-empty'} ${state.selectedCell === index ? 'is-selected' : ''}`, value ? '' : 'disabled')).join('');
      tools = `<p class="games-puzzle-hint">${Number((current.moves || []).length)} jogadas · toca num número e depois num vizinho igual.</p>`;
    } else if (game.type === 'zip') {
      const path = current.path || [];
      board = Array.from({ length: 16 }, (_value, index) => {
        const checkpoint = puzzle.checkpoints?.find((item) => item.cell === index);
        const step = path.indexOf(index);
        const content = checkpoint ? `<span class="games-puzzle-checkpoint">${checkpoint.number}</span>` : step >= 0 ? String(step + 1) : '';
        return puzzleCell(index, content, `${step >= 0 ? 'is-path' : ''} ${step === path.length - 1 ? 'is-current' : ''}`, `aria-label="Casa ${index + 1}${checkpoint ? `, número ${checkpoint.number}` : ''}"`);
      }).join('');
      tools = `<p class="games-puzzle-hint">${path.length}/16 casas · selecciona casas adjacentes; toca uma já visitada para recuar.</p>`;
    } else if (game.type === 'patches') {
      const assignment = current.assignment || Array(16).fill(-1);
      tools = `<div class="games-patches-tools" role="group" aria-label="Escolher peça">${(puzzle.clues || []).map((clue) => `<button type="button" class="games-patch-choice ${state.selectedPatch === clue.id ? 'is-selected' : ''}" data-patch-select="${clue.id}" aria-pressed="${state.selectedPatch === clue.id}"><i class="games-patch-dot games-patch-dot--${clue.id}"></i> Peça ${clue.id + 1} · ${clue.area} casas</button>`).join('')}</div>`;
      board = assignment.map((region, index) => {
        const clue = puzzle.clues?.find((item) => item.anchor === index);
        return puzzleCell(index, clue ? `<span class="games-patch-clue">${clue.area}</span>` : region >= 0 ? String(region + 1) : '', region >= 0 ? `is-patch-${region}` : '', `aria-label="Casa ${index + 1}${clue ? `, pista: peça com ${clue.area} casas` : ''}"`);
      }).join('');
      tools += `<p class="games-puzzle-hint">Escolhe uma peça e toca nas casas que ela ocupa. Cada peça deve ser um rectângulo.</p>`;
    } else if (game.type === 'sudoku') {
      const grid = current.grid || [...(puzzle.givens || Array(36).fill(0))];
      board = grid.map((value, index) => {
        const given = Number(puzzle.givens?.[index] || 0);
        return `<label class="games-sudoku-cell ${given ? 'is-given' : ''}"><span class="sr-only">Linha ${Math.floor(index / 6) + 1}, coluna ${index % 6 + 1}</span><select data-sudoku-cell="${index}" aria-label="Linha ${Math.floor(index / 6) + 1}, coluna ${index % 6 + 1}" ${given ? 'disabled' : ''}><option value="0">·</option>${Array.from({ length: 6 }, (_item, number) => `<option value="${number + 1}" ${Number(value) === number + 1 ? 'selected' : ''}>${number + 1}</option>`).join('')}</select></label>`;
      }).join('');
      tools = '<p class="games-puzzle-hint">As pistas fixas não podem ser alteradas. Usa o menu de cada casa para escolher um número.</p>';
    } else if (game.type === 'tango') {
      const grid = current.grid || [...(puzzle.givens || Array(36).fill(2))];
      board = grid.map((value, index) => {
        const given = puzzle.givens?.[index] !== 2;
        const symbol = value === 0 ? '☀' : value === 1 ? '☾' : '';
        return puzzleCell(index, symbol, `${value === 0 ? 'is-sun' : value === 1 ? 'is-moon' : ''} ${given ? 'is-given' : ''}`, `${given ? 'disabled' : ''} aria-label="Casa ${index + 1}${given ? ', pista fixa' : ', toca para alternar sol, lua e vazio'}"`);
      }).join('');
      tools = `<div class="games-puzzle-links">${(puzzle.links || []).map((link) => `<span>${link.relation === 'same' ? 'iguais' : 'diferentes'}: ${puzzleCoordinate(link.a)} e ${puzzleCoordinate(link.b)}</span>`).join('')}</div><p class="games-puzzle-hint">Toca numa casa para alternar entre sol, lua e vazio.</p>`;
    } else if (game.type === 'queens') {
      const grid = current.grid || Array(36).fill(0);
      board = grid.map((value, index) => puzzleCell(
        index,
        value === 2 ? '♛' : value === 1 ? '×' : '',
        `${value === 2 ? 'is-queen' : value === 1 ? 'is-marked' : ''} is-region-${Number(puzzle.regions?.[index] || 0)}`,
        `aria-label="Linha ${Math.floor(index / 6) + 1}, coluna ${index % 6 + 1}, região ${Number(puzzle.regions?.[index] || 0) + 1}"`
      )).join('');
      tools = '<p class="games-puzzle-hint">Toca numa casa para marcar X, colocar uma rainha ou limpar a marca.</p>';
    }
    return `<form class="games-puzzle-form" data-game-form="${escape(game.type)}">
      <header class="games-active__title"><div><span class="games-kicker">DESAFIO DE HOJE</span><h2 data-translate-ignore>${escape(game.title)}</h2></div><span class="games-live-pill"><i aria-hidden="true"></i> Em curso</span></header>
      <p class="games-puzzle-instructions" data-translate-ignore>${escape(game.subtitle)}</p>
      ${tools}<div class="${boardClass}" role="group" aria-label="Tabuleiro de ${escape(game.title)}">${board}</div>
      <footer class="games-quiz-form__footer"><span>O progresso é guardado automaticamente.</span><button type="submit" class="games-primary" data-game-submit="${escape(game.type)}">Verificar solução <span aria-hidden="true">→</span></button></footer>
    </form>`;
  }

  function renderAttempt(game) {
    const attempt = game.attempt || { status: 'not_started', answers: [] };
    if (attempt.status === 'not_started') {
      return `<div class="games-active__intro"><span class="games-kicker">DESAFIO DE HOJE</span><h2 data-translate-ignore>${escape(game.title)}</h2>
        <p><span data-translate-ignore>${escape(game.subtitle)}</span> As respostas correctas aparecem com uma explicação depois de terminares.</p>
        <button type="button" class="games-primary" data-game-start="${escape(game.type)}">Começar desafio <span aria-hidden="true">→</span></button>
      </div>`;
    }
    if (attempt.status === 'completed') {
      if (game.puzzle) {
        return `<div class="games-active__result"><div class="games-result-score"><span class="games-kicker">DESAFIO CONCLUÍDO</span><strong>${Number(attempt.score || 0)}<small>/1000</small></strong>
          <span>Tabuleiro validado · ${formatDuration(attempt.durationMs)}</span></div></div>`;
      }
      const review = attempt.review || [];
      return `<div class="games-active__result"><div class="games-result-score"><span class="games-kicker">DESAFIO CONCLUÍDO</span><strong>${Number(attempt.score || 0)}<small>/1000</small></strong>
          <span>${Number(attempt.correctCount || 0)} de ${Number(attempt.questionCount || game.questions.length)} respostas certas · ${formatDuration(attempt.durationMs)}</span></div>
        <div class="games-review">${review.map((item, index) => `<article class="games-review-item ${item.isCorrect ? 'is-correct' : 'is-wrong'}">
          <span class="games-review-item__number">${index + 1}</span><div><strong data-translate-ignore>${escape(item.prompt)}</strong>
            <p>A tua resposta: <b data-translate-ignore>${escape(item.selectedOption || '—')}</b>${item.isCorrect ? ' · Correcta' : ` · Resposta certa: <b data-translate-ignore>${escape(item.correctOption)}</b>`}</p>
            <small data-translate-ignore>${escape(item.explanation)}</small></div>
        </article>`).join('')}</div>
      </div>`;
    }

    if (game.puzzle) return renderPuzzle(game);
    const answers = normalizeAnswers(attempt.answers, game.questions.length);
    return `<form class="games-quiz-form" data-game-form="${escape(game.type)}">
      <header class="games-active__title"><div><span class="games-kicker">DESAFIO DE HOJE</span><h2 data-translate-ignore>${escape(game.title)}</h2></div><span class="games-live-pill"><i aria-hidden="true"></i> Em curso</span></header>
      ${game.questions.map((question, index) => `<fieldset class="games-question">
        <legend><span>${index + 1}${game.questions.length > 1 ? ` / ${game.questions.length}` : ''}</span><span data-translate-ignore>${escape(question.prompt)}</span></legend>
        <div class="games-options">${question.options.map((option) => `<label class="games-option ${answers[index] === option.id ? 'is-selected' : ''}">
          <input type="radio" name="game-answer-${index}" value="${escape(option.id)}" ${answers[index] === option.id ? 'checked' : ''} />
          <span class="games-option__key">${escape(option.id.toUpperCase())}</span><span data-translate-ignore>${escape(option.label)}</span>
        </label>`).join('')}</div>
      </fieldset>`).join('')}
      <footer class="games-quiz-form__footer"><span>Uma tentativa por desafio diário</span><button type="submit" class="games-primary" data-game-submit="${escape(game.type)}">Terminar e ver resultado <span aria-hidden="true">→</span></button></footer>
    </form>`;
  }

  function syncLeaderboardControls(container) {
    container.querySelectorAll('[data-game-period]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.gamePeriod === state.period));
    });
    container.querySelectorAll('[data-game-scope]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.gameScope === state.scope));
    });
  }

  function renderActive(container) {
    const panel = container.querySelector('[data-games-active]');
    const game = gameByType(state.selectedType);
    if (!panel || !game) return;
    const hasAttempt = game.attempt?.status && game.attempt.status !== 'not_started';
    panel.hidden = false;
    panel.innerHTML = `<div class="games-active__shell">${renderAttempt(game)}</div>`;
    panel.classList.toggle('is-playing', game.attempt?.status === 'in_progress');
    syncLeaderboardControls(container);
    if (!hasAttempt) panel.classList.add('games-active--preview');
    else panel.classList.remove('games-active--preview');
  }

  function renderLeaderboard(container) {
    const target = container.querySelector('[data-games-ranking]');
    if (!target) return;
    if (state.leaderboardLoading) {
      target.innerHTML = '<div class="games-loading"><span class="games-spinner" aria-hidden="true"></span>A carregar a classificação…</div>';
      return;
    }
    if (state.leaderboardError) {
      target.innerHTML = `<div class="games-empty"><strong>Não foi possível carregar a classificação.</strong><p>${escape(state.leaderboardError)}</p><button type="button" class="games-secondary" data-game-retry-ranking>Tentar novamente</button></div>`;
      return;
    }
    if (!state.leaderboard.length) {
      const periodLabel = state.period === 'week' ? 'nos últimos 7 dias' : 'hoje';
      const copy = state.scope === 'institutions'
        ? `Ainda não há resultados de participantes que autorizaram a inclusão na classificação de instituições ${periodLabel}.`
        : `Ainda não há participantes com resultados nesta classificação ${periodLabel}. Activa “Participar” para aparecer quando concluíres um desafio.`;
      target.innerHTML = `<div class="games-empty"><span aria-hidden="true">✦</span><strong>A classificação está à tua espera</strong><p>${copy}</p></div>`;
      return;
    }
    target.innerHTML = `<ol class="games-rank-list">${state.leaderboard.map((entry) => {
      const verifiedBadge = entry.verified
        ? `<span class="profile-verified-badge" role="img" aria-label="${state.scope === 'institutions' ? 'Instituição verificada' : 'Conta verificada'}">${ICONS.verified}</span>`
        : '';
      const identity = state.scope === 'institutions'
        ? `<span class="games-rank-avatar games-rank-avatar--school">${escape(entry.acronym || entry.institutionName.slice(0, 2))}</span><span class="games-rank-name"><span class="games-rank-name__title" data-translate-ignore>${escape(entry.institutionName)}${verifiedBadge}</span><small>${Number(entry.playersCount)} participantes · ${Number(entry.gamesPlayed)} jogos · média por participante</small></span>`
        : `<span class="games-rank-avatar">${entry.avatarUrl ? `<img src="${escape(api()?.mediaUrl(entry.avatarUrl) || entry.avatarUrl)}" alt="" />` : escape(String(entry.name || 'M').slice(0, 1).toUpperCase())}</span><span class="games-rank-name"><span class="games-rank-name__title" data-translate-ignore>${escape(entry.name)}${verifiedBadge}</span><small>${entry.handle ? `@${escape(String(entry.handle).replace(/^@/, ''))} · ` : ''}${Number(entry.gamesPlayed)} ${Number(entry.gamesPlayed) === 1 ? 'jogo' : 'jogos'}</small></span>`;
      const pointsLabel = state.scope === 'institutions' ? ' média' : ' pts';
      return `<li class="games-rank-row ${Number(entry.position) === 1 ? 'is-first' : ''}"><span class="games-rank-position">${String(entry.position).padStart(2, '0')}</span>${identity}<strong class="games-rank-points">${Number(entry.score)}<small>${pointsLabel}</small></strong></li>`;
    }).join('')}</ol>`;
  }

  async function loadLeaderboard(container) {
    const requestId = ++state.requestId;
    state.leaderboardLoading = true;
    state.leaderboardError = '';
    syncLeaderboardControls(container);
    renderLeaderboard(container);
    try {
      const query = state.scope === 'players'
        ? new URLSearchParams({ period: state.period })
        : new URLSearchParams({ gameType: state.selectedType, period: state.period, scope: state.scope });
      const endpoint = state.scope === 'players'
        ? `/games/leaderboard/overall?${query}`
        : `/games/leaderboard?${query}`;
      const response = await api().request(endpoint, { cache: 'no-store' });
      if (requestId !== state.requestId) return;
      state.leaderboard = response?.entries || [];
    } catch (error) {
      if (requestId !== state.requestId) return;
      state.leaderboardError = error?.message || 'Tenta novamente.';
      state.leaderboard = [];
    } finally {
      if (requestId === state.requestId) {
        state.leaderboardLoading = false;
        renderLeaderboard(container);
      }
    }
  }

  async function load(container) {
    const list = container.querySelector('[data-games-list]');
    if (!list) return;
    list.setAttribute('aria-busy', 'true');
    try {
      const response = await api().request('/games/daily', { cache: 'no-store' });
      state.gameDate = response.gameDate || '';
      state.games = response.games || [];
      state.leaderboardOptIn = Boolean(response.leaderboardOptIn);
      const activeGame = state.games.find((game) => game.attempt?.status === 'in_progress');
      if (activeGame) state.selectedType = activeGame.type;
      const date = container.querySelector('[data-games-date]');
      if (date) date.textContent = formatDate(state.gameDate);
      const optIn = container.querySelector('[data-game-opt-in]');
      if (optIn) optIn.checked = state.leaderboardOptIn;
      renderCards(container);
      renderActive(container);
      await loadLeaderboard(container);
    } catch (error) {
      list.innerHTML = `<div class="games-empty" role="alert"><strong>Não foi possível abrir os jogos.</strong><p>${escape(error?.message || 'Confirma a ligação e tenta novamente.')}</p><button type="button" class="games-secondary" data-game-retry>Tentar novamente</button></div>`;
    } finally {
      list.setAttribute('aria-busy', 'false');
    }
  }

  async function openGame(container, gameType) {
    const game = gameByType(gameType);
    if (!game) return;
    state.selectedType = gameType;
    state.selectedCell = null;
    state.selectedPatch = 0;
    if (game.attempt?.status === 'not_started') {
      await startGame(container, gameType);
      return;
    }
    renderActive(container);
    await loadLeaderboard(container);
    container.querySelector('[data-games-active]')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function startGame(container, gameType) {
    const button = container.querySelector(`[data-game-start="${gameType}"]`);
    if (button) { button.disabled = true; button.textContent = 'A preparar…'; }
    try {
      const response = await api().request(`/games/${encodeURIComponent(gameType)}/start`, { method: 'POST', body: {} });
      const game = gameByType(gameType);
      if (game) {
        game.questions = response.questions || game.questions;
        if (response.puzzle) game.puzzle = response.puzzle;
        game.attempt = response.attempt;
      }
      renderCards(container);
      renderActive(container);
      await loadLeaderboard(container);
      container.querySelector('[data-games-active]')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (error) {
      notify('error', error?.message || 'Não foi possível começar o desafio.');
      if (button?.isConnected) { button.disabled = false; button.textContent = 'Tentar novamente'; }
    }
  }

  function queueProgress(gameType, answers) {
    state.progressWrites[gameType] ||= Promise.resolve();
    state.progressWrites[gameType] = state.progressWrites[gameType]
      .catch(() => {})
      .then(() => api().request(`/games/${encodeURIComponent(gameType)}/progress`, {
        method: 'PATCH', body: { answers: [...answers] }
      }));
    return state.progressWrites[gameType];
  }

  async function submitGame(container, gameType) {
    const game = gameByType(gameType);
    if (!game) return;
    const answers = game.puzzle
      ? [JSON.stringify(puzzleState(game))]
      : Array.isArray(game.attempt?.answers) ? [...game.attempt.answers] : [];
    if (!game.puzzle && (answers.length !== game.questions.length || answers.some((answer) => !answer))) {
      notify('warning', 'Responde a todas as perguntas antes de terminar.');
      return;
    }
    if (game.puzzle) {
      game.attempt.answers = answers;
      void queueProgress(gameType, answers).catch((error) => notify('error', error?.message || 'Não foi possível guardar o progresso.'));
    }
    const button = container.querySelector(`[data-game-submit="${gameType}"]`);
    if (button) { button.disabled = true; button.textContent = 'A corrigir…'; }
    try {
      const pendingProgress = state.progressWrites[gameType];
      if (pendingProgress) await pendingProgress.catch(() => {});
      const response = await api().request(`/games/${encodeURIComponent(gameType)}/submit`, {
        method: 'POST', body: { answers }
      });
      game.attempt = response.attempt;
      renderCards(container);
      renderActive(container);
      notify('success', game.puzzle
        ? `${game.title} concluído: 1000 pontos adicionados à classificação.`
        : `Desafio concluído: ${Number(game.attempt.correctCount || 0)} resposta(s) certa(s).`);
      await loadLeaderboard(container);
    } catch (error) {
      notify('error', error?.message || 'Não foi possível guardar o resultado.');
      if (button?.isConnected) { button.disabled = false; button.textContent = 'Tentar novamente'; }
    }
  }

  async function setLeaderboardPreference(container, checkbox) {
    const requested = checkbox.checked;
    checkbox.disabled = true;
    try {
      const options = { method: 'PUT', body: { leaderboardOptIn: requested } };
      let response;
      try {
        response = await api().request('/games/preferences', options);
      } catch (error) {
        // PUT is idempotent: retry once if Nodemon briefly drops the connection while restarting.
        if (error?.code !== 'ENETWORK') throw error;
        await new Promise((resolve) => window.setTimeout(resolve, 900));
        response = await api().request('/games/preferences', options);
      }
      state.leaderboardOptIn = Boolean(response.leaderboardOptIn);
      checkbox.checked = state.leaderboardOptIn;
      notify('success', state.leaderboardOptIn ? 'Vais aparecer nas classificações públicas.' : 'Os teus resultados deixaram de aparecer nas classificações públicas.');
      await loadLeaderboard(container);
    } catch (error) {
      checkbox.checked = state.leaderboardOptIn;
      notify('error', error?.message || 'Não foi possível guardar esta preferência.');
    } finally {
      checkbox.disabled = false;
    }
  }

  function savePuzzleProgress(container, game, nextState) {
    const answers = [JSON.stringify(nextState)];
    game.attempt.answers = answers;
    void queueProgress(game.type, answers).catch((error) => notify('error', error?.message || 'Não foi possível guardar o progresso.'));
    const focusedSudokuCell = container.ownerDocument.activeElement?.dataset?.sudokuCell;
    renderActive(container);
    if (focusedSudokuCell !== undefined) container.querySelector(`[data-sudoku-cell="${focusedSudokuCell}"]`)?.focus();
  }

  function handlePuzzleClick(event, container) {
    const patchChoice = event.target.closest('[data-patch-select]');
    if (patchChoice) {
      state.selectedPatch = Number(patchChoice.dataset.patchSelect);
      renderActive(container);
      return true;
    }
    const cellButton = event.target.closest('[data-puzzle-cell]');
    if (!cellButton) return false;
    const form = cellButton.closest('[data-game-form]');
    const game = gameByType(form?.dataset.gameForm);
    if (!game?.puzzle || game.attempt?.status !== 'in_progress') return true;
    const index = Number(cellButton.dataset.puzzleCell);
    const current = puzzleState(game);

    if (game.type === 'sumbreak') {
      const board = sumbreakBoard(game, current);
      if (!board[index]) return true;
      if (state.selectedCell === null) {
        state.selectedCell = index;
        renderActive(container);
        container.querySelector(`[data-puzzle-cell="${index}"]`)?.classList.add('is-selected');
        return true;
      }
      const source = state.selectedCell;
      state.selectedCell = null;
      if (source === index) { renderActive(container); return true; }
      const adjacent = Math.abs(Math.floor(source / 2) - Math.floor(index / 2)) + Math.abs((source % 2) - (index % 2)) === 1;
      if (!adjacent || board[source] !== board[index]) {
        notify('warning', 'Junta apenas números iguais que estejam lado a lado.');
        renderActive(container);
        return true;
      }
      savePuzzleProgress(container, game, { moves: [...(current.moves || []), [source, index]] });
      return true;
    }

    if (game.type === 'zip') {
      const path = [...(current.path || [])];
      const oldStep = path.indexOf(index);
      if (oldStep >= 0) {
        if (oldStep !== path.length - 1) savePuzzleProgress(container, game, { path: path.slice(0, oldStep + 1) });
        return true;
      }
      const last = path.at(-1);
      const adjacent = Math.abs(Math.floor(last / 4) - Math.floor(index / 4)) + Math.abs((last % 4) - (index % 4)) === 1;
      if (!adjacent) { notify('warning', 'O caminho só pode avançar para uma casa vizinha.'); return true; }
      const checkpoints = game.puzzle.checkpoints || [];
      const reached = checkpoints.filter((checkpoint) => path.includes(checkpoint.cell)).length;
      const checkpoint = checkpoints.find((item) => item.cell === index);
      if (checkpoint && checkpoint.number !== reached + 1) { notify('warning', 'Segue os números pela ordem indicada.'); return true; }
      savePuzzleProgress(container, game, { path: [...path, index] });
      return true;
    }

    if (game.type === 'patches') {
      const assignment = [...(current.assignment || Array(16).fill(-1))];
      assignment[index] = assignment[index] === state.selectedPatch ? -1 : state.selectedPatch;
      savePuzzleProgress(container, game, { assignment });
      return true;
    }

    const grid = [...(current.grid || Array(36).fill(0))];
    if (game.type === 'tango') {
      if (game.puzzle.givens[index] !== 2) return true;
      grid[index] = grid[index] === 2 ? 0 : grid[index] === 0 ? 1 : 2;
    } else if (game.type === 'queens') {
      grid[index] = grid[index] === 0 ? 1 : grid[index] === 1 ? 2 : 0;
    }
    savePuzzleProgress(container, game, { grid });
    return true;
  }

  async function handleClick(event, container) {
    if (handlePuzzleClick(event, container)) return;
    const open = event.target.closest('[data-game-open]');
    if (open) { await openGame(container, open.dataset.gameOpen); return; }
    const start = event.target.closest('[data-game-start]');
    if (start) { await startGame(container, start.dataset.gameStart); return; }
    const submit = event.target.closest('[data-game-submit]');
    if (submit) { event.preventDefault(); await submitGame(container, submit.dataset.gameSubmit); return; }
    const period = event.target.closest('[data-game-period]');
    if (period) { state.period = period.dataset.gamePeriod; await loadLeaderboard(container); return; }
    const scope = event.target.closest('[data-game-scope]');
    if (scope) { state.scope = scope.dataset.gameScope; await loadLeaderboard(container); return; }
    if (event.target.closest('[data-game-retry-ranking]')) { await loadLeaderboard(container); return; }
    if (event.target.closest('[data-game-retry]')) { await load(container); }
  }

  function handleChange(event, container) {
    if (event.target.matches('[data-game-opt-in]')) {
      void setLeaderboardPreference(container, event.target);
      return;
    }
    if (event.target.matches('[data-sudoku-cell]')) {
      const form = event.target.closest('[data-game-form]');
      const game = gameByType(form?.dataset.gameForm);
      if (!game?.puzzle || game.attempt?.status !== 'in_progress') return;
      const current = puzzleState(game);
      const grid = [...current.grid];
      grid[Number(event.target.dataset.sudokuCell)] = Number(event.target.value);
      savePuzzleProgress(container, game, { grid });
      return;
    }
    const input = event.target.closest('.games-option input[type="radio"]');
    if (!input) return;
    const gameType = container.querySelector('[data-game-form]')?.dataset.gameForm;
    const game = gameByType(gameType);
    if (!game || game.attempt?.status !== 'in_progress') return;
    const index = Number(input.name.match(/(\d+)$/)?.[1]);
    if (!Number.isInteger(index) || index < 0 || index >= game.questions.length) return;
    const answers = normalizeAnswers(game.attempt.answers, game.questions.length);
    answers[index] = input.value;
    game.attempt.answers = answers;
    const option = input.closest('.games-option');
    option?.closest('.games-options')?.querySelectorAll('.games-option').forEach((item) => item.classList.toggle('is-selected', item === option));
    void queueProgress(gameType, answers).catch((error) => notify('error', error?.message || 'Não foi possível guardar o progresso.'));
  }

  window.GamesModule = {
    render,
    afterRender(container) {
      container.addEventListener('click', (event) => { void handleClick(event, container); });
      container.addEventListener('change', (event) => handleChange(event, container));
      container.addEventListener('submit', (event) => {
        if (!event.target.matches('[data-game-form]')) return;
        event.preventDefault();
        void submitGame(container, event.target.dataset.gameForm);
      });
      void load(container);
    },
    onActivate(container) { void load(container); }
  };
})();
