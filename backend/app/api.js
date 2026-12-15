'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const argon2 = require('argon2');
const express = require('express');
const nodemailer = require('nodemailer');
const database = require('../config/db');
const authDatabase = require('../config/auth-db');
const { detectMime, extensionForMime, generateVideoPoster, hashFile, mediaStorageRoot, MAX_UPLOAD_BYTES_BY_KIND } = require('./media-pipeline');
const { watermarkPdf } = require('./pdf-watermark');
const { PUZZLE_GAME_TYPES, buildPuzzleChallenge, validPuzzleProgress, completePuzzle } = require('./game-puzzles');

const router = express.Router();
const COOKIE = 'impacta_session';
const TWO_FACTOR_COOKIE = 'impacta_2fa_challenge';
const SESSION_DAYS = 30;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
let lastAuthRateLimitCleanup = 0;
let smtpTransport;
const dummyPasswordHash = argon2.hash(crypto.randomBytes(32).toString('base64url'), { type: argon2.argon2id });
const FEED_AREA_CATALOG = Object.freeze({
  engineering_it: ['Engenharia Informática', 'Engenharia Informatica', 'Ciências da Computação', 'Computer Science', 'Software Engineering'],
  economics: ['Economia', 'Economics', 'Ciências Económicas'], law: ['Direito', 'Law', 'Ciências Jurídicas'],
  civil_engineering: ['Engenharia Civil', 'Civil Engineering'], electrical_engineering: ['Engenharia Electrotécnica', 'Engenharia Eléctrica', 'Electrical Engineering'],
  mechanical_engineering: ['Engenharia Mecânica', 'Mechanical Engineering'], telecommunications: ['Telecomunicações', 'Telecommunications'],
  data_science: ['Ciência de Dados', 'Data Science', 'Análise de Dados'], cybersecurity: ['Cibersegurança', 'Cybersecurity', 'Segurança Informática'],
  mathematics: ['Matemática', 'Mathematics'], statistics: ['Estatística', 'Statistics'], physics: ['Física', 'Physics'], chemistry: ['Química', 'Chemistry'],
  biology: ['Biologia', 'Biology'], medicine: ['Medicina', 'Medicine'], nursing: ['Enfermagem', 'Nursing'], pharmacy: ['Farmácia', 'Pharmacy'],
  public_health: ['Saúde Pública', 'Public Health'], agriculture: ['Agronomia', 'Agricultura', 'Agronomy'], veterinary: ['Medicina Veterinária', 'Veterinária', 'Veterinary Medicine'],
  education: ['Educação', 'Pedagogia', 'Education'], accounting: ['Contabilidade', 'Accounting', 'Auditoria'],
  management: ['Gestão', 'Administração', 'Management', 'Business Administration'], architecture: ['Arquitectura', 'Arquitetura', 'Architecture'],
  geology: ['Geologia', 'Geology'], environment: ['Ciências do Ambiente', 'Ambiente', 'Environmental Science'],
  psychology: ['Psicologia', 'Psychology'], sociology: ['Sociologia', 'Sociology'], communication: ['Comunicação', 'Jornalismo', 'Communication', 'Journalism'],
  languages: ['Línguas', 'Linguística', 'Tradução', 'Languages', 'Translation'], tourism: ['Turismo', 'Hotelaria', 'Tourism', 'Hospitality'],
  arts_design: ['Artes', 'Design', 'Belas-Artes', 'Arts'], public_administration: ['Administração Pública', 'Public Administration'],
  political_science: ['Ciência Política', 'Relações Internacionais', 'Political Science']
});
const FEED_AREA_KEYS = new Set(Object.keys(FEED_AREA_CATALOG));
const FEED_ROLE_FILTERS = new Set(['role:professor', 'role:creator']);
const FEED_CONTENT_TYPES = new Set(['all', 'materials', 'photos', 'videos']);

// Mantido apenas para reconstruir tentativas iniciadas antes do banco editável.
const LEGACY_GAME_QUESTION_BANK = Object.freeze([
  { id: 'db-primary-key', topic: 'Tecnologia', prompt: 'Numa tabela relacional, para que serve principalmente uma chave primária?', options: ['Identificar cada registo de forma única', 'Ordenar automaticamente todas as colunas', 'Encriptar os dados da tabela', 'Criar uma cópia de segurança'], answer: 0, explanation: 'A chave primária identifica cada registo e não pode repetir-se.' },
  { id: 'http-404', topic: 'Tecnologia', prompt: 'O que indica normalmente uma resposta HTTP 404?', options: ['O recurso pedido não foi encontrado', 'A ligação foi encriptada', 'O servidor concluiu uma cópia de segurança', 'O utilizador iniciou sessão'], answer: 0, explanation: 'O código 404 indica que o servidor não encontrou o recurso pedido.' },
  { id: 'binary-1010', topic: 'Tecnologia', prompt: 'Qual é o valor decimal do número binário 1010?', options: ['10', '8', '12', '14'], answer: 0, explanation: '1010₂ = 1×8 + 0×4 + 1×2 + 0×1 = 10.' },
  { id: 'ram-memory', topic: 'Tecnologia', prompt: 'Qual destas memórias perde normalmente os dados quando o computador é desligado?', options: ['RAM', 'SSD', 'Disco rígido', 'Memória USB'], answer: 0, explanation: 'A RAM é volátil: mantém os dados enquanto recebe energia.' },
  { id: 'https-purpose', topic: 'Tecnologia', prompt: 'Qual é uma função importante do HTTPS?', options: ['Proteger a comunicação entre o navegador e o servidor', 'Impedir todos os erros num site', 'Aumentar o espaço do disco', 'Substituir a palavra-passe do utilizador'], answer: 0, explanation: 'HTTPS usa TLS para proteger a comunicação e ajudar a confirmar a identidade do servidor.' },
  { id: 'sql-select', topic: 'Tecnologia', prompt: 'Que comando SQL é usado para consultar dados?', options: ['SELECT', 'RENAME', 'PAINT', 'CONNECT'], answer: 0, explanation: 'SELECT lê linhas e colunas de uma ou mais tabelas.' },
  { id: 'percent-15', topic: 'Matemática', prompt: 'Quanto é 15% de 200?', options: ['30', '15', '20', '35'], answer: 0, explanation: '15% de 200 é 0,15 × 200 = 30.' },
  { id: 'fraction-34', topic: 'Matemática', prompt: 'A que número decimal corresponde 3/4?', options: ['0,75', '0,34', '1,25', '0,25'], answer: 0, explanation: '3 dividido por 4 é igual a 0,75.' },
  { id: 'rectangle-area', topic: 'Matemática', prompt: 'Como se calcula a área de um rectângulo?', options: ['Comprimento × largura', 'Comprimento + largura', '2 × comprimento + largura', 'Comprimento ÷ largura'], answer: 0, explanation: 'A área de um rectângulo é o produto do comprimento pela largura.' },
  { id: 'mean-value', topic: 'Matemática', prompt: 'Qual é a média aritmética de 4, 6 e 8?', options: ['6', '5', '7', '18'], answer: 0, explanation: 'Somamos os valores e dividimos pela quantidade: (4 + 6 + 8) ÷ 3 = 6.' },
  { id: 'inflation', topic: 'Economia', prompt: 'O que descreve melhor a inflação?', options: ['A subida generalizada dos preços ao longo do tempo', 'A redução de todas as taxas de juro', 'O aumento da produção de uma única empresa', 'A troca de uma moeda por outra'], answer: 0, explanation: 'Inflação é o aumento sustentado do nível geral de preços, que reduz o poder de compra.' },
  { id: 'opportunity-cost', topic: 'Economia', prompt: 'Em economia, o custo de oportunidade é…', options: ['O valor da melhor alternativa de que se abdica', 'O preço mais alto de um produto', 'O total de impostos pagos por uma empresa', 'O custo de transportar mercadorias'], answer: 0, explanation: 'Escolher uma opção significa abdicar da melhor alternativa disponível.' },
  { id: 'gdp', topic: 'Economia', prompt: 'O que procura medir o Produto Interno Bruto (PIB)?', options: ['O valor dos bens e serviços finais produzidos no país num período', 'A quantidade de dinheiro guardada pelos bancos', 'O número de empresas registadas', 'A soma das exportações sem as importações'], answer: 0, explanation: 'O PIB mede o valor da produção final realizada dentro de um país num período.' },
  { id: 'demand', topic: 'Economia', prompt: 'Mantendo outros factores iguais, o que tende a acontecer à quantidade procurada quando o preço sobe?', options: ['Tende a diminuir', 'Tende sempre a duplicar', 'Não pode mudar', 'Transforma-se em oferta'], answer: 0, explanation: 'Pela lei da procura, um preço mais alto tende a reduzir a quantidade procurada.' },
  { id: 'presumption-innocence', topic: 'Cidadania e Direito', prompt: 'O que significa a presunção de inocência?', options: ['A pessoa é considerada inocente até a culpa ser legalmente provada', 'Qualquer acusação deve ser automaticamente aceite', 'Apenas testemunhas podem recorrer ao tribunal', 'Uma investigação termina sempre sem julgamento'], answer: 0, explanation: 'A presunção de inocência protege a pessoa acusada até que a culpa seja provada segundo a lei.' },
  { id: 'data-minimization', topic: 'Cidadania e Direito', prompt: 'Ao recolher dados pessoais, qual é uma prática prudente?', options: ['Recolher apenas os dados necessários para a finalidade explicada', 'Pedir todos os dados possíveis, mesmo sem uso previsto', 'Publicar os dados para facilitar o acesso', 'Guardar palavras-passe em texto simples'], answer: 0, explanation: 'A minimização de dados reduz exposição e limita a recolha ao que é necessário.' },
  { id: 'angola-independence', topic: 'Angola', prompt: 'Em que data Angola proclamou a independência?', options: ['11 de Novembro de 1975', '4 de Fevereiro de 1961', '25 de Abril de 1974', '17 de Setembro de 1979'], answer: 0, explanation: 'A independência de Angola foi proclamada a 11 de Novembro de 1975.' },
  { id: 'angola-capital', topic: 'Angola', prompt: 'Qual é a capital de Angola?', options: ['Luanda', 'Huambo', 'Benguela', 'Lubango'], answer: 0, explanation: 'Luanda é a capital de Angola.' },
  { id: 'photosynthesis', topic: 'Ciências', prompt: 'Que processo permite às plantas usar luz para produzir açúcares?', options: ['Fotossíntese', 'Fermentação', 'Condensação', 'Erosão'], answer: 0, explanation: 'Na fotossíntese, as plantas usam luz, água e dióxido de carbono para produzir açúcares.' },
  { id: 'water-formula', topic: 'Ciências', prompt: 'Qual é a fórmula química da água?', options: ['H₂O', 'CO₂', 'NaCl', 'O₂'], answer: 0, explanation: 'Cada molécula de água contém dois átomos de hidrogénio e um de oxigénio.' },
  { id: 'earth-rotation', topic: 'Ciências', prompt: 'Que movimento da Terra explica a alternância entre dia e noite?', options: ['A rotação em torno do próprio eixo', 'A translação em torno do Sol', 'A mudança das estações', 'A inclinação da Lua'], answer: 0, explanation: 'A Terra roda sobre o próprio eixo aproximadamente uma vez a cada 24 horas.' },
  { id: 'scientific-control', topic: 'Ciências', prompt: 'Num ensaio, porque é útil manter constantes as variáveis que não estão a ser estudadas?', options: ['Para perceber melhor o efeito da variável que está a ser testada', 'Para garantir que todos os resultados serão iguais', 'Para evitar registar observações', 'Para substituir a hipótese por uma opinião'], answer: 0, explanation: 'Controlar outras variáveis ajuda a relacionar o resultado com o factor que está a ser testado.' },
  { id: 'source-evaluation', topic: 'Literacia', prompt: 'Qual é a melhor primeira atitude ao encontrar uma afirmação surpreendente na internet?', options: ['Confirmar a fonte e procurar confirmação independente', 'Partilhar imediatamente com toda a gente', 'Confiar apenas no número de gostos', 'Assumir que uma imagem prova a afirmação'], answer: 0, explanation: 'Verificar autoria, data e fontes independentes ajuda a avaliar a fiabilidade da informação.' },
  { id: 'password-security', topic: 'Literacia digital', prompt: 'Qual destas opções protege melhor as contas online?', options: ['Usar palavras-passe únicas e activar autenticação em dois factores', 'Reutilizar a mesma palavra-passe em todos os sites', 'Enviar a palavra-passe por mensagem', 'Guardar a palavra-passe num comentário público'], answer: 0, explanation: 'Palavras-passe únicas limitam o impacto de fugas; a autenticação em dois factores acrescenta uma camada de protecção.' },
]);

function gameHash(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function stableGameOrder(items, seed) {
  return [...items].sort((left, right) => gameHash(`${seed}:${left.key}`).localeCompare(gameHash(`${seed}:${right.key}`)));
}

function getLuandaDate(value = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Luanda', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(value);
  const part = (type) => parts.find((item) => item.type === type)?.value || '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function shiftGameDate(gameDate, days) {
  const [year, month, day] = gameDate.split('-').map(Number);
  const value = new Date(Date.UTC(year, month - 1, day + days));
  return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, '0')}-${String(value.getUTCDate()).padStart(2, '0')}`;
}

function buildLegacyDailyQuiz(gameDate) {
  const chosen = stableGameOrder(LEGACY_GAME_QUESTION_BANK.map((item) => ({ ...item, key: item.id })), `${gameDate}:quiz`).slice(0, 5);
  return {
    type: 'quiz', title: 'Quiz relâmpago', subtitle: 'Cinco perguntas curtas de várias áreas.',
    questions: chosen.map((item) => {
      const orderedOptions = stableGameOrder(item.options.map((label, index) => ({ label, key: `${item.id}:${index}` })), `${gameDate}:options`);
      const options = orderedOptions.map((option, index) => ({ id: String.fromCharCode(97 + index), label: option.label }));
      return {
        id: item.id, topic: item.topic, prompt: item.prompt, options,
        correctOption: String.fromCharCode(97 + orderedOptions.findIndex((option) => option.label === item.options[item.answer])),
        explanation: item.explanation
      };
    })
  };
}

function buildDailyQuiz(gameDate, questionRows) {
  if (!Array.isArray(questionRows) || questionRows.length < 5) {
    const error = new Error('O quiz precisa de pelo menos cinco perguntas ativas. Pede à administração para completar o banco.');
    error.statusCode = 503;
    throw error;
  }
  const chosen = stableGameOrder(questionRows.map((row) => ({ ...row, key: String(row.stable_key) })), `${gameDate}:quiz`).slice(0, 5);
  return {
    type: 'quiz', title: 'Quiz relâmpago', subtitle: 'Cinco perguntas curtas de várias áreas.',
    questions: chosen.map((row) => {
      const orderedOptions = stableGameOrder(row.options.map((label, index) => ({
        label, key: `${row.stable_key}:${index}`
      })), `${gameDate}:options`);
      const options = orderedOptions.map((option, index) => ({ id: String.fromCharCode(97 + index), label: option.label }));
      const correctKey = `${row.stable_key}:${Number(row.correct_index)}`;
      return {
        id: row.id, topic: row.topic, prompt: row.prompt, options,
        correctOption: String.fromCharCode(97 + orderedOptions.findIndex((option) => option.key === correctKey)),
        explanation: row.explanation
      };
    })
  };
}

function restoreQuizChallenge(snapshot) {
  if (!snapshot || snapshot.version !== 1 || !Array.isArray(snapshot.questions) || snapshot.questions.length !== 5) {
    throw new Error('O desafio guardado não está disponível. Contacta a administração.');
  }
  return {
    type: 'quiz', title: 'Quiz relâmpago', subtitle: 'Cinco perguntas curtas de várias áreas.',
    questions: snapshot.questions
  };
}

async function loadQuestionBank(client) {
  const result = await client.query(
    `SELECT id, stable_key, topic, prompt, options, correct_index, explanation
       FROM impacta.game_questions
      WHERE is_active = TRUE
      ORDER BY stable_key`
  );
  return result.rows;
}

async function loadQuizSnapshot(client, userId, gameDate) {
  const result = await client.query(
    `SELECT question_snapshot FROM impacta.game_attempt_challenge_snapshots
      WHERE user_id = $1 AND game_date = $2 AND game_type = 'quiz'`,
    [userId, gameDate]
  );
  return result.rows[0]?.question_snapshot || null;
}

async function saveQuizSnapshot(client, userId, gameDate, challenge) {
  await client.query(
    `INSERT INTO impacta.game_attempt_challenge_snapshots
       (user_id, game_date, game_type, question_snapshot)
     VALUES ($1, $2, 'quiz', $3::jsonb)
     ON CONFLICT (user_id, game_date, game_type) DO NOTHING`,
    [userId, gameDate, JSON.stringify({ version: 1, questions: challenge.questions })]
  );
}

async function resolveExistingGameChallenge(client, gameType, gameDate, userId, row) {
  if (gameType === 'logic') return buildDailyLogic(gameDate);
  if (PUZZLE_GAME_TYPES.has(gameType)) return buildPuzzleChallenge(gameType, gameDate);
  const snapshot = row?.question_snapshot || await loadQuizSnapshot(client, userId, gameDate);
  if (snapshot) return restoreQuizChallenge(snapshot);
  const legacyChallenge = buildLegacyDailyQuiz(gameDate);
  await saveQuizSnapshot(client, userId, gameDate, legacyChallenge);
  return legacyChallenge;
}

function buildDailyLogic(gameDate) {
  const seed = Number.parseInt(gameHash(`${gameDate}:logic`).slice(0, 8), 16) >>> 0;
  let sequence;
  let answer;
  let delta;
  let explanation;
  switch (seed % 4) {
    case 0: {
      const start = 3 + ((seed >>> 4) % 16);
      delta = 2 + ((seed >>> 9) % 9);
      sequence = Array.from({ length: 5 }, (_value, index) => start + delta * index);
      answer = start + delta * 5;
      explanation = `A sequência aumenta sempre ${delta}.`;
      break;
    }
    case 1: {
      const offset = (seed >>> 5) % 6;
      sequence = Array.from({ length: 5 }, (_value, index) => (index + 1) ** 2 + offset).slice(0, 4);
      answer = 25 + offset;
      delta = 4;
      explanation = 'São quadrados consecutivos, todos com o mesmo valor somado.';
      break;
    }
    case 2: {
      const first = 1 + ((seed >>> 4) % 4);
      const second = 2 + ((seed >>> 8) % 5);
      sequence = [first, second];
      while (sequence.length < 5) sequence.push(sequence.at(-1) + sequence.at(-2));
      answer = sequence.at(-1) + sequence.at(-2);
      delta = Math.max(2, second);
      explanation = 'Cada termo é a soma dos dois termos anteriores.';
      break;
    }
    default: {
      const start = 18 + ((seed >>> 4) % 16);
      const rise = 2 + ((seed >>> 9) % 6);
      const fall = 1 + ((seed >>> 14) % 5);
      sequence = [start];
      for (let index = 1; index < 5; index += 1) {
        sequence.push(sequence.at(-1) + (index % 2 ? rise : -fall));
      }
      answer = sequence.at(-1) + rise;
      delta = rise + fall;
      explanation = `Alterna entre somar ${rise} e subtrair ${fall}; a seguir soma ${rise}.`;
    }
  }
  const candidates = [answer, answer + delta, answer - delta, answer + 2 * delta, answer - 2 * delta]
    .filter((value) => Number.isInteger(value) && value >= 0);
  const unique = [...new Set(candidates)];
  for (let offset = 3; unique.length < 4; offset += 1) unique.push(answer + delta * offset);
  const ordered = stableGameOrder(unique.slice(0, 4).map((value, index) => ({ value, key: `${index}:${value}` })), `${gameDate}:logic-options`);
  const options = ordered.map((item, index) => ({ id: String.fromCharCode(97 + index), label: String(item.value) }));
  return {
    type: 'logic', title: 'Desafio de lógica', subtitle: 'Encontra a regra e completa a sequência.',
    questions: [{
      id: 'daily-sequence', topic: 'Raciocínio',
      prompt: `Que número completa esta sequência? ${sequence.join(' · ')} · ?`,
      options,
      correctOption: String.fromCharCode(97 + ordered.findIndex((item) => item.value === answer)),
      explanation
    }]
  };
}

function buildGameChallenge(gameType, gameDate) {
  if (gameType === 'quiz') return buildLegacyDailyQuiz(gameDate);
  if (gameType === 'logic') return buildDailyLogic(gameDate);
  return buildPuzzleChallenge(gameType, gameDate);
}

function publicGameQuestion(question) {
  return { id: question.id, topic: question.topic, prompt: question.prompt, options: question.options };
}

function gameResultReview(challenge, answers) {
  return challenge.questions.map((question, index) => {
    const selected = question.options.find((option) => option.id === answers[index]);
    const correct = question.options.find((option) => option.id === question.correctOption);
    return {
      id: question.id, topic: question.topic, prompt: question.prompt,
      selectedOption: selected?.label || null, correctOption: correct?.label || '',
      isCorrect: answers[index] === question.correctOption, explanation: question.explanation
    };
  });
}

function gameAttemptPayload(challenge, row) {
  if (!row) return { status: 'not_started', answers: [] };
  const storedAnswers = Array.isArray(row.answers) ? row.answers : [];
  const questionCount = Number(row.question_count);
  const answers = PUZZLE_GAME_TYPES.has(challenge.type)
    ? storedAnswers.slice(0, 1).map((answer) => typeof answer === 'string' && answer.length <= 12000 ? answer : null)
    : Array.from({ length: questionCount }, (_value, index) =>
      typeof storedAnswers[index] === 'string' && /^[a-d]$/.test(storedAnswers[index])
        ? storedAnswers[index]
        : null
    );
  const complete = Boolean(row.completed_at);
  return {
    status: complete ? 'completed' : 'in_progress', answers,
    startedAt: row.started_at, completedAt: row.completed_at || null,
    score: row.score === null ? null : Number(row.score),
    correctCount: row.correct_count === null ? null : Number(row.correct_count),
    questionCount,
    durationMs: row.duration_ms === null ? null : Number(row.duration_ms),
    ...(complete && !PUZZLE_GAME_TYPES.has(challenge.type) ? { review: gameResultReview(challenge, answers) } : {})
  };
}

function normalizeFeedCategory(item) {
  if (typeof item !== 'string') return null;
  if (FEED_ROLE_FILTERS.has(item)) return item;
  if (!item.startsWith('area:')) return null;
  const area = item.slice(5).trim();
  if (FEED_AREA_KEYS.has(area)) return `area:${area}`;
  if (!area.startsWith('custom:')) return null;
  const term = area.slice(7).replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
  return term.length >= 2 ? `area:custom:${term}` : null;
}
const FEED_AREA_LEGACY_MATCH = Object.freeze({
  engineering_it: "translate(lower(COALESCE(u.academic_major, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc') ~ '(engenharia.*informatica|ciencias.*computacao|computer.*science|software.*engineering)'",
  economics: "translate(lower(COALESCE(u.academic_major, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc') ~ '(economia|economics|ciencias.*economicas)'",
  law: "translate(lower(COALESCE(u.academic_major, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc') ~ '(direito|law|ciencias.*juridicas)'"
});

function normalizeFeedFilters(value) {
  const categories = Array.isArray(value?.categories) ? value.categories : [];
  return {
    categories: [...new Set(categories.map(normalizeFeedCategory).filter(Boolean))].slice(0, 3),
    contentType: FEED_CONTENT_TYPES.has(value?.contentType) ? value.contentType : 'all'
  };
}

function isValidFeedFilters(value) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Array.isArray(value.categories) && value.categories.length <= 3 &&
    (value.contentType === undefined || FEED_CONTENT_TYPES.has(value.contentType)) &&
    value.categories.every((item) => normalizeFeedCategory(item) === item) &&
    new Set(value.categories).size === value.categories.length;
}

async function loadFeedFilters(client, userId) {
  const result = await client.query(
    'SELECT feed_filters FROM impacta.user_preferences WHERE user_id = $1', [userId]
  );
  return normalizeFeedFilters(result.rows[0]?.feed_filters);
}

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function readCookie(req, name) {
  const prefix = `${name}=`;
  const part = (req.headers.cookie || '').split(';').map((value) => value.trim()).find((value) => value.startsWith(prefix));
  if (!part) return '';
  try { return decodeURIComponent(part.slice(prefix.length)); } catch (_) { return ''; }
}

function proxySessionCookiePath() {
  if (process.env.NODE_ENV === 'production') return '';
  const configured = String(process.env.IMPACTA_PROXY_COOKIE_PATH || '/Impactaa/api').trim();
  return /^\/[A-Za-z0-9._/-]+$/.test(configured) && !configured.includes('..') ? configured : '';
}

function sessionCookie(token, maxAge, cookiePath) {
  const parts = [`${COOKIE}=${encodeURIComponent(token)}`, `Path=${cookiePath}`, 'HttpOnly', 'SameSite=Lax'];
  if (process.env.NODE_ENV === 'production') parts.push('Secure');
  if (maxAge !== undefined) parts.push(`Max-Age=${maxAge}`);
  return parts.join('; ');
}

function writeSessionCookie(res, token, maxAge) {
  const paths = ['/api'];
  const proxyPath = proxySessionCookiePath();
  if (proxyPath && proxyPath !== '/api') paths.push(proxyPath);
  res.setHeader('Set-Cookie', paths.map((cookiePath) => sessionCookie(token, maxAge, cookiePath)));
}

function tokenHash(token) {
  return crypto.createHash('sha256').update(token).digest();
}

function authTokenHash(token) {
  const pepper = process.env.AUTH_TOKEN_PEPPER;
  if (!pepper || pepper.length < 32) throw new Error('AUTH_TOKEN_PEPPER tem de ter pelo menos 32 caracteres.');
  return crypto.createHmac('sha256', pepper).update(token).digest();
}

function mfaEncryptionKey() {
  const configured = String(process.env.MFA_ENCRYPTION_KEY || '').trim();
  let key = Buffer.alloc(0);
  if (/^[0-9a-f]{64}$/i.test(configured)) key = Buffer.from(configured, 'hex');
  else if (configured) key = Buffer.from(configured, 'base64');
  if (key.length !== 32) {
    const error = new Error('A chave MFA_ENCRYPTION_KEY deve conter 32 bytes em Base64 ou 64 caracteres hexadecimais.');
    error.statusCode = 503;
    throw error;
  }
  return key;
}

function encryptMfaSecret(secret) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', mfaEncryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return { ciphertext, iv, authTag: cipher.getAuthTag() };
}

function decryptMfaSecret(row, pending = false) {
  const suffix = pending ? 'pending_' : '';
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm', mfaEncryptionKey(), row[`${suffix}secret_iv`]
  );
  decipher.setAuthTag(row[`${suffix}secret_auth_tag`]);
  return Buffer.concat([
    decipher.update(row[`${suffix}secret_ciphertext`]), decipher.final()
  ]).toString('utf8');
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32Encode(bytes) {
  let buffer = 0;
  let bits = 0;
  let output = '';
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(buffer >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(buffer << (5 - bits)) & 31];
  return output;
}

function base32Decode(value) {
  let buffer = 0;
  let bits = 0;
  const output = [];
  for (const character of String(value || '').toUpperCase().replace(/=+$/g, '')) {
    const digit = BASE32_ALPHABET.indexOf(character);
    if (digit < 0) throw new Error('Segredo TOTP inválido.');
    buffer = (buffer << 5) | digit;
    bits += 5;
    if (bits >= 8) {
      output.push((buffer >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(output);
}

function createTotp(secret, timestamp = Date.now()) {
  const counter = BigInt(Math.floor(timestamp / 30000));
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(counter);
  const digest = crypto.createHmac('sha1', base32Decode(secret)).update(message).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = ((digest[offset] & 0x7f) << 24) | (digest[offset + 1] << 16)
    | (digest[offset + 2] << 8) | digest[offset + 3];
  return String(binary % 1000000).padStart(6, '0');
}

function secureStringEqual(left, right) {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function verifyTotp(secret, value, timestamp = Date.now()) {
  const code = String(value || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(code)) return null;
  const currentCounter = Math.floor(timestamp / 30000);
  for (const window of [-1, 0, 1]) {
    const counter = currentCounter + window;
    if (counter >= 0 && secureStringEqual(code, createTotp(secret, timestamp + window * 30000))) return counter;
  }
  return null;
}

function normalizeRecoveryCode(value) {
  return String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function recoveryCodeHash(value) {
  return crypto.createHmac('sha256', mfaEncryptionKey())
    .update('impacta-mfa-recovery-v1:').update(normalizeRecoveryCode(value)).digest('hex');
}

function createRecoveryCodes() {
  return Array.from({ length: 10 }, () => {
    const raw = crypto.randomBytes(8).toString('hex').toUpperCase();
    return raw.match(/.{1,4}/g).join('-');
  });
}

function verifyTotpOrRecovery(row, value) {
  try {
    const secret = decryptMfaSecret(row);
    const totpCounter = verifyTotp(secret, value);
    if (totpCounter !== null && (row.last_totp_counter === null || row.last_totp_counter === undefined
      || totpCounter > Number(row.last_totp_counter))) {
      return { valid: true, totpCounter, recoveryHashes: row.recovery_code_hashes || [] };
    }
  } catch (error) {
    if (error.statusCode === 503) throw error;
    console.error('[Impacta MFA] Não foi possível validar o segredo TOTP guardado.');
    return { valid: false, recoveryHashes: row.recovery_code_hashes || [] };
  }
  const normalized = normalizeRecoveryCode(value);
  if (normalized.length < 16) return { valid: false, recoveryHashes: row.recovery_code_hashes || [] };
  const candidate = recoveryCodeHash(normalized);
  const hashes = row.recovery_code_hashes || [];
  const index = hashes.findIndex((stored) => secureStringEqual(stored, candidate));
  return index < 0
    ? { valid: false, recoveryHashes: hashes }
    : { valid: true, recoveryHashes: hashes.filter((_, itemIndex) => itemIndex !== index), usedRecovery: true };
}

async function readTotpReplayCounter(client, userId) {
  const result = await client.query(
    'SELECT last_totp_counter FROM impacta.user_two_factor_replay_counters WHERE user_id = $1', [userId]
  );
  return result.rows[0]?.last_totp_counter ?? null;
}

async function storeTotpReplayCounter(client, userId, counter) {
  if (counter === null || counter === undefined) return;
  await client.query(
    `INSERT INTO impacta.user_two_factor_replay_counters (user_id, last_totp_counter)
     VALUES ($1, $2)
     ON CONFLICT (user_id) DO UPDATE SET
       last_totp_counter = GREATEST(impacta.user_two_factor_replay_counters.last_totp_counter, EXCLUDED.last_totp_counter),
       updated_at = NOW()`, [userId, counter]
  );
}

async function clearTotpReplayCounter(client, userId) {
  await client.query('DELETE FROM impacta.user_two_factor_replay_counters WHERE user_id = $1', [userId]);
}

function twoFactorCookie(token, maxAge, cookiePath) {
  const parts = [`${TWO_FACTOR_COOKIE}=${encodeURIComponent(token)}`, `Path=${cookiePath}`, 'HttpOnly', 'SameSite=Lax'];
  if (process.env.NODE_ENV === 'production') parts.push('Secure');
  if (maxAge !== undefined) parts.push(`Max-Age=${maxAge}`);
  return parts.join('; ');
}

function writeTwoFactorCookie(res, token, maxAge = 300) {
  const paths = ['/api'];
  const proxyPath = proxySessionCookiePath();
  if (proxyPath && proxyPath !== '/api') paths.push(proxyPath);
  paths.forEach((cookiePath) => res.append('Set-Cookie', twoFactorCookie(token, maxAge, cookiePath)));
}

function totpProvisioningUri(secret, handle) {
  const label = encodeURIComponent(`Impactaao:${handle || 'utilizador'}`).replace('%3A', ':');
  const query = new URLSearchParams({ secret, issuer: 'Impactaao', algorithm: 'SHA1', digits: '6', period: '30' });
  return `otpauth://totp/${label}?${query.toString()}`;
}

async function verifyCurrentPassword(userId, password) {
  if (typeof password !== 'string' || password.length < 1 || password.length > 128) return false;
  const result = await authDatabase.query(
    'SELECT password_hash FROM impacta.user_credentials WHERE user_id = $1 LIMIT 1', [userId]
  );
  return result.rowCount > 0 && await argon2.verify(result.rows[0].password_hash, password).catch(() => false);
}

function escapeMail(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}

function getMailer() {
  const port = Number(process.env.SMTP_PORT || 587);
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASSWORD ||
      !process.env.SMTP_FROM_EMAIL || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('O serviço de email ainda não está configurado.');
  }
  if (!smtpTransport) {
    smtpTransport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
      requireTLS: port !== 465,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 20000
    });
  }
  return smtpTransport;
}

function frontendLink(page, token) {
  const configured = process.env.FRONTEND_URL || 'http://localhost/Impactaa/frontend/pages/';
  const url = new URL(page, configured.endsWith('/') ? configured : `${configured}/`);
  // Keep one-time credentials out of HTTP logs and Referer headers.
  url.hash = new URLSearchParams({ token }).toString();
  return url.toString();
}

async function createAuthToken(client, userId, purpose, requestIp) {
  const verification = purpose === 'email_verification';
  const token = crypto.randomBytes(32).toString('base64url');
  const hash = authTokenHash(token);
  const expiresAt = new Date(Date.now() + (verification ? 15 : 60) * 60 * 1000);
  await client.query(
    'DELETE FROM impacta.auth_tokens WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL',
    [userId, purpose]
  );
  await client.query(
    `INSERT INTO impacta.auth_tokens (user_id, purpose, token_hash, expires_at, request_ip)
     VALUES ($1, $2, $3, $4, $5)`,
    [userId, purpose, hash, expiresAt, requestIp || null]
  );
  return token;
}

async function sendAccountEmail({ email, name, token, purpose }) {
  const brandName = 'Impactaao';
  const senderName = 'IMPACTAAO';
  const verification = purpose === 'email_verification';
  const action = verification ? 'verify-email.html' : 'reset-password.html';
  const url = frontendLink(action, token);
  const safeName = escapeMail(name || 'colega');
  const subject = verification ? `Confirma o teu email na ${brandName}` : `Recupera a tua palavra-passe da ${brandName}`;
  const instruction = verification
    ? 'Abre a ligação segura abaixo e define uma palavra-passe para concluir o registo.'
    : 'Usa esta ligação para escolher uma nova palavra-passe.';
  const expiry = verification ? '15 minutos' : '1 hora';
  const text = `Olá ${name || 'colega'},\n\n${instruction}\n\n${url}\n\nEsta ligação expira em ${expiry}. Se não fizeste este pedido, ignora esta mensagem.`;
  await getMailer().sendMail({
    from: { name: senderName, address: process.env.SMTP_FROM_EMAIL },
    to: email,
    subject,
    text,
    html: `<main style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#211d4d"><h1>${brandName}</h1><p>Olá ${safeName},</p><p>${instruction}</p><p><a href="${escapeMail(url)}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#5548c9;color:#fff;text-decoration:none">${verification ? 'Concluir registo' : 'Criar nova palavra-passe'}</a></p><p>Esta ligação expira em ${expiry}. Se não fizeste este pedido, ignora esta mensagem.</p></main>`
  });
}

function rateLimitSubjectHash(action, subject) {
  const pepper = process.env.AUTH_TOKEN_PEPPER || 'impacta-development-rate-limit-v1';
  return crypto.createHmac('sha256', pepper)
    .update('impacta-rate-limit-v1\0').update(action).update('\0').update(subject).digest();
}

async function allowAuthRequest(req, limit = 5, action = 'auth', subject) {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const subjectHash = rateLimitSubjectHash(action, String(subject || ip).slice(0, 320));
  const result = await authDatabase.query(
    `INSERT INTO impacta.auth_rate_limits AS current
       (bucket, subject_hash, window_started_at, attempts, updated_at)
     VALUES ($1, $2, NOW(), 1, NOW())
     ON CONFLICT (bucket, subject_hash) DO UPDATE SET
       attempts = CASE
         WHEN current.window_started_at <= NOW() - INTERVAL '15 minutes' THEN 1
         ELSE LEAST(current.attempts + 1, $3)
       END,
       window_started_at = CASE
         WHEN current.window_started_at <= NOW() - INTERVAL '15 minutes' THEN NOW()
         ELSE current.window_started_at
       END,
       updated_at = NOW()
     RETURNING attempts`,
    [action, subjectHash, limit + 1]
  );
  const now = Date.now();
  if (now - lastAuthRateLimitCleanup > 60 * 60 * 1000) {
    lastAuthRateLimitCleanup = now;
    void authDatabase.query(
      "DELETE FROM impacta.auth_rate_limits WHERE window_started_at < NOW() - INTERVAL '2 days'"
    ).catch((error) => console.error('[Impacta security] Falha ao limpar limites expirados:', error.message));
  }
  return Number(result.rows[0]?.attempts || limit + 1) <= limit;
}

function initials(name) {
  return String(name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
}

function relativeTime(value) {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  if (seconds < 60) return 'Agora';
  if (seconds < 3600) return `Há ${Math.floor(seconds / 60)} min`;
  if (seconds < 86400) return `Há ${Math.floor(seconds / 3600)} h`;
  return new Intl.DateTimeFormat('pt-AO', { day: 'numeric', month: 'short' }).format(new Date(value));
}

function notificationActorFields(row) {
  if (['verification_update', 'system', 'achievement', 'report_update'].includes(row.type)) {
    return {
      actor: 'Equipa Impactaao',
      actor_name: 'Equipa Impactaao',
      actorUserId: null,
      actor_id: null,
      actorVerified: false,
      actor_is_verified: false,
      actorAvatarUrl: null,
      actor_avatar_media_id: null,
      handle: '',
      actor_handle: ''
    };
  }
  return {
    actor: row.actor_name || '',
    actorUserId: row.actor_id || null,
    actorVerified: Boolean(row.actor_is_verified),
    actorAvatarUrl: row.actor_avatar_media_id ? `/api/media/${row.actor_avatar_media_id}` : null,
    handle: row.actor_handle || ''
  };
}

function mapUser(row) {
  const name = row.display_name || '';
  const normalizedHandle = String(row.handle || '').replace(/^@/, '').trim();
  const isFounder = normalizedHandle.toLocaleLowerCase('pt') === 'abel.dengue';
  const storedIdentityLabel = String(row.identity_label || '').trim();
  const institution = row.institution_name || row.custom_institution_name || '';
  const place = [row.province, row.city].filter(Boolean).join(' · ');
  const profileDetails = row.profile_details && typeof row.profile_details === 'object' ? row.profile_details : {};
  const socialLinks = row.social_links && typeof row.social_links === 'object' ? row.social_links : {};
  return {
    id: row.id,
    institutionId: row.institution_id || null,
    customInstitutionName: row.custom_institution_name || '',
    customInstitutionProvince: row.custom_institution_province || '',
    name,
    handle: `@${normalizedHandle}`,
    initials: initials(name),
    avatarUrl: row.avatar_media_id ? `/api/media/${row.avatar_media_id}` : null,
    university: institution,
    uni: institution,
    faculty: row.academic_major || '',
    verified: Boolean(row.is_verified),
    isAdmin: Boolean(row.is_admin),
    roles: row.roles || [],
    bio: row.bio || '',
    followers: Number(row.followers_count || 0),
    following: Number(row.following_count || 0),
    posts: Number(row.posts_count || 0),
    role: row.account_type,
    title: '',
    academicYear: row.academic_year || '',
    city: row.city || '',
    province: row.province || '',
    preferredLang: ['pt-AO', 'en', 'fr'].includes(row.preferred_language) ? row.preferred_language : 'pt-AO',
    studyPrivacy: row.profile_visibility || 'public',
    location: place,
    socialLinks,
    showSocialLinks: Boolean(row.show_social_links),
    emailNotifications: row.email_notifications !== false,
    pushNotifications: row.push_notifications !== false,
    learningPreferences: row.learning_preferences && typeof row.learning_preferences === 'object'
      ? row.learning_preferences : {},
    feedFilters: normalizeFeedFilters(row.feed_filters),
    accessibilityPreferences: row.accessibility_preferences && typeof row.accessibility_preferences === 'object'
      ? row.accessibility_preferences : {},
    connectionMode: row.connection_mode === undefined ? undefined
      : (['automatic', 'save_data', 'full_quality'].includes(row.connection_mode)
        ? row.connection_mode : 'automatic'),
    identityLabel: isFounder
      ? 'Fundador do Impactaao'
      : (/^Fundador do Impacta(?:ao)?$/i.test(storedIdentityLabel) ? '' : storedIdentityLabel),
    department: profileDetails.department || '',
    teachingCourses: profileDetails.teachingCourses || '',
    officeHours: profileDetails.officeHours || '',
    degree: profileDetails.degree || '',
    contentArea: profileDetails.feedArea || '',
    isContentCreator: profileDetails.contentCreator === true,
    accountPaused: Boolean(row.account_paused_at),
    deletionScheduledFor: row.deletion_scheduled_for || null
  };
}

function mapPost(row) {
  const authorName = row.display_name || '';
  const mediaItems = Array.isArray(row.media_items) ? row.media_items.map((item) => ({
    id: item.id,
    mimeType: item.mimeType || '',
    mediaName: item.mediaName || '',
    sizeBytes: Number(item.sizeBytes || 0),
    status: item.status || null,
    url: item.status === 'ready' && item.id ? `/api/media/${item.id}` : null
  })) : [];
  const sharedMediaItems = Array.isArray(row.shared_media_items) ? row.shared_media_items.map((item) => ({
    id: item.id,
    mimeType: item.mimeType || '',
    mediaName: item.mediaName || '',
    sizeBytes: Number(item.sizeBytes || 0),
    status: item.status || null,
    url: item.status === 'ready' && item.id ? `/api/media/${item.id}` : null
  })) : [];
  const institution = row.institution_name || [row.province, row.city].filter(Boolean).join(' · ');
  const likes = Number(row.likes_count || 0);
  const comments = Number(row.comments_count || 0);
  const shares = Number(row.shares_count || 0);
  const materialDownloads = Number(row.material_downloads_count || 0);
  const materialReaders = Number(row.material_readers_count || 0);
  const materialOfflineSaves = Number(row.material_offline_count || 0);
  return {
    id: row.id,
    userId: row.author_id,
    institutionId: row.institution_id || null,
    userName: authorName,
    handle: `@${String(row.handle || '').replace(/^@/, '')}`,
    userUni: institution,
    userFaculty: row.academic_major || '',
    userInitials: initials(authorName),
    userAvatarUrl: row.avatar_media_id ? `/api/media/${row.avatar_media_id}` : null,
    verified: Boolean(row.is_verified),
    time: relativeTime(row.published_at || row.created_at),
    content: row.content || '',
    subject: row.subject_area || '',
    hashtags: row.hashtags || [],
    mediaType: !row.mime_type ? 'none'
      : row.mime_type.startsWith('video/') ? 'video'
        : row.mime_type.startsWith('image/') ? 'image'
          : row.mime_type.startsWith('audio/') ? 'audio'
            : ['application/pdf', 'application/epub+zip'].includes(row.mime_type) ? 'document' : 'file',
    mediaUrl: row.media_asset_id && row.media_status === 'ready' ? `/api/media/${row.media_asset_id}` : null,
    mediaAssetId: row.media_asset_id || null,
    mediaItems,
    mediaMimeType: row.mime_type || '',
    mediaSizeBytes: Number(row.media_size_bytes || 0),
    materialDownloads,
    materialReaders,
    materialOfflineSaves,
    mediaStatus: row.media_status || null,
    mediaPending: row.media_status === 'quarantined',
    mediaName: row.media_name || '',
    likes,
    comments,
    shares,
    engagement: Number(row.engagement_count ?? (likes + comments + shares + materialDownloads + materialReaders + materialOfflineSaves)),
    liked: Boolean(row.liked),
    saved: Boolean(row.saved),
    status: row.status,
    postType: row.post_type,
    visibility: row.visibility,
    createdAt: row.published_at || row.created_at,
    sharedFrom: row.shared_source_id ? {
      id: row.shared_source_id,
      userId: row.shared_author_id,
      userName: row.shared_author_name || '',
      handle: `@${String(row.shared_author_handle || '').replace(/^@/, '')}`,
      initials: initials(row.shared_author_name || ''),
      avatarUrl: row.shared_author_avatar_media_id ? `/api/media/${row.shared_author_avatar_media_id}` : null,
      verified: Boolean(row.shared_author_verified),
      institution: row.shared_author_institution || '',
      faculty: row.shared_author_academic_major || '',
      content: row.shared_content || '',
      subject: row.shared_subject || '',
      createdAt: row.shared_published_at || row.shared_created_at,
      mediaType: !row.shared_mime_type ? 'none'
        : row.shared_mime_type.startsWith('video/') ? 'video'
          : row.shared_mime_type.startsWith('image/') ? 'image'
            : row.shared_mime_type.startsWith('audio/') ? 'audio'
              : ['application/pdf', 'application/epub+zip'].includes(row.shared_mime_type) ? 'document' : 'file',
      mediaUrl: row.shared_media_asset_id ? `/api/media/${row.shared_media_asset_id}` : null,
      mediaAssetId: row.shared_media_asset_id || null,
      mediaItems: sharedMediaItems,
      mediaMimeType: row.shared_mime_type || '',
      mediaSizeBytes: Number(row.shared_media_size_bytes || 0),
      mediaName: row.shared_media_name || '',
      materialDownloads: Number(row.shared_material_downloads_count || 0),
      materialReaders: Number(row.shared_material_readers_count || 0),
      materialOfflineSaves: Number(row.shared_material_offline_count || 0)
    } : null
  };
}

async function userFromSession(req) {
  const token = readCookie(req, COOKIE);
  if (!token || token.length < 40 || token.length > 100) return null;
  const result = await authDatabase.query(
    `SELECT s.id AS session_id, s.user_id, u.status, u.suspended_until, u.deleted_at
       FROM impacta.user_sessions s
       JOIN impacta.users u ON u.id = s.user_id
      WHERE s.refresh_token_hash = $1
        AND s.revoked_at IS NULL
        AND s.expires_at > NOW()
      LIMIT 1`,
    [tokenHash(token)]
  );
  const session = result.rows[0];
  if (!session || session.status !== 'active' || session.deleted_at ||
      (session.suspended_until && new Date(session.suspended_until) > new Date())) return null;
  return { id: session.user_id, sessionId: session.session_id };
}

const requireUser = asyncRoute(async (req, res, next) => {
  const token = readCookie(req, COOKIE);
  const user = await userFromSession(req);
  if (!user) {
    writeSessionCookie(res, '', 0);
    return res.status(401).json({ error: 'Inicia sessão para continuares.' });
  }
  const proxyPath = proxySessionCookiePath();
  if (token && proxyPath && proxyPath !== '/api') {
    res.append('Set-Cookie', sessionCookie(token, undefined, proxyPath));
  }
  req.user = user;
  return next();
});

const requireAdmin = asyncRoute(async (req, res, next) => {
  const profile = await database.withUserTransaction(req.user.id, (client) => currentProfile(client, req.user.id));
  const hasAdminRole = profile?.isAdmin === true || profile?.roles?.includes('admin') === true;
  if (!hasAdminRole) return res.status(403).json({ error: 'Esta área é reservada à administração.' });
  // Rotina de acesso usa a sessão e o papel privilegiado persistido na base.
  // O email confirmado/configurado é validado no bootstrap inicial do papel, não em cada rota.
  if (process.env.NODE_ENV === 'production') {
    const mfa = await authDatabase.query(
      'SELECT enabled_at FROM impacta.user_two_factor_auth WHERE user_id = $1 LIMIT 1', [req.user.id]
    );
    if (!mfa.rows[0]?.enabled_at) {
      return res.status(403).json({ error: 'A administração exige autenticação em dois factores. Activa-a em Perfil > Segurança e volta a entrar.' });
    }
  }
  req.adminProfile = profile;
  return next();
});

function validId(value) {
  return UUID.test(String(value || ''));
}

function cleanText(value, maxLength) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

function adminPagination(req) {
  const rawPage = Number.parseInt(req.query?.page, 10);
  const rawPageSize = Number.parseInt(req.query?.pageSize, 10);
  const page = Number.isInteger(rawPage) ? Math.max(1, Math.min(100000, rawPage)) : 1;
  const pageSize = Number.isInteger(rawPageSize) ? Math.max(10, Math.min(100, rawPageSize)) : 50;
  return { page, pageSize, offset: (page - 1) * pageSize };
}

function adminPageResponse(rows, page) {
  const total = Number(rows[0]?.__total || 0);
  return {
    rows: rows.map((row) => {
      const { __total, ...data } = row;
      return data;
    }),
    pagination: {
      page: page.page, pageSize: page.pageSize, total,
      totalPages: Math.ceil(total / page.pageSize), hasNext: page.page * page.pageSize < total
    }
  };
}

async function writeAdminAudit(client, { actorUserId, action, targetType, targetId = null, reason = null, before = null, after = null }) {
  await client.query(
    `INSERT INTO impacta.administrative_audit_log
       (actor_user_id, action, target_type, target_id, reason, before_state, after_state)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb)`,
    [actorUserId, action, targetType, targetId, reason,
      before == null ? null : JSON.stringify(before), after == null ? null : JSON.stringify(after)]
  );
}

function announcementUrl(value, label) {
  const url = cleanText(value, 2048);
  if (!url) return '';
  if (url.startsWith('/') && !url.startsWith('//') && !url.includes('\\')) return url;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' && parsed.username === '' && parsed.password === '') return parsed.href;
  } catch (_) {
    // A mensagem abaixo é apresentada no formulário administrativo.
  }
  throw Object.assign(new Error(`${label}: usa um endereço HTTPS ou um caminho interno iniciado por /.`), { statusCode: 400 });
}

function announcementInput(body) {
  const title = cleanText(body?.title, 160);
  const content = cleanText(body?.body, 3000);
  const details = cleanText(body?.details, 12000);
  const imageUrl = announcementUrl(body?.imageUrl, 'Imagem');
  const ctaLabel = cleanText(body?.ctaLabel, 80);
  const ctaUrl = announcementUrl(body?.ctaUrl, 'Ligação do botão');
  const status = ['draft', 'published', 'archived'].includes(body?.status) ? body.status : 'draft';
  const parseDate = (value, fallback, label) => {
    if (value === '' || value == null) return fallback;
    const dateValue = new Date(value);
    if (!Number.isFinite(dateValue.getTime())) {
      throw Object.assign(new Error(`Indica uma data válida para ${label.toLocaleLowerCase('pt-AO')}.`), { statusCode: 400 });
    }
    return dateValue.toISOString();
  };
  const startsAt = parseDate(body?.startsAt, new Date().toISOString(), 'início');
  const endsAt = parseDate(body?.endsAt, null, 'fim');
  if (!title || !content) throw Object.assign(new Error('Preenche o título e a mensagem do aviso.'), { statusCode: 400 });
  if (Boolean(ctaLabel) !== Boolean(ctaUrl)) {
    throw Object.assign(new Error('Preenche o texto e a ligação do botão, ou deixa ambos vazios.'), { statusCode: 400 });
  }
  if (endsAt && new Date(endsAt) <= new Date(startsAt)) {
    throw Object.assign(new Error('A data de fim deve ser posterior à data de início.'), { statusCode: 400 });
  }
  const sortOrder = Number.parseInt(body?.sortOrder, 10);
  return {
    title, body: content, details, imageUrl, ctaLabel, ctaUrl, status, startsAt, endsAt,
    sortOrder: Number.isInteger(sortOrder) ? Math.max(-10000, Math.min(10000, sortOrder)) : 0
  };
}

const announcementSelect = `
  id, title, body, details, image_url AS "imageUrl", cta_label AS "ctaLabel",
  cta_url AS "ctaUrl", status, starts_at AS "startsAt", ends_at AS "endsAt",
  sort_order AS "sortOrder", created_at AS "createdAt", updated_at AS "updatedAt"`;

const informationPageSlugs = new Set([
  'privacy', 'terms', 'cookies', 'help', 'manuals', 'technical', 'support', 'developer'
]);
const informationPageSelect = `
  slug, title, summary, body, faq_items AS "faqItems", is_published AS "isPublished",
  version, updated_by AS "updatedBy", updated_at AS "updatedAt"`;

function informationPageInput(slug, body) {
  if (!informationPageSlugs.has(slug)) {
    throw Object.assign(new Error('Escolhe uma secção institucional válida.'), { statusCode: 400 });
  }
  if (Buffer.byteLength(JSON.stringify(body ?? {}), 'utf8') > 60 * 1024) {
    throw Object.assign(new Error('O conteúdo da página excede o limite de 60 KB.'), { statusCode: 413 });
  }
  const readText = (value, maximum, label, required = false) => {
    if (typeof value !== 'string') {
      throw Object.assign(new Error(`O campo ${label} é inválido.`), { statusCode: 400 });
    }
    const text = value.replace(/\u0000/g, '').trim();
    if ((required && !text) || text.length > maximum) {
      throw Object.assign(new Error(`Confirma o campo ${label} (máximo de ${maximum} caracteres).`), { statusCode: 400 });
    }
    return text;
  };
  const title = readText(body?.title, 160, 'título', true);
  const summary = readText(body?.summary, 500, 'resumo');
  const content = readText(body?.body, 40000, 'conteúdo');
  const rawFaqItems = body?.faqItems ?? [];
  if (!Array.isArray(rawFaqItems) || rawFaqItems.length > 50) {
    throw Object.assign(new Error('A secção pode ter no máximo 50 perguntas frequentes.'), { statusCode: 400 });
  }
  const faqItems = rawFaqItems.map((item) => ({
    question: readText(item?.question, 300, 'pergunta', true),
    answer: readText(item?.answer, 3000, 'resposta', true)
  }));
  if (slug === 'help' && faqItems.length === 0) {
    throw Object.assign(new Error('Adiciona pelo menos uma pergunta e resposta à secção de ajuda.'), { statusCode: 400 });
  }
  if (typeof body?.isPublished !== 'boolean') {
    throw Object.assign(new Error('Indica se esta secção fica publicada.'), { statusCode: 400 });
  }
  return { title, summary, body: content, faqItems, isPublished: body.isPublished };
}

async function queryUsers(client, currentUserId) {
  const result = await client.query(
    `SELECT u.id, u.handle, u.display_name, u.account_type, u.institution_id,
            u.custom_institution_name, u.custom_institution_province,
            u.academic_major, u.academic_year, u.province, u.city, u.bio,
            u.preferred_language, u.profile_visibility, u.avatar_media_id,
            u.identity_label, u.profile_details,
            u.is_verified, COALESCE(pref.show_social_links, FALSE) AS show_social_links,
            COALESCE(i.name, u.custom_institution_name) AS institution_name,
            (SELECT COALESCE(jsonb_object_agg(s.platform, s.url), '{}'::jsonb)
               FROM impacta.user_social_links s WHERE s.user_id = u.id) AS social_links,
            (SELECT COUNT(*) FROM impacta.follows f WHERE f.followed_id = u.id) AS followers_count,
            (SELECT COUNT(*) FROM impacta.follows f WHERE f.follower_id = u.id) AS following_count,
            (SELECT COUNT(*) FROM impacta.posts p WHERE p.author_id = u.id AND p.status = 'published' AND p.deleted_at IS NULL) AS posts_count,
            EXISTS (SELECT 1 FROM impacta.follows f WHERE f.follower_id = $1 AND f.followed_id = u.id) AS followed
       FROM impacta.users u
       LEFT JOIN impacta.institutions i ON i.id = u.institution_id
       LEFT JOIN impacta.user_preferences pref ON pref.user_id = u.id
      WHERE impacta.can_view_active_profile(u.id)
        AND (u.profile_visibility = 'public' OR u.id = $1)
      ORDER BY (u.id = $1) DESC, u.created_at DESC
      LIMIT 100`,
    [currentUserId]
  );
  return result.rows.map((row) => ({ ...mapUser(row), followed: Boolean(row.followed) }));
}

async function queryPosts(client, currentUserId, {
  type, limit = 40, query, hashtag, postId, offset = 0,
  sortBy = 'latest', followingOnly = false, publicOnly = false, excludeHiddenAuthors = false,
  feedFilters = { categories: [] }
} = {}) {
  const values = [currentUserId];
  const filters = [
    "p.status = 'published'",
    'p.deleted_at IS NULL',
    `(p.author_id = $1 OR p.visibility = 'public' OR
      (p.visibility = 'followers' AND EXISTS (
        SELECT 1 FROM impacta.follows f WHERE f.follower_id = $1 AND f.followed_id = p.author_id
      )) OR
      (p.visibility = 'community' AND EXISTS (
        SELECT 1 FROM impacta.community_memberships cm
         WHERE cm.community_id = p.community_id AND cm.user_id = $1 AND cm.status = 'active'
      )))`
  ];
  if (followingOnly) filters.push(`(p.author_id = $1 OR EXISTS (
    SELECT 1 FROM impacta.follows f WHERE f.follower_id = $1 AND f.followed_id = p.author_id
  ))`);
  if (publicOnly) filters.push("p.visibility = 'public'");
  if (excludeHiddenAuthors) filters.push(`NOT EXISTS (
    SELECT 1 FROM impacta.hidden_feed_users h
     WHERE h.user_id = $1
       AND (h.hidden_user_id = p.author_id OR h.hidden_user_id = sp.author_id)
  )`);
  const selectedCategories = normalizeFeedFilters(feedFilters).categories;
  const selectedAreas = selectedCategories.filter((item) => item.startsWith('area:'))
    .map((item) => item.slice('area:'.length));
  const selectedRoles = selectedCategories.filter((item) => item.startsWith('role:'))
    .map((item) => item.slice('role:'.length));
  const selectedContentType = normalizeFeedFilters(feedFilters).contentType;
  if (selectedAreas.length) {
    const areaKeys = selectedAreas.filter((area) => FEED_AREA_KEYS.has(area));
    const searchTerms = selectedAreas.flatMap((area) => area.startsWith('custom:')
      ? [area.slice('custom:'.length)] : (FEED_AREA_CATALOG[area] || []))
      .map((term) => term.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-AO'));
    values.push(areaKeys);
    const areaKeyParameter = values.length;
    values.push(searchTerms);
    const areaTermsParameter = values.length;
    const legacyAreaConditions = selectedAreas.map((area) => FEED_AREA_LEGACY_MATCH[area]).filter(Boolean);
    filters.push(`(u.profile_details->>'feedArea' = ANY($${areaKeyParameter}::text[])
      OR EXISTS (SELECT 1 FROM unnest($${areaTermsParameter}::text[]) AS area_term
        WHERE strpos(translate(lower(COALESCE(u.profile_details->>'feedArea', '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc'), lower(area_term)) > 0
           OR strpos(translate(lower(COALESCE(u.academic_major, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc'), lower(area_term)) > 0)
      ${legacyAreaConditions.length ? `OR (${legacyAreaConditions.join(' OR ')})` : ''})`);
  }
  if (selectedRoles.length) {
    const roleConditions = [];
    if (selectedRoles.includes('professor')) roleConditions.push("u.account_type = 'professor'");
    if (selectedRoles.includes('creator')) roleConditions.push("u.profile_details @> '{\"contentCreator\":true}'::jsonb");
    if (roleConditions.length) filters.push(`(${roleConditions.join(' OR ')})`);
  }
  if (selectedContentType === 'materials') {
    filters.push(`(p.post_type = 'resource' OR sp.post_type = 'resource' OR EXISTS (
      SELECT 1 FROM impacta.post_media format_pm
      JOIN impacta.media_assets format_media ON format_media.id = format_pm.media_asset_id
       WHERE format_pm.post_id IN (p.id, sp.id)
         AND format_media.status = 'ready'
         AND format_media.mime_type IN ('application/pdf', 'application/epub+zip')
    ))`);
  } else if (selectedContentType === 'photos') {
    filters.push(`EXISTS (
      SELECT 1 FROM impacta.post_media format_pm
      JOIN impacta.media_assets format_media ON format_media.id = format_pm.media_asset_id
       WHERE format_pm.post_id IN (p.id, sp.id)
         AND format_media.status = 'ready'
         AND format_media.mime_type LIKE 'image/%'
    )`);
  } else if (selectedContentType === 'videos') {
    filters.push(`EXISTS (
      SELECT 1 FROM impacta.post_media format_pm
      JOIN impacta.media_assets format_media ON format_media.id = format_pm.media_asset_id
       WHERE format_pm.post_id IN (p.id, sp.id)
         AND format_media.status = 'ready'
         AND format_media.mime_type LIKE 'video/%'
    )`);
  }
  if (type === 'reel') {
    filters.push("p.post_type = 'reel'");
    filters.push(`EXISTS (
      SELECT 1
        FROM impacta.post_media reel_pm
        JOIN impacta.media_assets reel_media ON reel_media.id = reel_pm.media_asset_id
       WHERE reel_pm.post_id = p.id
         AND reel_media.status = 'ready'
         AND reel_media.mime_type LIKE 'video/%'
    )`);
  }
  else if (type === 'resource') filters.push("p.post_type = 'resource'");
  else if (type === 'standard') filters.push("p.post_type IN ('standard','question','audio_note','poll')");
  if (query) {
    const searchTerm = String(query).trim();
    values.push(`%${searchTerm}%`);
    const textSearchParameter = values.length;
    values.push(`%${searchTerm.replace(/^#+/, '') || searchTerm}%`);
    const hashtagSearchParameter = values.length;
    filters.push(`(p.content ILIKE $${textSearchParameter} OR p.subject_area ILIKE $${textSearchParameter} OR EXISTS (
      SELECT 1 FROM impacta.post_hashtags ph JOIN impacta.hashtags h ON h.id = ph.hashtag_id
       WHERE ph.post_id = p.id AND h.tag ILIKE $${hashtagSearchParameter}
    ))`);
  }
  if (hashtag) {
    values.push(String(hashtag).replace(/^#+/, '').trim());
    filters.push(`EXISTS (
      SELECT 1 FROM impacta.post_hashtags ph JOIN impacta.hashtags h ON h.id = ph.hashtag_id
       WHERE ph.post_id = p.id AND LOWER(LTRIM(h.tag::text, '#')) = LOWER($${values.length})
    )`);
  }
  if (postId) {
    values.push(postId);
    filters.push(`p.id = $${values.length}`);
  }
  values.push(Math.min(100, Math.max(1, Number(limit) || 40)));
  values.push(Math.max(0, Number(offset) || 0));
  const result = await client.query(
    `SELECT p.id, p.author_id, p.shared_post_id, p.post_type, p.content, p.subject_area, p.visibility,
            p.status, p.created_at, p.published_at,
            u.handle, u.display_name, u.account_type, u.institution_id, u.academic_major, u.academic_year,
            u.province, u.city, u.avatar_media_id, u.is_verified,
            COALESCE(i.name, u.custom_institution_name) AS institution_name,
            activity.likes_count, activity.comments_count, activity.shares_count,
            activity.material_downloads_count, activity.material_readers_count, activity.material_offline_count,
            activity.engagement_count,
            EXISTS (SELECT 1 FROM impacta.post_likes l WHERE l.post_id = p.id AND l.user_id = $1) AS liked,
            EXISTS (SELECT 1 FROM impacta.bookmarks b WHERE b.post_id = p.id AND b.user_id = $1) AS saved,
            ARRAY(SELECT '#' || h.tag::text FROM impacta.post_hashtags ph
                   JOIN impacta.hashtags h ON h.id = ph.hashtag_id
                  WHERE ph.post_id = p.id ORDER BY h.tag::text) AS hashtags,
            COALESCE((SELECT json_agg(json_build_object(
              'id', m.id, 'mimeType', m.mime_type, 'mediaName', m.original_filename,
              'sizeBytes', m.size_bytes, 'status', m.status
            ) ORDER BY pm.sort_order, pm.created_at)
              FROM impacta.post_media pm
              JOIN impacta.media_assets m ON m.id = pm.media_asset_id
             WHERE pm.post_id = p.id AND m.status IN ('ready', 'quarantined', 'rejected')), '[]'::json) AS media_items,
            ma.id AS media_asset_id, ma.mime_type, ma.status AS media_status, ma.original_filename AS media_name,
            ma.size_bytes AS media_size_bytes,
            sp.id AS shared_source_id, sp.content AS shared_content, sp.subject_area AS shared_subject,
            sp.published_at AS shared_published_at, sp.created_at AS shared_created_at,
            su.id AS shared_author_id, su.display_name AS shared_author_name, su.handle AS shared_author_handle,
             su.avatar_media_id AS shared_author_avatar_media_id, su.is_verified AS shared_author_verified,
             su.academic_major AS shared_author_academic_major,
             COALESCE(si.name, su.custom_institution_name) AS shared_author_institution,
            COALESCE((SELECT json_agg(json_build_object(
              'id', sm.id, 'mimeType', sm.mime_type, 'mediaName', sm.original_filename,
              'sizeBytes', sm.size_bytes, 'status', sm.status
            ) ORDER BY spm.sort_order, spm.created_at)
              FROM impacta.post_media spm
              JOIN impacta.media_assets sm ON sm.id = spm.media_asset_id
             WHERE spm.post_id = sp.id AND sm.status = 'ready'), '[]'::json) AS shared_media_items,
            sma.id AS shared_media_asset_id, sma.mime_type AS shared_mime_type,
            sma.original_filename AS shared_media_name, sma.size_bytes AS shared_media_size_bytes,
            (SELECT COUNT(*) FROM impacta.post_material_events event WHERE event.post_id = sp.id AND event.event_type = 'download') AS shared_material_downloads_count,
            (SELECT COUNT(*) FROM impacta.post_material_events event WHERE event.post_id = sp.id AND event.event_type = 'read') AS shared_material_readers_count,
            (SELECT COUNT(*) FROM impacta.post_material_events event WHERE event.post_id = sp.id AND event.event_type = 'offline') AS shared_material_offline_count
       FROM impacta.posts p
       JOIN impacta.users u ON u.id = p.author_id
       LEFT JOIN impacta.institutions i ON i.id = u.institution_id
       LEFT JOIN impacta.posts sp ON sp.id = p.shared_post_id
       LEFT JOIN impacta.users su ON su.id = sp.author_id
       LEFT JOIN impacta.institutions si ON si.id = su.institution_id
       LEFT JOIN LATERAL (
         SELECT metrics.*,
                (metrics.likes_count + metrics.comments_count + metrics.shares_count +
                 metrics.material_downloads_count + metrics.material_readers_count + metrics.material_offline_count) AS engagement_count
           FROM (
             SELECT
               (SELECT COUNT(*) FROM impacta.post_likes l WHERE l.post_id = p.id) AS likes_count,
               (SELECT COUNT(*) FROM impacta.comments c WHERE c.post_id = p.id AND c.status = 'published' AND c.deleted_at IS NULL) AS comments_count,
               (SELECT COUNT(*) FROM impacta.post_share_events s WHERE s.post_id = COALESCE(p.shared_post_id, p.id)) AS shares_count,
               (SELECT COUNT(*) FROM impacta.post_material_events event WHERE event.post_id = p.id AND event.event_type = 'download') AS material_downloads_count,
               (SELECT COUNT(*) FROM impacta.post_material_events event WHERE event.post_id = p.id AND event.event_type = 'read') AS material_readers_count,
               (SELECT COUNT(*) FROM impacta.post_material_events event WHERE event.post_id = p.id AND event.event_type = 'offline') AS material_offline_count
           ) metrics
       ) activity ON TRUE
       LEFT JOIN LATERAL (
         SELECT m.id, m.status, m.mime_type, m.original_filename, m.size_bytes
           FROM impacta.post_media pm JOIN impacta.media_assets m ON m.id = pm.media_asset_id
          WHERE pm.post_id = p.id AND m.status IN ('ready', 'quarantined', 'rejected')
            AND (p.post_type <> 'reel' OR (m.status = 'ready' AND m.mime_type LIKE 'video/%'))
          ORDER BY pm.sort_order, pm.created_at LIMIT 1
       ) ma ON TRUE
       LEFT JOIN LATERAL (
         SELECT m.id, m.status, m.mime_type, m.original_filename, m.size_bytes
           FROM impacta.post_media pm JOIN impacta.media_assets m ON m.id = pm.media_asset_id
          WHERE pm.post_id = sp.id AND m.status = 'ready'
          ORDER BY pm.sort_order, pm.created_at LIMIT 1
       ) sma ON TRUE
      WHERE ${filters.join(' AND ')}
      ORDER BY ${sortBy === 'engagement' ? 'activity.engagement_count DESC,' : ''}
               p.published_at DESC NULLS LAST, p.created_at DESC, p.id DESC
      LIMIT $${values.length - 1} OFFSET $${values.length}`,
    values
  );
  return result.rows.map(mapPost);
}

const TOPIC_CATEGORY_RULES = [
  { name: 'Educação', terms: ['educ', 'ensino', 'exame', 'materialdeestudo', 'estud', 'curso', 'aula', 'escola', 'universidad', 'uan', 'isptec', 'calcul', 'matemat'] },
  { name: 'Economia', terms: ['econom', 'financ', 'contab', 'gestao', 'negocio', 'mercado', 'empreend', 'invest', 'banc', 'fiscal'] },
  { name: 'Direito', terms: ['direit', 'jurid', 'advog', 'legisl', 'tribunal', 'justic', 'constitu', 'penal', 'processual', 'forense'] },
  { name: 'Engenharia', terms: ['engenh', 'construc', 'arquitet', 'mecan', 'eletric', 'electr', 'robot', 'automacao', 'energia', 'civil'] },
  { name: 'Saúde', terms: ['saude', 'medic', 'enferm', 'farmac', 'psicolog', 'nutri', 'biomed', 'clinica', 'odont'] },
  { name: 'Tecnologia', terms: ['tecnolog', 'informat', 'comput', 'software', 'program', 'dados', 'inteligenciaartificial', 'ciber', 'digital'] },
  { name: 'Ciências', terms: ['cienc', 'fisic', 'quim', 'biolog', 'geolog', 'estatistic', 'pesquis'] },
  { name: 'Agricultura', terms: ['agric', 'agron', 'agro', 'veterin'] },
  { name: 'Humanidades', terms: ['historia', 'sociolog', 'filosof', 'politic', 'geograf', 'antropolog', 'relacoesinternacionais'] },
  { name: 'Artes e Comunicação', terms: ['arte', 'cultura', 'comunic', 'jornal', 'design', 'lingu', 'literat'] }
];

function normalizeTopicText(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function categoriesForTopic(row) {
  const subjectAreas = Array.isArray(row.subject_areas) ? row.subject_areas : [];
  const explicit = new Set(subjectAreas.map((area) => String(area || '').trim()).filter(Boolean));
  const normalized = normalizeTopicText(`${row.label || ''} ${subjectAreas.join(' ')}`);
  const matches = TOPIC_CATEGORY_RULES
    .filter((category) => category.terms.some((term) => normalized.includes(term)))
    .map((category) => category.name);
  for (const category of explicit) {
    const canonical = TOPIC_CATEGORY_RULES.find((item) => normalizeTopicText(item.name) === normalizeTopicText(category));
    if (canonical) matches.push(canonical.name);
  }
  return [...new Set(matches)].length ? [...new Set(matches)] : ['Outros'];
}

async function queryTrendingTopics(client) {
  const result = await client.query(
    `SELECT '#' || h.tag::text AS label, COUNT(DISTINCT p.id)::int AS topic_count,
            'publications'::text AS source,
            ARRAY_REMOVE(ARRAY_AGG(DISTINCT NULLIF(BTRIM(p.subject_area), '')), NULL) AS subject_areas
       FROM impacta.hashtags h
       JOIN impacta.post_hashtags ph ON ph.hashtag_id = h.id
       JOIN impacta.posts p ON p.id = ph.post_id
      WHERE p.status = 'published' AND p.deleted_at IS NULL AND p.visibility = 'public'
      GROUP BY h.id, h.tag
      ORDER BY topic_count DESC, label ASC
      LIMIT 10`
  );
  return result.rows;
}

async function queryInboxUnreadCounts(client, userId) {
  const result = await client.query(
    `SELECT
       (SELECT COUNT(*)
          FROM impacta.messages m
          JOIN impacta.conversation_participants cp ON cp.conversation_id = m.conversation_id
          JOIN impacta.conversations c ON c.id = cp.conversation_id
         WHERE cp.user_id = $1 AND cp.left_at IS NULL AND c.deleted_at IS NULL
           AND m.deleted_at IS NULL AND m.sender_id <> $1
           AND m.created_at > COALESCE(cp.last_read_at, cp.joined_at)) AS messages,
       (SELECT COUNT(*) FROM impacta.notifications n
         WHERE n.user_id = $1 AND n.read_at IS NULL) AS notifications,
       (SELECT COUNT(*) FROM impacta.notifications n
         WHERE n.user_id = $1 AND n.type = 'mention' AND n.read_at IS NULL) AS mentions`,
    [userId]
  );
  return {
    messages: Number(result.rows[0]?.messages || 0),
    notifications: Number(result.rows[0]?.notifications || 0),
    mentions: Number(result.rows[0]?.mentions || 0)
  };
}

async function currentProfile(client, userId) {
  const result = await client.query(
    `SELECT u.id, u.handle, u.display_name, u.account_type, u.institution_id,
            u.custom_institution_name, u.custom_institution_province,
            u.academic_major, u.academic_year, u.province, u.city, u.bio,
            u.preferred_language, u.profile_visibility, u.avatar_media_id,
            u.identity_label, u.profile_details, u.account_paused_at,
            u.deletion_scheduled_for, pref.show_social_links,
            pref.email_notifications, pref.push_notifications, pref.connection_mode,
            pref.learning_preferences, pref.accessibility_preferences, pref.feed_filters,
            u.is_verified, COALESCE(i.name, u.custom_institution_name) AS institution_name,
            (SELECT COALESCE(jsonb_object_agg(s.platform, s.url), '{}'::jsonb)
               FROM impacta.user_social_links s WHERE s.user_id = u.id) AS social_links,
            impacta.has_privileged_role('admin') AS is_admin,
            ARRAY(SELECT r.role FROM impacta.privileged_role_assignments r
                   WHERE r.user_id = u.id AND r.revoked_at IS NULL ORDER BY r.role) AS roles,
            (SELECT COUNT(*) FROM impacta.follows f WHERE f.followed_id = u.id) AS followers_count,
            (SELECT COUNT(*) FROM impacta.follows f WHERE f.follower_id = u.id) AS following_count,
            (SELECT COUNT(*) FROM impacta.posts p WHERE p.author_id = u.id AND p.status = 'published' AND p.deleted_at IS NULL) AS posts_count
       FROM impacta.users u
       LEFT JOIN impacta.institutions i ON i.id = u.institution_id
       LEFT JOIN impacta.user_preferences pref ON pref.user_id = u.id
      WHERE u.id = $1 AND impacta.can_view_active_profile(u.id)`,
    [userId]
  );
  if (!result.rowCount) return null;
  return mapUser(result.rows[0]);
}

router.get('/health/live', (_req, res) => {
  res.json({ status: 'online' });
});

router.get('/health', asyncRoute(async (req, res) => {
  const result = await database.query('SELECT current_database() AS database, NOW() AS checked_at');
  if (process.env.NODE_ENV === 'production') return res.json({ status: 'online' });
  return res.json({
    status: 'online', database: result.rows[0].database, checkedAt: result.rows[0].checked_at,
    mediaProcessor: req.app.locals.mediaWorkerReady ? 'online' : 'offline'
  });
}));

router.post('/auth/login', asyncRoute(async (req, res) => {
  if (!await allowAuthRequest(req, 10, 'login')) {
    return res.status(429).json({ error: 'Muitas tentativas. Aguarda alguns minutos e tenta novamente.' });
  }
  const ip = req.ip || req.socket.remoteAddress || 'unknown';

  const email = cleanText(req.body?.email, 254).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!email || !password || password.length > 128) return res.status(400).json({ error: 'Indica o email e a palavra-passe.' });

  const result = await authDatabase.query(
    `SELECT c.user_id, c.password_hash, c.email_verified_at,
            u.status, u.suspended_until, u.deleted_at
       FROM impacta.user_credentials c
       JOIN impacta.users u ON u.id = c.user_id
      WHERE c.email = $1 LIMIT 1`,
    [email]
  );
  const account = result.rows[0];
  const passwordHash = account?.password_hash || await dummyPasswordHash;
  const passwordMatches = await argon2.verify(passwordHash, password).catch(() => false);
  if (!account || !passwordMatches || account.status !== 'active' || !account.email_verified_at || account.deleted_at ||
      (account.suspended_until && new Date(account.suspended_until) > new Date())) {
    return res.status(401).json({ error: 'Email ou palavra-passe incorrectos.' });
  }

  const mfa = await authDatabase.query(
    'SELECT enabled_at FROM impacta.user_two_factor_auth WHERE user_id = $1 LIMIT 1', [account.user_id]
  );
  if (mfa.rows[0]?.enabled_at) {
    try { mfaEncryptionKey(); } catch (_) {
      return res.status(503).json({ error: 'A verificação em dois factores não está disponível neste servidor.' });
    }
    const challenge = crypto.randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);
    await authDatabase.query('DELETE FROM impacta.user_two_factor_challenges WHERE expires_at <= NOW() OR consumed_at IS NOT NULL');
    await authDatabase.query(
      `INSERT INTO impacta.user_two_factor_challenges
         (user_id, challenge_hash, remember, request_ip, user_agent, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [account.user_id, tokenHash(challenge), req.body?.remember === true,
        req.ip || req.socket.remoteAddress || null, cleanText(req.get('user-agent'), 1000), expiresAt]
    );
    writeSessionCookie(res, '', 0);
    writeTwoFactorCookie(res, challenge, 300);
    return res.status(202).json({ twoFactorRequired: true, expiresIn: 300 });
  }

  const token = crypto.randomBytes(32).toString('base64url');
  const remember = req.body?.remember === true;
  const sessionSeconds = remember ? SESSION_DAYS * 24 * 60 * 60 : 12 * 60 * 60;
  const expiresAt = new Date(Date.now() + sessionSeconds * 1000);
  await authDatabase.query(
    `INSERT INTO impacta.user_sessions (user_id, refresh_token_hash, ip_address, user_agent, device_name, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [account.user_id, tokenHash(token), ip, cleanText(req.get('user-agent'), 1000), 'Navegador', expiresAt]
  );
  writeSessionCookie(res, token, remember ? sessionSeconds : undefined);
  writeTwoFactorCookie(res, '', 0);
  const profile = await database.withUserTransaction(account.user_id, (client) => currentProfile(client, account.user_id));
  return res.json({ user: profile });
}));

router.post('/auth/2fa/verify', asyncRoute(async (req, res) => {
  if (!await allowAuthRequest(req, 8, 'two-factor-login')) {
    return res.status(429).json({ error: 'Fizeste demasiadas tentativas. Aguarda 15 minutos e tenta novamente.' });
  }
  const challenge = readCookie(req, TWO_FACTOR_COOKIE);
  if (challenge.length < 40 || challenge.length > 100) {
    writeTwoFactorCookie(res, '', 0);
    return res.status(401).json({ error: 'A etapa de verificação expirou. Inicia sessão novamente.' });
  }
  try { mfaEncryptionKey(); } catch (_) {
    return res.status(503).json({ error: 'A verificação em dois factores não está disponível neste servidor.' });
  }

  const client = await authDatabase.pool.connect();
  let session = null;
  let failure = null;
  let clearChallenge = false;
  try {
    await client.query('BEGIN');
    const challengeResult = await client.query(
      `SELECT challenge.id, challenge.user_id, challenge.remember, challenge.request_ip,
              challenge.user_agent, challenge.attempts, u.status, u.suspended_until, u.deleted_at,
              credentials.email_verified_at
         FROM impacta.user_two_factor_challenges challenge
         JOIN impacta.users u ON u.id = challenge.user_id
         JOIN impacta.user_credentials credentials ON credentials.user_id = u.id
        WHERE challenge.challenge_hash = $1 AND challenge.consumed_at IS NULL
          AND challenge.expires_at > NOW() AND challenge.attempts < 5
        FOR UPDATE OF challenge, u`, [tokenHash(challenge)]
    );
    const pending = challengeResult.rows[0];
    if (!pending || pending.status !== 'active' || pending.deleted_at || !pending.email_verified_at ||
        (pending.suspended_until && new Date(pending.suspended_until) > new Date())) {
      await client.query('ROLLBACK');
      writeTwoFactorCookie(res, '', 0);
      return res.status(401).json({ error: 'A etapa de verificação expirou. Inicia sessão novamente.' });
    }
    const mfaResult = await client.query(
      'SELECT * FROM impacta.user_two_factor_auth WHERE user_id = $1 FOR UPDATE', [pending.user_id]
    );
    const mfa = mfaResult.rows[0];
    if (!mfa?.enabled_at || !mfa.secret_ciphertext) {
      await client.query('ROLLBACK');
      writeTwoFactorCookie(res, '', 0);
      return res.status(401).json({ error: 'A verificação em dois factores já não está activa. Inicia sessão novamente.' });
    }
    if (mfa.locked_until && new Date(mfa.locked_until) > new Date()) {
      await client.query('ROLLBACK');
      return res.status(429).json({ error: 'A verificação está temporariamente bloqueada. Aguarda 15 minutos.' });
    }

    const lastTotpCounter = await readTotpReplayCounter(client, pending.user_id);
    const checked = verifyTotpOrRecovery({ ...mfa, last_totp_counter: lastTotpCounter }, req.body?.code);
    if (!checked.valid) {
      const failures = Math.min(10, Number(mfa.failed_attempts || 0) + 1);
      const attempts = Number(pending.attempts || 0) + 1;
      await client.query(
        `UPDATE impacta.user_two_factor_auth SET failed_attempts = $2,
           locked_until = CASE WHEN $2 >= 5 THEN NOW() + INTERVAL '15 minutes' ELSE NULL END,
           updated_at = NOW() WHERE user_id = $1`, [pending.user_id, failures]
      );
      await client.query(
        `UPDATE impacta.user_two_factor_challenges SET attempts = $2,
           consumed_at = CASE WHEN $2 >= 5 THEN NOW() ELSE consumed_at END WHERE id = $1`,
        [pending.id, attempts]
      );
      await client.query('COMMIT');
      failure = 'O código não é válido. Confirma o código actual na aplicação autenticadora e tenta novamente.';
      clearChallenge = attempts >= 5;
    } else {
      const sessionToken = crypto.randomBytes(32).toString('base64url');
      const sessionSeconds = pending.remember ? SESSION_DAYS * 24 * 60 * 60 : 12 * 60 * 60;
      const expiresAt = new Date(Date.now() + sessionSeconds * 1000);
      await client.query(
        `UPDATE impacta.user_two_factor_auth SET recovery_code_hashes = $2,
           failed_attempts = 0, locked_until = NULL, updated_at = NOW() WHERE user_id = $1`,
        [pending.user_id, checked.recoveryHashes]
      );
      await storeTotpReplayCounter(client, pending.user_id, checked.totpCounter);
      await client.query('UPDATE impacta.user_two_factor_challenges SET consumed_at = NOW() WHERE id = $1', [pending.id]);
      await client.query(
        `INSERT INTO impacta.user_sessions
           (user_id, refresh_token_hash, ip_address, user_agent, device_name, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [pending.user_id, tokenHash(sessionToken), pending.request_ip || req.ip || null,
          pending.user_agent || cleanText(req.get('user-agent'), 1000), 'Navegador', expiresAt]
      );
      await client.query('COMMIT');
      session = { token: sessionToken, maxAge: pending.remember ? sessionSeconds : undefined, userId: pending.user_id };
      clearChallenge = true;
    }
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (_) { /* Mantém o erro original. */ }
    throw error;
  } finally {
    client.release();
  }

  if (clearChallenge) writeTwoFactorCookie(res, '', 0);
  if (failure) return res.status(401).json({ error: failure });
  writeSessionCookie(res, session.token, session.maxAge);
  const profile = await database.withUserTransaction(session.userId, (dbClient) => currentProfile(dbClient, session.userId));
  return res.json({ user: profile });
}));

router.post('/auth/2fa/cancel', asyncRoute(async (req, res) => {
  const challenge = readCookie(req, TWO_FACTOR_COOKIE);
  if (challenge.length >= 40 && challenge.length <= 100) {
    await authDatabase.query(
      'UPDATE impacta.user_two_factor_challenges SET consumed_at = NOW() WHERE challenge_hash = $1 AND consumed_at IS NULL',
      [tokenHash(challenge)]
    );
  }
  writeTwoFactorCookie(res, '', 0);
  res.status(204).end();
}));

router.post('/auth/signup', asyncRoute(async (req, res) => {
  if (!await allowAuthRequest(req, 4, 'signup')) return res.status(429).json({ error: 'Fizeste vários pedidos. Aguarda um pouco e tenta novamente.' });
  const displayName = cleanText(req.body?.displayName, 150);
  const handle = cleanText(req.body?.handle, 30).toLowerCase();
  const email = cleanText(req.body?.email, 254).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const accountType = ['student', 'professor', 'creator'].includes(req.body?.accountType) ? req.body.accountType : '';
  const address = cleanText(req.body?.address, 120);
  if (displayName.length < 2 || !/^[a-z0-9._]{3,30}$/.test(handle) ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || !accountType ||
      password.length < 12 || password.length > 128 || req.body?.terms !== true) {
    return res.status(400).json({ error: 'Confirma os dados, aceita os termos e usa uma palavra-passe com pelo menos 12 caracteres.' });
  }
  const configuredAdminEmail = String(process.env.IMPACTA_ADMIN_EMAIL || '').trim().toLowerCase();
  if (handle === 'abel.dengue' && (!configuredAdminEmail || email !== configuredAdminEmail)) {
    return res.status(400).json({ error: 'Confirma os dados e tenta novamente.' });
  }
  if (!await allowAuthRequest(req, 3, 'signup-email', email)) {
    return res.status(202).json({ message: 'Se existir um pedido por confirmar com esse email, vais receber instruções.', emailSent: true });
  }
  try {
    if (!process.env.AUTH_TOKEN_PEPPER || process.env.AUTH_TOKEN_PEPPER.length < 32) throw new Error('Token de email não configurado.');
    await getMailer().verify();
  } catch (_) {
    return res.status(503).json({ error: 'O registo por email ainda não está configurado no servidor.' });
  }

  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  const client = await authDatabase.pool.connect();
  let token;
  try {
    await client.query('BEGIN');
    const created = await client.query(
      `INSERT INTO impacta.users (handle, display_name, account_type, country_code, city, preferred_language, profile_visibility)
       VALUES ($1, $2, $3, 'AO', NULLIF($4, ''), 'pt-AO', 'public') RETURNING id`,
      [handle, displayName, accountType, address]
    );
    const userId = created.rows[0].id;
    await client.query(
      'INSERT INTO impacta.user_credentials (user_id, email, password_hash) VALUES ($1, $2, $3)',
      [userId, email, passwordHash]
    );
    token = await createAuthToken(client, userId, 'email_verification', req.ip || req.socket.remoteAddress);
    await client.query('COMMIT');
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (_) { /* Mantém o erro original. */ }
    if (error.code === '23505') {
      return res.status(202).json({ message: 'Se o registo puder ser concluído, receberás uma ligação segura por email. Se já tiveres conta, inicia sessão ou pede a recuperação da palavra-passe.' });
    }
    throw error;
  } finally {
    client.release();
  }

  void sendAccountEmail({ email, name: displayName, token, purpose: 'email_verification' })
    .catch((error) => console.error('[Impacta email] Falha ao enviar confirmação:', error.code || error.name));
  return res.status(202).json({ message: 'Se o registo puder ser concluído, receberás uma ligação segura por email. Se já tiveres conta, inicia sessão ou pede a recuperação da palavra-passe.' });
}));

router.post('/auth/verification/resend', asyncRoute(async (req, res) => {
  if (!await allowAuthRequest(req, 5, 'verification-resend')) return res.status(429).json({ error: 'Fizeste vários pedidos. Aguarda um pouco e tenta novamente.' });
  const email = cleanText(req.body?.email, 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return res.status(400).json({ error: 'Indica um email válido.' });
  if (!await allowAuthRequest(req, 3, 'verification-resend-email', email)) {
    return res.status(202).json({ message: 'Se existir uma conta por confirmar com esse email, vais receber uma nova mensagem.' });
  }
  try {
    if (!process.env.AUTH_TOKEN_PEPPER || process.env.AUTH_TOKEN_PEPPER.length < 32) throw new Error('Token de email não configurado.');
    await getMailer().verify();
  } catch (_) {
    return res.status(503).json({ error: 'O serviço de email ainda não está configurado.' });
  }
  const result = await authDatabase.query(
    `SELECT c.user_id, c.email
       FROM impacta.user_credentials c JOIN impacta.users u ON u.id = c.user_id
      WHERE c.email = $1 AND c.email_verified_at IS NULL AND u.status = 'pending_verification' LIMIT 1`, [email]
  );
  if (result.rowCount) {
    const client = await authDatabase.pool.connect();
    let token;
    try {
      await client.query('BEGIN');
      token = await createAuthToken(client, result.rows[0].user_id, 'email_verification', req.ip || req.socket.remoteAddress);
      await client.query('COMMIT');
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch (_) { /* Mantém o erro original. */ }
      throw error;
    } finally {
      client.release();
    }
    void sendAccountEmail({ email: result.rows[0].email, token, purpose: 'email_verification' })
      .catch((error) => console.error('[Impacta email] Falha ao reenviar confirmação:', error.code || error.name));
  }
  return res.status(202).json({ message: 'Se existir uma conta por confirmar com esse email, vais receber uma nova mensagem.' });
}));

router.post('/auth/email/verify', asyncRoute(async (req, res) => {
  if (!await allowAuthRequest(req, 8, 'verification-link')) return res.status(429).json({ error: 'Fizeste demasiadas tentativas. Aguarda 15 minutos e tenta novamente.' });
  const token = cleanText(req.body?.token, 100);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!/^[A-Za-z0-9_-]{43}$/.test(token) || password.length < 12 || password.length > 128) {
    return res.status(400).json({ error: 'A ligação é inválida ou a palavra-passe não tem pelo menos 12 caracteres.' });
  }
  let digest;
  try { digest = authTokenHash(token); } catch (_) { return res.status(503).json({ error: 'A confirmação por email ainda não está configurada.' }); }
  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  const client = await authDatabase.pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `SELECT t.id AS token_id, u.id AS user_id
         FROM impacta.auth_tokens t
         JOIN impacta.users u ON u.id = t.user_id
         JOIN impacta.user_credentials c ON c.user_id = u.id
        WHERE t.token_hash = $1 AND t.purpose = 'email_verification'
          AND t.used_at IS NULL AND t.expires_at > NOW()
          AND u.status = 'pending_verification' AND c.email_verified_at IS NULL
        FOR UPDATE OF t, u, c`, [digest]
    );
    const account = result.rows[0];
    if (!account) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'A ligação de confirmação é inválida ou expirou.' });
    }
    await client.query('UPDATE impacta.auth_tokens SET used_at = NOW() WHERE id = $1', [account.token_id]);
    await client.query(
      'UPDATE impacta.user_credentials SET password_hash = $1, password_changed_at = NOW(), email_verified_at = NOW() WHERE user_id = $2',
      [passwordHash, account.user_id]
    );
    await client.query("UPDATE impacta.users SET status = 'active' WHERE id = $1", [account.user_id]);
    await client.query('COMMIT');
    return res.json({ message: 'Email confirmado. Já podes entrar na Impactaao.' });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (_) { /* Mantém o erro original. */ }
    throw error;
  } finally {
    client.release();
  }
}));

router.post('/auth/password/forgot', asyncRoute(async (req, res) => {
  if (!await allowAuthRequest(req, 5, 'password-forgot')) return res.status(429).json({ error: 'Fizeste vários pedidos. Aguarda um pouco e tenta novamente.' });
  const email = cleanText(req.body?.email, 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return res.status(400).json({ error: 'Indica um email válido.' });
  if (!await allowAuthRequest(req, 3, 'password-forgot-email', email)) {
    return res.status(202).json({ message: 'Se existir uma conta com esse email, vais receber instruções para recuperar o acesso.' });
  }
  try {
    if (!process.env.AUTH_TOKEN_PEPPER || process.env.AUTH_TOKEN_PEPPER.length < 32) throw new Error('Token de email não configurado.');
    await getMailer().verify();
  } catch (_) {
    return res.status(503).json({ error: 'A recuperação por email ainda não está configurada no servidor.' });
  }
  const account = await authDatabase.query(
    `SELECT c.user_id, c.email
       FROM impacta.user_credentials c JOIN impacta.users u ON u.id = c.user_id
      WHERE c.email = $1 AND c.email_verified_at IS NOT NULL
        AND u.status = 'active' AND u.deleted_at IS NULL LIMIT 1`, [email]
  );
  if (account.rowCount) {
    const client = await authDatabase.pool.connect();
    let token;
    try {
      await client.query('BEGIN');
      token = await createAuthToken(client, account.rows[0].user_id, 'password_reset', req.ip || req.socket.remoteAddress);
      await client.query('COMMIT');
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch (_) { /* Mantém o erro original. */ }
      throw error;
    } finally {
      client.release();
    }
    void sendAccountEmail({ email: account.rows[0].email, token, purpose: 'password_reset' })
      .catch((error) => console.error('[Impacta email] Falha ao enviar recuperação:', error.code || error.name));
  }
  return res.status(202).json({ message: 'Se existir uma conta com esse email, vais receber instruções para recuperar o acesso.' });
}));

router.post('/auth/password/reset', asyncRoute(async (req, res) => {
  if (!await allowAuthRequest(req, 8, 'password-reset')) return res.status(429).json({ error: 'Fizeste vários pedidos. Aguarda um pouco e tenta novamente.' });
  const token = cleanText(req.body?.token, 100);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token) || password.length < 12 || password.length > 128) {
    return res.status(400).json({ error: 'A ligação é inválida ou a palavra-passe não tem pelo menos 12 caracteres.' });
  }
  let digest;
  try { digest = authTokenHash(token); } catch (_) { return res.status(503).json({ error: 'A recuperação ainda não está configurada.' }); }
  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  const client = await authDatabase.pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `SELECT t.id AS token_id, u.id AS user_id
         FROM impacta.auth_tokens t JOIN impacta.users u ON u.id = t.user_id
        WHERE t.token_hash = $1 AND t.purpose = 'password_reset'
          AND t.used_at IS NULL AND t.expires_at > NOW()
          AND u.status = 'active' AND u.deleted_at IS NULL
        FOR UPDATE OF t, u`, [digest]
    );
    const account = result.rows[0];
    if (!account) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'A ligação é inválida ou expirou. Pede uma nova.' });
    }
    await client.query('UPDATE impacta.auth_tokens SET used_at = NOW() WHERE id = $1', [account.token_id]);
    await client.query('UPDATE impacta.user_credentials SET password_hash = $1, password_changed_at = NOW() WHERE user_id = $2', [passwordHash, account.user_id]);
    await client.query('UPDATE impacta.user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [account.user_id]);
    await client.query('COMMIT');
    return res.json({ message: 'Palavra-passe alterada. Entra novamente com os teus novos dados.' });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (_) { /* Mantém o erro original. */ }
    throw error;
  } finally {
    client.release();
  }
}));

router.post('/auth/logout', asyncRoute(async (req, res) => {
  const token = readCookie(req, COOKIE);
  const challenge = readCookie(req, TWO_FACTOR_COOKIE);
  if (token) await authDatabase.query(
    `UPDATE impacta.user_sessions SET revoked_at = NOW()
      WHERE refresh_token_hash = $1 AND revoked_at IS NULL`, [tokenHash(token)]
  );
  if (challenge.length >= 40 && challenge.length <= 100) await authDatabase.query(
    `UPDATE impacta.user_two_factor_challenges SET consumed_at = NOW()
      WHERE challenge_hash = $1 AND consumed_at IS NULL`, [tokenHash(challenge)]
  );
  writeSessionCookie(res, '', 0);
  writeTwoFactorCookie(res, '', 0);
  res.status(204).end();
}));

router.get('/auth/me', requireUser, asyncRoute(async (req, res) => {
  const user = await database.withUserTransaction(req.user.id, (client) => currentProfile(client, req.user.id));
  if (!user) return res.status(401).json({ error: 'A tua sessão já não está activa.' });
  return res.json({ user });
}));

router.get('/security/two-factor', requireUser, asyncRoute(async (req, res) => {
  const status = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(
      `SELECT enabled_at, pending_expires_at, cardinality(recovery_code_hashes)::int AS recovery_codes_remaining
         FROM impacta.user_two_factor_auth WHERE user_id = $1`, [req.user.id]
    );
    const row = result.rows[0];
    return {
      enabled: Boolean(row?.enabled_at),
      pending: Boolean(row?.pending_expires_at && new Date(row.pending_expires_at) > new Date()),
      recoveryCodesRemaining: Number(row?.recovery_codes_remaining || 0)
    };
  });
  res.json(status);
}));

router.post('/security/two-factor/enroll', requireUser, asyncRoute(async (req, res) => {
  if (!await allowAuthRequest(req, 6, 'mfa-enroll')) return res.status(429).json({ error: 'Fizeste demasiados pedidos. Aguarda 15 minutos.' });
  try { mfaEncryptionKey(); } catch (_) {
    return res.status(503).json({ error: 'O servidor ainda não tem a chave MFA_ENCRYPTION_KEY configurada.' });
  }
  if (!await verifyCurrentPassword(req.user.id, req.body?.password)) {
    return res.status(401).json({ error: 'A palavra-passe actual não está correcta.' });
  }

  const secret = base32Encode(crypto.randomBytes(20));
  const encrypted = encryptMfaSecret(secret);
  const result = await database.withUserTransaction(req.user.id, async (client) => {
    const handleResult = await client.query('SELECT handle FROM impacta.users WHERE id = $1', [req.user.id]);
    const saved = await client.query(
      `INSERT INTO impacta.user_two_factor_auth
         (user_id, pending_secret_ciphertext, pending_secret_iv, pending_secret_auth_tag, pending_expires_at)
       VALUES ($1, $2, $3, $4, NOW() + INTERVAL '10 minutes')
       ON CONFLICT (user_id) DO UPDATE SET
         pending_secret_ciphertext = EXCLUDED.pending_secret_ciphertext,
         pending_secret_iv = EXCLUDED.pending_secret_iv,
         pending_secret_auth_tag = EXCLUDED.pending_secret_auth_tag,
         pending_expires_at = EXCLUDED.pending_expires_at,
         updated_at = NOW()
       WHERE impacta.user_two_factor_auth.enabled_at IS NULL
       RETURNING pending_expires_at`,
      [req.user.id, encrypted.ciphertext, encrypted.iv, encrypted.authTag]
    );
    return saved.rows[0] ? { pendingExpiresAt: saved.rows[0].pending_expires_at, handle: handleResult.rows[0]?.handle || '' } : null;
  });
  if (!result) return res.status(409).json({ error: 'A verificação em dois factores já está activa.' });
  res.json({
    secret,
    accountName: `Impactaao:${result.handle || 'utilizador'}`,
    provisioningUri: totpProvisioningUri(secret, result.handle),
    pendingExpiresAt: result.pendingExpiresAt
  });
}));

router.post('/security/two-factor/confirm', requireUser, asyncRoute(async (req, res) => {
  if (!await allowAuthRequest(req, 10, 'mfa-enroll-confirm')) return res.status(429).json({ error: 'Fizeste demasiadas tentativas. Aguarda 15 minutos.' });
  try { mfaEncryptionKey(); } catch (_) {
    return res.status(503).json({ error: 'O servidor ainda não tem a chave MFA_ENCRYPTION_KEY configurada.' });
  }
  const result = await database.withUserTransaction(req.user.id, async (client) => {
    const current = await client.query(
      'SELECT * FROM impacta.user_two_factor_auth WHERE user_id = $1 FOR UPDATE', [req.user.id]
    );
    const row = current.rows[0];
    if (!row?.pending_secret_ciphertext || !row.pending_expires_at || new Date(row.pending_expires_at) <= new Date()) {
      return { error: 'A configuração expirou. Começa novamente.', statusCode: 410 };
    }
    if (row.enabled_at) return { error: 'A verificação em dois factores já está activa.', statusCode: 409 };
    if (row.locked_until && new Date(row.locked_until) > new Date()) {
      return { error: 'A confirmação está temporariamente bloqueada. Aguarda 15 minutos.', statusCode: 429 };
    }
    const secret = decryptMfaSecret(row, true);
    const totpCounter = verifyTotp(secret, req.body?.code);
    const lastTotpCounter = await readTotpReplayCounter(client, req.user.id);
    if (totpCounter === null || (lastTotpCounter !== null && totpCounter <= Number(lastTotpCounter))) {
      const failures = Math.min(10, Number(row.failed_attempts || 0) + 1);
      await client.query(
        `UPDATE impacta.user_two_factor_auth SET failed_attempts = $2,
           locked_until = CASE WHEN $2 >= 5 THEN NOW() + INTERVAL '15 minutes' ELSE NULL END,
           updated_at = NOW() WHERE user_id = $1`, [req.user.id, failures]
      );
      return { error: 'Código incorrecto ou expirado. Usa o código actual da aplicação autenticadora.', statusCode: 400 };
    }
    const recoveryCodes = createRecoveryCodes();
    const recoveryHashes = recoveryCodes.map(recoveryCodeHash);
    const enabled = await client.query(
      `UPDATE impacta.user_two_factor_auth
          SET secret_ciphertext = pending_secret_ciphertext, secret_iv = pending_secret_iv,
              secret_auth_tag = pending_secret_auth_tag, enabled_at = NOW(),
              pending_secret_ciphertext = NULL, pending_secret_iv = NULL,
              pending_secret_auth_tag = NULL, pending_expires_at = NULL,
              recovery_code_hashes = $2,
              failed_attempts = 0, locked_until = NULL, updated_at = NOW()
        WHERE user_id = $1 RETURNING enabled_at`,
      [req.user.id, recoveryHashes]
    );
    await storeTotpReplayCounter(client, req.user.id, totpCounter);
    return { enabledAt: enabled.rows[0].enabled_at, recoveryCodes };
  });
  if (result.error) return res.status(result.statusCode).json({ error: result.error });
  res.json(result);
}));

router.post('/security/two-factor/cancel-enrollment', requireUser, asyncRoute(async (req, res) => {
  await database.withUserTransaction(req.user.id, (client) => client.query(
    `UPDATE impacta.user_two_factor_auth SET pending_secret_ciphertext = NULL,
       pending_secret_iv = NULL, pending_secret_auth_tag = NULL, pending_expires_at = NULL,
       updated_at = NOW() WHERE user_id = $1 AND enabled_at IS NULL`, [req.user.id]
  ));
  res.status(204).end();
}));

router.post('/security/two-factor/disable', requireUser, asyncRoute(async (req, res) => {
  if (!await allowAuthRequest(req, 8, 'mfa-disable')) return res.status(429).json({ error: 'Fizeste demasiadas tentativas. Aguarda 15 minutos.' });
  try { mfaEncryptionKey(); } catch (_) {
    return res.status(503).json({ error: 'A verificação em dois factores não está disponível neste servidor.' });
  }
  if (!await verifyCurrentPassword(req.user.id, req.body?.password)) {
    return res.status(401).json({ error: 'A palavra-passe actual não está correcta.' });
  }
  const result = await database.withUserTransaction(req.user.id, async (client) => {
    const current = await client.query(
      'SELECT * FROM impacta.user_two_factor_auth WHERE user_id = $1 FOR UPDATE', [req.user.id]
    );
    const row = current.rows[0];
    if (!row?.enabled_at) return { error: 'A verificação em dois factores não está activa.', statusCode: 409 };
    if (row.locked_until && new Date(row.locked_until) > new Date()) {
      return { error: 'A verificação está temporariamente bloqueada. Aguarda 15 minutos.', statusCode: 429 };
    }
    const lastTotpCounter = await readTotpReplayCounter(client, req.user.id);
    const checked = verifyTotpOrRecovery({ ...row, last_totp_counter: lastTotpCounter }, req.body?.code);
    if (!checked.valid) {
      const failures = Math.min(10, Number(row.failed_attempts || 0) + 1);
      await client.query(
        `UPDATE impacta.user_two_factor_auth SET failed_attempts = $2,
           locked_until = CASE WHEN $2 >= 5 THEN NOW() + INTERVAL '15 minutes' ELSE NULL END,
           updated_at = NOW() WHERE user_id = $1`, [req.user.id, failures]
      );
      return { error: 'Código de autenticação ou recuperação incorrecto.', statusCode: 400 };
    }
    await client.query(
      `UPDATE impacta.user_two_factor_auth
          SET enabled_at = NULL, secret_ciphertext = NULL, secret_iv = NULL, secret_auth_tag = NULL,
              pending_secret_ciphertext = NULL, pending_secret_iv = NULL,
              pending_secret_auth_tag = NULL, pending_expires_at = NULL,
              recovery_code_hashes = ARRAY[]::TEXT[],
              failed_attempts = 0, locked_until = NULL, updated_at = NOW()
        WHERE user_id = $1`, [req.user.id]
    );
    await clearTotpReplayCounter(client, req.user.id);
    return { enabled: false };
  });
  if (result.error) return res.status(result.statusCode).json({ error: result.error });
  res.json(result);
}));

router.post('/security/two-factor/recovery-codes', requireUser, asyncRoute(async (req, res) => {
  if (!await allowAuthRequest(req, 8, 'mfa-recovery-regenerate')) return res.status(429).json({ error: 'Fizeste demasiadas tentativas. Aguarda 15 minutos.' });
  try { mfaEncryptionKey(); } catch (_) {
    return res.status(503).json({ error: 'A verificação em dois factores não está disponível neste servidor.' });
  }
  if (!await verifyCurrentPassword(req.user.id, req.body?.password)) {
    return res.status(401).json({ error: 'A palavra-passe actual não está correcta.' });
  }
  const recoveryCodes = createRecoveryCodes();
  const recoveryHashes = recoveryCodes.map(recoveryCodeHash);
  const result = await database.withUserTransaction(req.user.id, async (client) => {
    const current = await client.query(
      'SELECT * FROM impacta.user_two_factor_auth WHERE user_id = $1 FOR UPDATE', [req.user.id]
    );
    const row = current.rows[0];
    if (!row?.enabled_at) return { error: 'A verificação em dois factores não está activa.', statusCode: 409 };
    if (row.locked_until && new Date(row.locked_until) > new Date()) {
      return { error: 'A verificação está temporariamente bloqueada. Aguarda 15 minutos.', statusCode: 429 };
    }
    const lastTotpCounter = await readTotpReplayCounter(client, req.user.id);
    const checked = verifyTotpOrRecovery({ ...row, last_totp_counter: lastTotpCounter }, req.body?.code);
    if (!checked.valid) {
      const failures = Math.min(10, Number(row.failed_attempts || 0) + 1);
      await client.query(
        `UPDATE impacta.user_two_factor_auth SET failed_attempts = $2,
           locked_until = CASE WHEN $2 >= 5 THEN NOW() + INTERVAL '15 minutes' ELSE NULL END,
           updated_at = NOW() WHERE user_id = $1`, [req.user.id, failures]
      );
      return { error: 'Código de autenticação ou recuperação incorrecto.', statusCode: 400 };
    }
    await client.query(
      `UPDATE impacta.user_two_factor_auth SET recovery_code_hashes = $2,
         failed_attempts = 0,
         locked_until = NULL, updated_at = NOW() WHERE user_id = $1`,
      [req.user.id, recoveryHashes]
    );
    await storeTotpReplayCounter(client, req.user.id, checked.totpCounter);
    return { recoveryCodes };
  });
  if (result.error) return res.status(result.statusCode).json({ error: result.error });
  res.json(result);
}));

router.get('/app/bootstrap', requireUser, asyncRoute(async (req, res) => {
  const data = await database.withUserTransaction(req.user.id, async (client) => {
    const user = await currentProfile(client, req.user.id);
    if (!user) return null;
    const feedFilters = user.feedFilters;

    const users = await queryUsers(client, req.user.id);
    const posts = await queryPosts(client, req.user.id, { limit: 100, sortBy: 'engagement', feedFilters });
    const topEngagedPosts = await queryPosts(client, req.user.id, {
      limit: 5, sortBy: 'engagement', publicOnly: true, feedFilters
    });
    const reelRows = await queryPosts(client, req.user.id, { type: 'reel', limit: 25, feedFilters });
    const reelsHasMore = reelRows.length > 24;
    const reels = reelRows.slice(0, 24);
    const communityRows = await client.query(
      `SELECT c.id, c.name, c.slug, c.description, c.category, c.visibility, c.institution_id, c.is_official,
              community_institution.name AS institution_name,
              c.banner_media_id,
              impacta.community_active_member_count(c.id) AS member_count,
              membership.status AS membership_status
         FROM impacta.communities c
         LEFT JOIN impacta.institutions community_institution ON community_institution.id = c.institution_id
         LEFT JOIN impacta.community_memberships membership
           ON membership.community_id = c.id AND membership.user_id = $1
        WHERE c.status = 'active' AND c.deleted_at IS NULL
        ORDER BY member_count DESC, c.is_official DESC, c.name
        LIMIT 100`,
      [req.user.id]
    );
    const communities = communityRows.rows.map((row) => ({
      id: row.id, institutionId: row.institution_id || null, institutionName: row.institution_name || '', name: row.name, slug: row.slug, description: row.description || '',
      imageUrl: row.banner_media_id ? `/api/media/${row.banner_media_id}` : null,
      category: row.category, emoji: '', memberCount: Number(row.member_count || 0),
      visibility: row.visibility, isOfficial: Boolean(row.is_official),
      membershipStatus: row.membership_status || null, joined: row.membership_status === 'active'
    }));
    const institutionRows = await client.query(
      `SELECT id, name, acronym FROM impacta.institutions
        WHERE is_active ORDER BY name LIMIT 500`
    );
    const institutions = institutionRows.rows.map((row) => ({ id: row.id, name: row.name, acronym: row.acronym }));
    let topInstitutionRows = { rows: [] };
    await client.query('SAVEPOINT impacta_top_institutions');
    try {
      topInstitutionRows = await client.query(
        `SELECT ranked.institution_id, ranked.name, ranked.acronym, ranked.member_count,
                institution.logo_media_id
           FROM impacta.get_top_active_institutions() ranked
           LEFT JOIN impacta.institutions institution ON institution.id = ranked.institution_id`
      );
      await client.query('RELEASE SAVEPOINT impacta_top_institutions');
    } catch (error) {
      await client.query('ROLLBACK TO SAVEPOINT impacta_top_institutions');
      await client.query('RELEASE SAVEPOINT impacta_top_institutions');
      if (error.code !== '42883') throw error;
      console.warn('[Impacta API] Ranking de instituições indisponível; aplica a migração do ranking.', error.code);
    }

    const conversations = await client.query(
      `SELECT c.id, c.kind, c.title, cp.last_read_at,
              other.id AS other_user_id, other.is_verified AS other_is_verified,
              other.display_name AS other_name, other.handle AS other_handle,
              other.avatar_media_id AS other_avatar_media_id,
              last_message.body AS preview, last_message.created_at AS message_at,
              last_message.sender_id AS last_sender_id,
              (SELECT COUNT(*) FROM impacta.messages unread
                WHERE unread.conversation_id = c.id AND unread.deleted_at IS NULL
                  AND unread.sender_id <> $1
                  AND unread.created_at > COALESCE(cp.last_read_at, cp.joined_at)) AS unread
         FROM impacta.conversation_participants cp
         JOIN impacta.conversations c ON c.id = cp.conversation_id AND c.deleted_at IS NULL
         LEFT JOIN LATERAL (
           SELECT m.body, m.created_at, m.sender_id
             FROM impacta.messages m
            WHERE m.conversation_id = c.id AND m.deleted_at IS NULL
            ORDER BY m.created_at DESC, m.id DESC LIMIT 1
         ) last_message ON TRUE
         LEFT JOIN LATERAL (
            SELECT u.id, u.display_name, u.handle, u.is_verified, u.avatar_media_id
             FROM impacta.conversation_participants other_cp
             JOIN impacta.users u ON u.id = other_cp.user_id
            WHERE other_cp.conversation_id = c.id AND other_cp.user_id <> $1
              AND other_cp.left_at IS NULL
            ORDER BY other_cp.joined_at LIMIT 1
         ) other ON TRUE
        WHERE cp.user_id = $1 AND cp.left_at IS NULL
        ORDER BY COALESCE(last_message.created_at, c.created_at) DESC
        LIMIT 100`,
      [req.user.id]
    );
    const messages = conversations.rows.map((row) => {
      const name = row.title || row.other_name || '';
      return {
        id: row.id, name, initials: initials(name), type: row.kind,
        userId: row.kind === 'direct' ? row.other_user_id : null,
        verified: Boolean(row.other_is_verified),
        avatarUrl: row.kind === 'direct' && row.other_avatar_media_id ? `/api/media/${row.other_avatar_media_id}` : null,
        preview: row.preview || '', time: row.message_at ? relativeTime(row.message_at) : '',
        unread: Number(row.unread || 0), handle: row.other_handle || ''
      };
    });

    const notificationRows = await client.query(
      `SELECT n.id, n.type, n.entity_type, n.entity_id, n.payload, n.read_at, n.created_at,
              actor.id AS actor_id, actor.is_verified AS actor_is_verified,
              actor.display_name AS actor_name, actor.handle AS actor_handle,
              actor.avatar_media_id AS actor_avatar_media_id
         FROM impacta.notifications n
         LEFT JOIN impacta.users actor ON actor.id = n.actor_id
        WHERE n.user_id = $1
        ORDER BY n.created_at DESC, n.id DESC
        LIMIT 100`,
      [req.user.id]
    );
    const notifications = notificationRows.rows.map((row) => ({
      id: row.id, type: row.type, entity_type: row.entity_type, entity_id: row.entity_id,
      ...notificationActorFields(row), payload: row.payload || {},
      time: relativeTime(row.created_at), unread: !row.read_at
    }));
    const unreadCounts = await queryInboxUnreadCounts(client, req.user.id);

    const trendingRows = await queryTrendingTopics(client);
    const popularVideos = posts
      .filter((post) => post.mediaType === 'video' && post.mediaUrl)
      .sort((a, b) => b.engagement - a.engagement || new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, 20);

    return {
      currentUser: user,
      users,
      posts,
      reels,
      reelsHasMore,
      institutions,
      communities: {
        mine: communities.filter((community) => community.joined),
        popular: communities.filter((community) => !community.joined)
      },
      inbox: {
        messages,
        notifications,
        mentions: notifications.filter((notification) => notification.type === 'mention'),
        unreadCounts
      },
      discover: {
        trending: trendingRows.map((row) => ({
          label: row.label, posts: Number(row.topic_count || 0), source: row.source,
          category: categoriesForTopic(row)[0], categories: categoriesForTopic(row),
          subjectAreas: row.subject_areas || []
        })),
        topInstitutions: topInstitutionRows.rows.map((row) => ({
          id: row.institution_id, name: row.name, acronym: row.acronym,
          memberCount: Number(row.member_count || 0),
          imageUrl: row.logo_media_id ? `/api/media/${row.logo_media_id}` : null
        })),
        topEngagedPosts,
        popularVideos: popularVideos.map((post) => ({
          id: post.id, title: post.subject || post.content, author: post.userName,
          views: '', duration: '', thumb: post.mediaUrl, postId: post.id, mediaType: post.mediaType
        }))
      },
      searchResults: [],
      comments: {}
    };
  });
  if (!data) return res.status(401).json({ error: 'A tua conta já não está activa.' });
  return res.json(data);
}));

router.get('/user-verification', requireUser, asyncRoute(async (req, res) => {
  const application = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(`
      SELECT r.id, r.status, r.professional_url, r.submitted_at, r.reviewed_at, r.review_note,
             COALESCE((
               SELECT jsonb_agg(jsonb_build_object(
                 'id', d.id, 'mediaAssetId', m.id, 'type', d.document_type,
                 'name', m.original_filename, 'mimeType', m.mime_type,
                 'url', '/api/media/' || m.id::text
               ) ORDER BY d.created_at, d.id)
                 FROM impacta.user_verification_documents d
                 JOIN impacta.media_assets m ON m.id = d.media_asset_id
                WHERE d.request_id = r.id
             ), '[]'::jsonb) AS documents
        FROM impacta.user_verification_requests r
       WHERE r.user_id = $1
       ORDER BY r.submitted_at DESC, r.id DESC LIMIT 1
    `, [req.user.id]);
    return result.rows[0] || null;
  });
  res.json({ application });
}));

router.post('/user-verification', requireUser, asyncRoute(async (req, res) => {
  const identityMediaId = validId(req.body?.identityMediaId) ? req.body.identityMediaId : '';
  const cvMediaId = validId(req.body?.cvMediaId) ? req.body.cvMediaId : '';
  const certificateInput = req.body?.certificateMediaIds ?? [];
  if (!Array.isArray(certificateInput) || certificateInput.length > 8 || !certificateInput.every(validId)) {
    return res.status(400).json({ error: 'Anexa no máximo 8 certificados válidos.' });
  }
  const certificateMediaIds = [...new Set(certificateInput)];
  const professionalUrl = cleanText(req.body?.professionalUrl, 500);
  if (!identityMediaId || !cvMediaId) {
    return res.status(400).json({ error: 'Anexa o bilhete de identidade e o CV para enviares a candidatura.' });
  }
  if (professionalUrl) {
    try {
      const parsed = new URL(professionalUrl);
      if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('invalid protocol');
    } catch (_) {
      return res.status(400).json({ error: 'Indica um link válido de LinkedIn ou de outra rede profissional.' });
    }
  }
  if (identityMediaId === cvMediaId || certificateMediaIds.includes(identityMediaId) || certificateMediaIds.includes(cvMediaId)) {
    return res.status(400).json({ error: 'Cada ficheiro deve ser enviado numa categoria diferente.' });
  }

  const result = await database.withUserTransaction(req.user.id, async (client) => {
    const account = await client.query('SELECT id, is_verified FROM impacta.users WHERE id = $1 FOR UPDATE', [req.user.id]);
    if (!account.rowCount) return { error: 'A conta não está disponível.', statusCode: 404 };
    if (account.rows[0].is_verified) return { error: 'O teu perfil já tem o selo de verificação.', statusCode: 409 };
    const pending = await client.query(
      "SELECT id FROM impacta.user_verification_requests WHERE user_id = $1 AND status = 'pending' LIMIT 1",
      [req.user.id]
    );
    if (pending.rowCount) return { error: 'Já tens uma candidatura em análise.', statusCode: 409 };

    const mediaIds = [identityMediaId, cvMediaId, ...certificateMediaIds];
    const uploaded = await client.query(
      `SELECT id, mime_type FROM impacta.media_assets
        WHERE id = ANY($1::uuid[]) AND uploaded_by = $2 AND status = 'ready' AND access_scope = 'private'`,
      [mediaIds, req.user.id]
    );
    if (uploaded.rowCount !== mediaIds.length) {
      return { error: 'Um ou mais ficheiros ainda estão a ser analisados ou não estão disponíveis. Tenta novamente em instantes.', statusCode: 409 };
    }
    const byId = new Map(uploaded.rows.map((item) => [item.id, item.mime_type]));
    if (!['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(byId.get(identityMediaId))) {
      return { error: 'O bilhete deve estar em PDF, JPG, PNG ou WebP.', statusCode: 415 };
    }
    if (byId.get(cvMediaId) !== 'application/pdf') {
      return { error: 'O CV deve ser enviado em PDF.', statusCode: 415 };
    }
    if (certificateMediaIds.some((id) => !['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(byId.get(id)))) {
      return { error: 'Os certificados devem estar em PDF, JPG, PNG ou WebP.', statusCode: 415 };
    }

    const created = await client.query(
      `INSERT INTO impacta.user_verification_requests (user_id, professional_url)
       VALUES ($1, $2) RETURNING id, status, professional_url, submitted_at, reviewed_at, review_note`,
      [req.user.id, professionalUrl || null]
    );
    const requestId = created.rows[0].id;
    const docs = [
      [identityMediaId, 'identity'], [cvMediaId, 'cv'],
      ...certificateMediaIds.map((id) => [id, 'certificate'])
    ];
    for (const [mediaId, documentType] of docs) {
      await client.query(
        `INSERT INTO impacta.user_verification_documents (request_id, media_asset_id, document_type)
         VALUES ($1, $2, $3)`, [requestId, mediaId, documentType]
      );
    }
    return { application: { ...created.rows[0], documents: docs.map(([mediaAssetId, type]) => ({ mediaAssetId, type })) } };
  });
  if (result.error) return res.status(result.statusCode).json({ error: result.error });
  res.status(201).json(result);
}));

router.get('/admin/verifications', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  const pagination = adminPagination(req);
  const applications = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(`
      SELECT COUNT(*) OVER()::int AS "__total",
             r.id, r.user_id, r.status, r.professional_url, r.submitted_at, r.reviewed_at, r.review_note,
             u.display_name, u.handle, u.is_verified, u.account_type, u.avatar_media_id,
             COALESCE((
               SELECT jsonb_agg(jsonb_build_object(
                 'id', d.id, 'mediaAssetId', m.id, 'type', d.document_type,
                 'name', m.original_filename, 'mimeType', m.mime_type,
                 'url', '/api/media/' || m.id::text
               ) ORDER BY d.created_at, d.id)
                 FROM impacta.user_verification_documents d
                 JOIN impacta.media_assets m ON m.id = d.media_asset_id
                WHERE d.request_id = r.id
             ), '[]'::jsonb) AS documents
        FROM impacta.user_verification_requests r
        JOIN impacta.users u ON u.id = r.user_id
       ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END, r.submitted_at DESC, r.id DESC
       LIMIT $1 OFFSET $2
    `, [pagination.pageSize, pagination.offset]);
    return result.rows;
  });
  const page = adminPageResponse(applications, pagination);
  res.json({ verifications: page.rows, pagination: page.pagination });
}));

router.patch('/admin/user-verifications/:id', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Candidatura inválida.' });
  const status = ['approved', 'rejected'].includes(req.body?.status) ? req.body.status : '';
  const note = cleanText(req.body?.note, 1000);
  if (!status) return res.status(400).json({ error: 'Escolhe aprovar ou rejeitar a candidatura.' });
  if (status === 'rejected' && !note) return res.status(400).json({ error: 'Regista o motivo da rejeição para que a pessoa saiba o que deve corrigir.' });

  const result = await database.withUserTransaction(req.user.id, async (client) => {
    const current = await client.query(
      'SELECT id, user_id, status FROM impacta.user_verification_requests WHERE id = $1 FOR UPDATE',
      [req.params.id]
    );
    if (!current.rowCount) return { error: 'Candidatura não encontrada.', statusCode: 404 };
    const before = current.rows[0];
    if (before.status !== 'pending') return { error: 'Esta candidatura já foi analisada.', statusCode: 409 };
    const reviewNote = note || 'Candidatura aprovada pela administração.';
    const updated = await client.query(
      `UPDATE impacta.user_verification_requests
          SET status = $2, reviewed_by = $3, reviewed_at = NOW(), review_note = $4
        WHERE id = $1 RETURNING id, user_id, status, reviewed_at, review_note`,
      [req.params.id, status, req.user.id, reviewNote]
    );
    let isVerified = false;
    if (status === 'approved') {
      const userUpdate = await client.query(
        'SELECT impacta.set_user_verification_status($1, TRUE) AS updated', [before.user_id]
      );
      isVerified = Boolean(userUpdate.rows[0]?.updated);
    }
    await client.query(
      `INSERT INTO impacta.administrative_audit_log
         (actor_user_id, action, target_type, target_id, reason, before_state, after_state)
       VALUES ($1, $2, 'user', $3, $4, $5::jsonb, $6::jsonb)`,
      [req.user.id, `user_verification_${status}`, before.user_id, reviewNote,
        JSON.stringify({ request_id: before.id, status: before.status }),
        JSON.stringify({ request_id: before.id, status, is_verified: isVerified })]
    );
    return { application: updated.rows[0] };
  });
  if (result.error) return res.status(result.statusCode).json({ error: result.error });
  res.json(result);
}));

router.get('/announcements/media/:id', asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(404).end();
  const result = await database.query(
    `SELECT m.storage_provider, m.mime_type,
            impacta.get_media_storage_key(m.id) AS storage_key
       FROM impacta.media_assets m
       JOIN impacta.platform_announcements a
         ON a.image_url = '/api/announcements/media/' || m.id::text
      WHERE m.id = $1 AND m.status = 'ready'
        AND m.requested_scope = 'public' AND m.access_scope = 'public'
        AND m.mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'image/gif')
        AND a.status = 'published' AND a.starts_at <= NOW()
        AND (a.ends_at IS NULL OR a.ends_at > NOW())
      LIMIT 1`, [req.params.id]
  );
  const media = result.rows[0];
  if (!media?.storage_key || media.storage_provider !== 'local') return res.status(404).end();

  const root = mediaStorageRoot();
  const file = path.resolve(root, media.storage_key);
  const relativeFile = path.relative(root, file);
  if (!relativeFile || relativeFile.startsWith('..') || path.isAbsolute(relativeFile)) return res.status(404).end();
  try {
    const stat = await fs.promises.stat(file);
    if (!stat.isFile() || stat.size < 1) return res.status(404).end();
  } catch (_) {
    return res.status(404).end();
  }

  res.set({
    'Cache-Control': 'public, max-age=300',
    'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': 'inline'
  });
  res.type(media.mime_type);
  return res.sendFile(file);
}));

router.get('/announcements/active', asyncRoute(async (_req, res) => {
  const result = await database.query(
    `SELECT ${announcementSelect}
       FROM impacta.platform_announcements
      WHERE status = 'published' AND starts_at <= NOW()
        AND (ends_at IS NULL OR ends_at > NOW())
      ORDER BY sort_order ASC, starts_at DESC, created_at DESC, id DESC
      LIMIT 30`
  );
  res.set('Cache-Control', 'no-store');
  res.json({ announcements: result.rows });
}));

const publicTestimonialSelect = `id, user_id AS "userId", body, headline,
  public_name_consent AS "publicNameConsent", status, admin_note AS "adminNote",
  reviewed_at AS "reviewedAt", created_at AS "createdAt", updated_at AS "updatedAt"`;

router.get('/testimonials/approved', asyncRoute(async (req, res) => {
  const requestedLimit = Number.parseInt(req.query.limit, 10);
  const limit = Number.isInteger(requestedLimit) ? Math.max(1, Math.min(24, requestedLimit)) : 8;
  const result = await database.query(
    'SELECT id, body, headline, author_name AS "authorName", created_at AS "createdAt" ' +
    'FROM impacta.get_public_testimonials($1)', [limit]
  );
  res.set('Cache-Control', 'no-store');
  res.json({ testimonials: result.rows });
}));

router.get('/testimonials/mine', requireUser, asyncRoute(async (req, res) => {
  const testimonial = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(
      `SELECT ${publicTestimonialSelect} FROM impacta.user_testimonials
        WHERE user_id = $1 LIMIT 1`, [req.user.id]
    );
    return result.rows[0] || null;
  });
  res.set('Cache-Control', 'private, no-store');
  res.json({ testimonial });
}));

router.post('/testimonials', requireUser, asyncRoute(async (req, res) => {
  if (!await allowAuthRequest(req, 3, 'user_testimonial', req.user.id)) {
    return res.status(429).json({ error: 'Aguarda antes de voltares a enviar o depoimento.' });
  }
  const submittedBody = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
  const submittedHeadline = typeof req.body?.headline === 'string' ? req.body.headline.trim() : '';
  const bodyLength = Array.from(submittedBody).length;
  const headlineLength = Array.from(submittedHeadline).length;
  if (bodyLength < 30 || bodyLength > 700 || headlineLength > 120 || req.body?.publicNameConsent !== true) {
    return res.status(400).json({ error: 'Escreve um depoimento entre 30 e 700 caracteres e autoriza a publicação do teu nome.' });
  }
  const body = submittedBody;
  const headline = submittedHeadline || null;

  const result = await database.withUserTransaction(req.user.id, async (client) => {
    const account = await client.query(
      `SELECT id FROM impacta.users
        WHERE id = $1 AND status = 'active' AND deleted_at IS NULL
          AND account_paused_at IS NULL AND deletion_requested_at IS NULL
        FOR UPDATE`, [req.user.id]
    );
    if (!account.rowCount) return null;

    const saved = await client.query(
      `INSERT INTO impacta.user_testimonials (user_id, body, headline, public_name_consent)
       VALUES ($1, $2, $3, TRUE)
       ON CONFLICT (user_id) DO UPDATE
         SET body = EXCLUDED.body,
             headline = EXCLUDED.headline,
             public_name_consent = TRUE,
             status = 'pending', admin_note = NULL, reviewed_by = NULL, reviewed_at = NULL,
             updated_at = clock_timestamp()
       RETURNING ${publicTestimonialSelect}`,
      [req.user.id, body, headline]
    );
    return saved.rows[0];
  });

  if (!result) return res.status(403).json({ error: 'Só uma conta ativa e não pausada pode enviar depoimentos.' });
  res.set('Cache-Control', 'private, no-store');
  res.status(201).json({ testimonial: result });
}));

const suggestionSelect = `id, user_id AS "userId", category, title, description, status,
  admin_note AS "adminNote", reviewed_by AS "reviewedBy", reviewed_at AS "reviewedAt",
  created_at AS "createdAt", updated_at AS "updatedAt"`;

router.get('/suggestions/mine', requireUser, asyncRoute(async (req, res) => {
  const suggestions = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(
      `SELECT ${suggestionSelect} FROM impacta.platform_suggestions
        WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT 100`, [req.user.id]
    );
    return result.rows;
  });
  res.set('Cache-Control', 'private, no-store');
  res.json({ suggestions });
}));

router.post('/suggestions', requireUser, asyncRoute(async (req, res) => {
  if (!await allowAuthRequest(req, 5, 'platform_suggestion', req.user.id)) {
    return res.status(429).json({ error: 'Envia poucas sugestões de cada vez. Tenta novamente dentro de 15 minutos.' });
  }
  const category = cleanText(req.body?.category, 24);
  const title = cleanText(req.body?.title, 160);
  const description = cleanText(req.body?.description, 3000);
  if (!['feature', 'improvement', 'bug', 'education', 'other'].includes(category)
      || title.length < 5 || description.length < 20) {
    return res.status(400).json({ error: 'Indica uma categoria, um título com pelo menos 5 caracteres e uma descrição com pelo menos 20.' });
  }
  const result = await database.withUserTransaction(req.user.id, (client) => client.query(
    `INSERT INTO impacta.platform_suggestions (user_id, category, title, description)
     VALUES ($1, $2, $3, $4) RETURNING ${suggestionSelect}`,
    [req.user.id, category, title, description]
  ));
  res.set('Cache-Control', 'private, no-store');
  res.status(201).json({ suggestion: result.rows[0] });
}));

router.get('/admin/suggestions', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  const pagination = adminPagination(req);
  const suggestions = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(
      `SELECT COUNT(*) OVER()::int AS "__total",
              s.id, s.user_id AS "userId", s.category, s.title, s.description, s.status,
              s.admin_note AS "adminNote", s.reviewed_by AS "reviewedBy", s.reviewed_at AS "reviewedAt",
              s.created_at AS "createdAt", s.updated_at AS "updatedAt",
              u.display_name AS "authorName", u.handle AS "authorHandle",
              u.is_verified AS "authorVerified", u.avatar_media_id AS "authorAvatarMediaId"
         FROM impacta.platform_suggestions s JOIN impacta.users u ON u.id = s.user_id
        ORDER BY CASE s.status WHEN 'new' THEN 0 WHEN 'in_review' THEN 1 ELSE 2 END,
                 s.created_at DESC, s.id DESC LIMIT $1 OFFSET $2`,
      [pagination.pageSize, pagination.offset]
    );
    return result.rows;
  });
  const page = adminPageResponse(suggestions, pagination);
  res.set('Cache-Control', 'private, no-store');
  res.json({ suggestions: page.rows, pagination: page.pagination });
}));

router.patch('/admin/suggestions/:id', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Sugestão inválida.' });
  const status = cleanText(req.body?.status, 16);
  const adminNote = cleanText(req.body?.adminNote, 2000) || null;
  if (!['in_review', 'accepted', 'rejected', 'implemented'].includes(status)) {
    return res.status(400).json({ error: 'Escolhe um estado válido para a análise.' });
  }
  const updated = await database.withUserTransaction(req.user.id, async (client) => {
    const currentResult = await client.query(
      `SELECT ${suggestionSelect} FROM impacta.platform_suggestions WHERE id = $1 FOR UPDATE`,
      [req.params.id]
    );
    const before = currentResult.rows[0];
    if (!before) return null;
    const result = await client.query(
      `UPDATE impacta.platform_suggestions
          SET status = $2, admin_note = $3, reviewed_by = $4,
              reviewed_at = COALESCE(reviewed_at, clock_timestamp()), updated_at = clock_timestamp()
        WHERE id = $1 RETURNING ${suggestionSelect}`,
      [req.params.id, status, adminNote, req.user.id]
    );
    const after = result.rows[0];
    await writeAdminAudit(client, {
      actorUserId: req.user.id, action: 'platform_suggestion_reviewed', targetType: 'suggestion',
      targetId: after.id, reason: adminNote, before, after
    });
    return after;
  });
  if (!updated) return res.status(404).json({ error: 'Sugestão não encontrada.' });
  res.set('Cache-Control', 'private, no-store');
  res.json({ suggestion: updated });
}));

router.get('/admin/testimonials', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  const pagination = adminPagination(req);
  const testimonials = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(
      `SELECT COUNT(*) OVER()::int AS "__total",
              testimonial.id, testimonial.user_id AS "userId", testimonial.body,
              testimonial.headline, testimonial.status, testimonial.admin_note AS "adminNote",
              testimonial.reviewed_by AS "reviewedBy", testimonial.reviewed_at AS "reviewedAt",
              testimonial.created_at AS "createdAt", testimonial.updated_at AS "updatedAt",
              profile.display_name AS "authorName", profile.handle AS "authorHandle",
              profile.avatar_media_id AS "authorAvatarMediaId",
              profile.is_verified AS "authorVerified"
         FROM impacta.user_testimonials AS testimonial
         JOIN impacta.users AS profile ON profile.id = testimonial.user_id
        ORDER BY CASE testimonial.status WHEN 'pending' THEN 0 WHEN 'rejected' THEN 1 ELSE 2 END,
                 testimonial.created_at DESC, testimonial.id DESC
        LIMIT $1 OFFSET $2`, [pagination.pageSize, pagination.offset]
    );
    return result.rows;
  });
  const page = adminPageResponse(testimonials, pagination);
  res.set('Cache-Control', 'private, no-store');
  res.json({ testimonials: page.rows, pagination: page.pagination });
}));

router.patch('/admin/testimonials/:id', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Depoimento inválido.' });
  const status = cleanText(req.body?.status, 16);
  const adminNote = cleanText(req.body?.adminNote, 1000) || null;
  if (!['approved', 'rejected'].includes(status)) {
    return res.status(400).json({ error: 'Escolhe se aprovas ou rejeitas o depoimento.' });
  }
  const updated = await database.withUserTransaction(req.user.id, async (client) => {
    const current = await client.query(
      `SELECT ${publicTestimonialSelect} FROM impacta.user_testimonials WHERE id = $1 FOR UPDATE`,
      [req.params.id]
    );
    const before = current.rows[0];
    if (!before) return null;
    const result = await client.query(
      `UPDATE impacta.user_testimonials
          SET status = $2, admin_note = $3, reviewed_by = $4,
              reviewed_at = clock_timestamp(), updated_at = clock_timestamp()
        WHERE id = $1 RETURNING ${publicTestimonialSelect}`,
      [req.params.id, status, adminNote, req.user.id]
    );
    const after = result.rows[0];
    await writeAdminAudit(client, {
      actorUserId: req.user.id, action: 'testimonial_reviewed', targetType: 'testimonial',
      targetId: after.id, reason: adminNote, before, after
    });
    return after;
  });
  if (!updated) return res.status(404).json({ error: 'Depoimento não encontrado.' });
  res.set('Cache-Control', 'private, no-store');
  res.json({ testimonial: updated });
}));

router.get('/admin/announcements', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  const pagination = adminPagination(req);
  const result = await database.withUserTransaction(req.user.id, (client) => client.query(
    `SELECT COUNT(*) OVER()::int AS "__total",
            ${announcementSelect}, created_by AS "createdBy", updated_by AS "updatedBy"
       FROM impacta.platform_announcements
      ORDER BY CASE status WHEN 'published' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END,
               sort_order, starts_at DESC, created_at DESC, id DESC
      LIMIT $1 OFFSET $2`, [pagination.pageSize, pagination.offset]
  ));
  const page = adminPageResponse(result.rows, pagination);
  res.json({ announcements: page.rows, pagination: page.pagination });
}));

router.post('/admin/announcements', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  let announcement;
  try { announcement = announcementInput(req.body); }
  catch (error) { return res.status(error.statusCode || 400).json({ error: error.message }); }
  const saved = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(
      `INSERT INTO impacta.platform_announcements
         (title, body, details, image_url, cta_label, cta_url, status, starts_at, ends_at,
          sort_order, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11)
       RETURNING ${announcementSelect}`,
      [announcement.title, announcement.body, announcement.details, announcement.imageUrl,
        announcement.ctaLabel, announcement.ctaUrl, announcement.status, announcement.startsAt,
        announcement.endsAt, announcement.sortOrder, req.user.id]
    );
    const after = result.rows[0];
    await writeAdminAudit(client, {
      actorUserId: req.user.id, action: 'announcement_created', targetType: 'announcement',
      targetId: after.id, after
    });
    return after;
  });
  res.status(201).json({ announcement: saved });
}));

router.patch('/admin/announcements/:id', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Aviso inválido.' });
  let announcement;
  try { announcement = announcementInput(req.body); }
  catch (error) { return res.status(error.statusCode || 400).json({ error: error.message }); }
  const saved = await database.withUserTransaction(req.user.id, async (client) => {
    const previous = await client.query(
      `SELECT ${announcementSelect} FROM impacta.platform_announcements WHERE id = $1 FOR UPDATE`,
      [req.params.id]
    );
    if (!previous.rowCount) return null;
    const result = await client.query(
      `UPDATE impacta.platform_announcements
          SET title = $2, body = $3, details = $4, image_url = $5, cta_label = $6, cta_url = $7,
              status = $8, starts_at = $9, ends_at = $10, sort_order = $11,
              updated_by = $12, updated_at = NOW()
        WHERE id = $1
        RETURNING ${announcementSelect}`,
      [req.params.id, announcement.title, announcement.body, announcement.details, announcement.imageUrl,
        announcement.ctaLabel, announcement.ctaUrl, announcement.status, announcement.startsAt,
        announcement.endsAt, announcement.sortOrder, req.user.id]
    );
    const after = result.rows[0];
    await writeAdminAudit(client, {
      actorUserId: req.user.id, action: 'announcement_updated', targetType: 'announcement',
      targetId: after.id, before: previous.rows[0], after
    });
    return after;
  });
  if (!saved) return res.status(404).json({ error: 'Aviso não encontrado.' });
  res.json({ announcement: saved });
}));

router.get('/information', asyncRoute(async (_req, res) => {
  const result = await database.query(
    `SELECT slug, title, summary, body, faq_items AS "faqItems",
            version, updated_at AS "updatedAt"
       FROM impacta.platform_content_documents
      WHERE is_published = TRUE
      ORDER BY slug`
  );
  res.set('Cache-Control', 'no-store');
  res.json({ pages: result.rows });
}));

router.get('/admin/information', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  const result = await database.withUserTransaction(req.user.id, (client) => client.query(
    `SELECT ${informationPageSelect}
       FROM impacta.platform_content_documents
      ORDER BY slug`
  ));
  res.set('Cache-Control', 'no-store');
  res.json({ pages: result.rows });
}));

router.patch('/admin/information/:slug', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  const slug = String(req.params.slug || '').trim();
  let page;
  try { page = informationPageInput(slug, req.body); }
  catch (error) { return res.status(error.statusCode || 400).json({ error: error.message }); }

  const updatedPage = await database.withUserTransaction(req.user.id, async (client) => {
    const previous = await client.query(
      `SELECT ${informationPageSelect}
         FROM impacta.platform_content_documents
        WHERE slug = $1
        FOR UPDATE`, [slug]
    );
    if (!previous.rowCount) return null;

    const updated = await client.query(
      `UPDATE impacta.platform_content_documents
          SET title = $2, summary = $3, body = $4, faq_items = $5::jsonb,
              is_published = $6, version = version + 1, updated_by = $7, updated_at = NOW()
        WHERE slug = $1
        RETURNING ${informationPageSelect}`,
      [slug, page.title, page.summary, page.body, JSON.stringify(page.faqItems), page.isPublished, req.user.id]
    );
    await client.query(
      `INSERT INTO impacta.administrative_audit_log
         (actor_user_id, action, target_type, reason, before_state, after_state)
       VALUES ($1, 'information_page_updated', 'information', NULL, $2::jsonb, $3::jsonb)`,
      [req.user.id, JSON.stringify(previous.rows[0]), JSON.stringify(updated.rows[0])]
    );
    return updated.rows[0];
  });

  if (!updatedPage) return res.status(404).json({ error: 'A secção institucional não foi encontrada.' });
  res.json({ page: updatedPage });
}));

router.get('/admin/overview', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  const days = Math.max(7, Math.min(90, Number.parseInt(req.query.days, 10) || 30));
  const data = await database.withUserTransaction(req.user.id, async (client) => {
    const summary = await client.query(`
      WITH user_status AS (SELECT * FROM impacta.get_admin_user_status_counts())
      SELECT
        (SELECT COUNT(*) FROM impacta.users WHERE deleted_at IS NULL)::int AS users,
        (SELECT active_users FROM user_status) AS active_users,
        (SELECT pending_users FROM user_status) AS pending_users,
        (SELECT restricted_users FROM user_status) AS restricted_users,
        (SELECT COUNT(*) FROM impacta.users WHERE created_at >= CURRENT_DATE - ($1::int - 1))::int AS new_users,
        (SELECT COUNT(*) FROM impacta.posts WHERE deleted_at IS NULL)::int AS posts,
        (SELECT COUNT(*) FROM impacta.posts WHERE status = 'published' AND deleted_at IS NULL)::int AS published_posts,
        (SELECT COUNT(*) FROM impacta.posts WHERE created_at >= CURRENT_DATE - ($1::int - 1))::int AS new_posts,
        (SELECT COUNT(*) FROM impacta.comments WHERE status = 'published' AND deleted_at IS NULL)::int AS comments,
        (SELECT COUNT(*) FROM impacta.communities WHERE deleted_at IS NULL)::int AS communities,
        (SELECT COUNT(*) FROM impacta.communities WHERE status = 'active' AND deleted_at IS NULL)::int AS active_communities,
        (SELECT COUNT(*) FROM impacta.reports WHERE status IN ('pending','in_review'))::int AS open_reports,
        (SELECT COUNT(*) FROM impacta.reports WHERE status = 'pending')::int AS pending_reports,
        (SELECT COUNT(*) FROM impacta.platform_suggestions WHERE status IN ('new','in_review'))::int AS open_suggestions,
        (SELECT COUNT(*) FROM impacta.platform_suggestions WHERE status = 'new')::int AS new_suggestions,
        (SELECT COUNT(*) FROM impacta.user_testimonials WHERE status = 'pending')::int AS new_testimonials,
        (SELECT COUNT(*) FROM impacta.institutions WHERE is_active)::int AS institutions,
        (SELECT COUNT(*) FROM impacta.institutions WHERE is_active AND is_verified)::int AS verified_institutions,
        (SELECT COUNT(*) FROM impacta.post_material_events WHERE event_type = 'read')::int AS material_reads,
        (SELECT COUNT(*) FROM impacta.post_material_events WHERE event_type = 'download')::int AS material_downloads,
        (SELECT COUNT(*) FROM impacta.post_material_events WHERE event_type = 'offline')::int AS offline_saves,
        (SELECT COUNT(*) FROM impacta.post_share_events)::int AS shares,
        (SELECT COUNT(*) FROM impacta.post_likes)::int AS likes,
        (SELECT COUNT(*) FROM impacta.post_material_events WHERE event_type = 'download' AND created_at >= CURRENT_DATE - ($1::int - 1))::int AS period_downloads
    `, [days]);
    const series = await client.query(`
      WITH days AS (
        SELECT generate_series(CURRENT_DATE - ($1::int - 1), CURRENT_DATE, INTERVAL '1 day')::date AS day
      )
      SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
             (SELECT COUNT(*)::int FROM impacta.users u WHERE u.created_at >= d.day AND u.created_at < d.day + INTERVAL '1 day') AS users,
             (SELECT COUNT(*)::int FROM impacta.posts p WHERE p.created_at >= d.day AND p.created_at < d.day + INTERVAL '1 day') AS posts,
             (SELECT COUNT(*)::int FROM impacta.reports r WHERE r.created_at >= d.day AND r.created_at < d.day + INTERVAL '1 day') AS reports
        FROM days d ORDER BY d.day
    `, [days]);
    const recentAudit = await client.query(`
      SELECT a.id, a.action, a.target_type, a.target_id, a.reason, a.created_at,
             u.display_name AS actor_name, u.is_verified AS actor_verified,
             u.avatar_media_id AS actor_avatar_media_id
        FROM impacta.administrative_audit_log a
        LEFT JOIN impacta.users u ON u.id = a.actor_user_id
       ORDER BY a.created_at DESC, a.id DESC LIMIT 12
    `);
    return { summary: summary.rows[0], series: series.rows, recent_audit: recentAudit.rows };
  });
  res.json({ ...data, period_days: days, administrator: req.adminProfile });
}));

router.get('/admin/users', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  const pagination = adminPagination(req);
  const users = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(`
      SELECT COUNT(*) OVER()::int AS "__total",
             u.id, u.display_name, u.handle, u.account_type, u.avatar_media_id,
             impacta.get_admin_user_status(u.id) AS status, u.is_verified, u.created_at,
             EXISTS (SELECT 1 FROM impacta.user_credentials c
                      WHERE c.user_id = u.id AND c.email_verified_at IS NOT NULL) AS email_verified,
             EXISTS (SELECT 1 FROM impacta.privileged_role_assignments r
                      WHERE r.user_id = u.id AND r.role = 'admin' AND r.revoked_at IS NULL) AS is_admin,
             COALESCE(i.name, u.custom_institution_name) AS institution_name
        FROM impacta.users u LEFT JOIN impacta.institutions i ON i.id = u.institution_id
       ORDER BY u.created_at DESC, u.id DESC LIMIT $1 OFFSET $2
    `, [pagination.pageSize, pagination.offset]);
    return result.rows;
  });
  const page = adminPageResponse(users, pagination);
  res.json({ users: page.rows, pagination: page.pagination });
}));

router.get('/admin/posts', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  const pagination = adminPagination(req);
  const posts = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(`
      SELECT COUNT(*) OVER()::int AS "__total",
             p.id, p.post_type, p.content, p.subject_area, p.status, p.visibility, p.created_at,
             u.display_name AS author_name, u.handle AS author_handle, u.is_verified AS author_verified,
             u.avatar_media_id AS author_avatar_media_id,
             (SELECT COUNT(*) FROM impacta.post_likes l WHERE l.post_id = p.id)::int AS likes,
             (SELECT COUNT(*) FROM impacta.comments c WHERE c.post_id = p.id AND c.deleted_at IS NULL)::int AS comments
        FROM impacta.posts p JOIN impacta.users u ON u.id = p.author_id
       ORDER BY p.created_at DESC, p.id DESC LIMIT $1 OFFSET $2
    `, [pagination.pageSize, pagination.offset]);
    return result.rows;
  });
  const page = adminPageResponse(posts, pagination);
  res.json({ posts: page.rows, pagination: page.pagination });
}));

router.get('/admin/comments', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  const pagination = adminPagination(req);
  const comments = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(`
      SELECT COUNT(*) OVER()::int AS "__total",
             c.id, c.content, c.status, c.created_at, c.post_id,
             u.display_name AS author_name, u.handle AS author_handle, u.is_verified AS author_verified,
             u.avatar_media_id AS author_avatar_media_id,
             LEFT(COALESCE(p.content, p.subject_area, ''), 180) AS post_excerpt
        FROM impacta.comments c JOIN impacta.users u ON u.id = c.author_id
        JOIN impacta.posts p ON p.id = c.post_id
       ORDER BY c.created_at DESC, c.id DESC LIMIT $1 OFFSET $2
    `, [pagination.pageSize, pagination.offset]);
    return result.rows;
  });
  const page = adminPageResponse(comments, pagination);
  res.json({ comments: page.rows, pagination: page.pagination });
}));

router.get('/admin/communities', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  const pagination = adminPagination(req);
  const communities = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(`
      SELECT COUNT(*) OVER()::int AS "__total",
             c.id, c.name, c.slug, c.category, c.visibility, c.status, c.is_official, c.created_at,
             i.name AS institution_name, u.display_name AS owner_name, u.is_verified AS owner_verified,
             u.avatar_media_id AS owner_avatar_media_id,
             (SELECT COUNT(*) FROM impacta.community_memberships m WHERE m.community_id = c.id AND m.status = 'active')::int AS members
        FROM impacta.communities c LEFT JOIN impacta.institutions i ON i.id = c.institution_id
        LEFT JOIN impacta.users u ON u.id = c.created_by
       ORDER BY c.created_at DESC, c.id DESC LIMIT $1 OFFSET $2
    `, [pagination.pageSize, pagination.offset]);
    return result.rows;
  });
  const page = adminPageResponse(communities, pagination);
  res.json({ communities: page.rows, pagination: page.pagination });
}));

router.get('/admin/reports', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  const pagination = adminPagination(req);
  const reports = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(`
      SELECT COUNT(*) OVER()::int AS "__total",
             r.id, r.reason, r.status, r.description, r.created_at, r.reviewed_at,
             r.post_id, r.comment_id, r.reported_user_id, r.community_id,
             target_user.id AS target_user_joined_id, target_user.display_name AS target_user_name,
             target_user.avatar_media_id AS target_user_avatar_media_id,
             reporter.display_name AS reporter_name, assignee.display_name AS assignee_name,
             COALESCE(p.subject_area, LEFT(p.content, 180), c.content, target_user.display_name, community.name, 'Conteúdo indisponível') AS target_summary
        FROM impacta.reports r
        LEFT JOIN impacta.users reporter ON reporter.id = r.reporter_id
        LEFT JOIN impacta.users assignee ON assignee.id = r.assigned_to
        LEFT JOIN impacta.posts p ON p.id = r.post_id
        LEFT JOIN impacta.comments c ON c.id = r.comment_id
        LEFT JOIN impacta.users target_user ON target_user.id = r.reported_user_id
        LEFT JOIN impacta.communities community ON community.id = r.community_id
       ORDER BY CASE r.status WHEN 'pending' THEN 0 WHEN 'in_review' THEN 1 ELSE 2 END, r.created_at DESC, r.id DESC LIMIT $1 OFFSET $2
    `, [pagination.pageSize, pagination.offset]);
    return result.rows;
  });
  const page = adminPageResponse(reports, pagination);
  res.json({ reports: page.rows, pagination: page.pagination });
}));

router.get('/institutions', requireUser, asyncRoute(async (req, res) => {
  const institutions = await database.withUserTransaction(req.user.id, async (client) => {
    let result;
    await client.query('SAVEPOINT institution_directory_profiles');
    try {
      result = await client.query(`
        SELECT institution_id AS id, name, acronym, country_code, city, region,
               category, is_verified, logo_media_id, profile_count
        FROM impacta.get_institution_directory_profiles_v2()
         ORDER BY profile_count DESC, name, institution_id
      `);
      await client.query('RELEASE SAVEPOINT institution_directory_profiles');
    } catch (error) {
      await client.query('ROLLBACK TO SAVEPOINT institution_directory_profiles');
      await client.query('RELEASE SAVEPOINT institution_directory_profiles');
      if (error.code !== '42883') throw error;
      // Mantém o diretório acessível até a migração que cria a nova função.
      result = await client.query(`
        SELECT institution_id AS id, name, acronym, country_code, city, region,
               category, is_verified, logo_media_id, student_count AS profile_count
          FROM impacta.get_institution_directory()
         ORDER BY student_count DESC, name, institution_id
      `);
    }
    return result.rows.map((row) => ({ ...row, profile_count: Number(row.profile_count || 0) }));
  });
  res.set('Cache-Control', 'private, no-store');
  res.json({ institutions });
}));

router.get('/admin/institutions', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  const pagination = adminPagination(req);
  const institutions = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(`
      SELECT COUNT(*) OVER()::int AS "__total",
             i.id, i.name, i.acronym, i.country_code, i.city, i.region, i.category, i.website_url,
             i.is_verified, i.is_active, i.created_at,
             (SELECT COUNT(*) FROM impacta.users u WHERE u.institution_id = i.id AND u.deleted_at IS NULL)::int AS users
        FROM impacta.institutions i ORDER BY i.name LIMIT $1 OFFSET $2
    `, [pagination.pageSize, pagination.offset]);
    return result.rows;
  });
  const page = adminPageResponse(institutions, pagination);
  res.json({ institutions: page.rows, pagination: page.pagination });
}));

router.post('/admin/institutions', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  const name = cleanText(req.body?.name, 255);
  const acronym = cleanText(req.body?.acronym, 30).toUpperCase();
  const countryCode = typeof req.body?.countryCode === 'string' ? req.body.countryCode.trim().toUpperCase() : '';
  const city = cleanText(req.body?.city, 120) || null;
  const region = cleanText(req.body?.region, 120) || null;
  const category = cleanText(req.body?.category, 30);
  const rawWebsite = cleanText(req.body?.websiteUrl, 2048);
  if (name.length < 2) return res.status(400).json({ error: 'Indica o nome da instituição com pelo menos 2 caracteres.' });
  if (!acronym) return res.status(400).json({ error: 'Indica a sigla da instituição.' });
  if (!/^[A-Z]{2}$/.test(countryCode)) return res.status(400).json({ error: 'Indica um código de país válido com duas letras, por exemplo AO.' });
  if (!['university', 'polytechnic', 'institute', 'high_school', 'other'].includes(category)) {
    return res.status(400).json({ error: 'Escolhe um tipo válido para a instituição.' });
  }

  const slug = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120);
  if (slug.length < 2) return res.status(400).json({ error: 'O nome precisa de conter letras ou números para gerar a identificação da instituição.' });

  let websiteUrl = null;
  if (rawWebsite) {
    try {
      const parsed = new URL(rawWebsite);
      if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error('invalid');
      websiteUrl = parsed.href;
    } catch (_) {
      return res.status(400).json({ error: 'Indica um endereço oficial válido, iniciado por http:// ou https://.' });
    }
  }

  try {
    const institution = await database.withUserTransaction(req.user.id, async (client) => {
      const created = await client.query(`
        INSERT INTO impacta.institutions
          (country_code, name, slug, acronym, city, region, category, website_url)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        RETURNING id, name, acronym, country_code, city, region, category, website_url,
                  is_verified, is_active, created_at
      `, [countryCode, name, slug, acronym, city, region, category, websiteUrl]);
      const row = created.rows[0];
      await client.query(
        `INSERT INTO impacta.administrative_audit_log
           (actor_user_id, action, target_type, target_id, reason, before_state, after_state)
         VALUES ($1, 'institution_created', 'institution', $2, $3, NULL, $4::jsonb)`,
        [req.user.id, row.id, cleanText(req.body?.reason, 1000) || null, JSON.stringify(row)]
      );
      return row;
    });
    return res.status(201).json({ institution });
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ error: 'Já existe uma instituição com esta sigla ou nome neste país.' });
    }
    throw error;
  }
}));

router.get('/admin/audit', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  const pagination = adminPagination(req);
  const audit = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(`
      SELECT COUNT(*) OVER()::int AS "__total",
             a.id, a.action, a.target_type, a.target_id, a.reason, a.before_state, a.after_state,
             a.created_at, u.display_name AS actor_name, u.is_verified AS actor_verified,
             u.avatar_media_id AS actor_avatar_media_id
        FROM impacta.administrative_audit_log a LEFT JOIN impacta.users u ON u.id = a.actor_user_id
       ORDER BY a.created_at DESC, a.id DESC LIMIT $1 OFFSET $2
    `, [pagination.pageSize, pagination.offset]);
    return result.rows;
  });
  const page = adminPageResponse(audit, pagination);
  res.json({ audit: page.rows, pagination: page.pagination });
}));

router.patch('/admin/users/:id', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Utilizador inválido.' });
  const hasStatus = Object.prototype.hasOwnProperty.call(req.body || {}, 'status');
  const status = ['active', 'suspended', 'disabled'].includes(req.body?.status) ? req.body.status : '';
  const hasVerification = Object.prototype.hasOwnProperty.call(req.body || {}, 'is_verified');
  const verified = typeof req.body?.is_verified === 'boolean' ? req.body.is_verified : null;
  if (hasStatus && !status) return res.status(400).json({ error: 'Escolhe um estado válido para a conta.' });
  if (hasVerification && verified === null) return res.status(400).json({ error: 'Indica um valor válido para o selo de verificação.' });
  if (!hasStatus && !hasVerification) return res.status(400).json({ error: 'Indica o estado da conta ou do selo de verificação.' });
  if (verified !== null && !cleanText(req.body?.reason, 1000)) {
    return res.status(400).json({ error: 'Regista o motivo para conceder ou retirar o selo.' });
  }
  const result = await database.withUserTransaction(req.user.id, async (client) => {
    const current = await client.query(`
      SELECT u.id, impacta.get_admin_user_status(u.id) AS status, u.is_verified,
             EXISTS (SELECT 1 FROM impacta.user_credentials c
                      WHERE c.user_id = u.id AND c.email_verified_at IS NOT NULL) AS email_verified,
             EXISTS (SELECT 1 FROM impacta.privileged_role_assignments r
                      WHERE r.user_id = u.id AND r.role = 'admin' AND r.revoked_at IS NULL) AS is_admin
        FROM impacta.users u WHERE u.id = $1 FOR UPDATE
    `, [req.params.id]);
    if (!current.rowCount) return { error: 'Conta não encontrada.', statusCode: 404 };
    const before = current.rows[0];
    if (status && (before.is_admin || before.id === req.user.id)) return { error: 'Esta conta protegida não pode ser alterada.', statusCode: 409 };
    if (status && ['deleted', 'pending_verification'].includes(before.status)) return { error: 'Esta conta não pode mudar para o estado escolhido.', statusCode: 409 };
    if (status === 'active' && !before.email_verified) return { error: 'A conta só pode ser reactivada depois de confirmar o email.', statusCode: 409 };
    if (verified !== null && ['deleted', 'pending_verification'].includes(before.status)) {
      return { error: 'O selo não pode ser alterado numa conta indisponível.', statusCode: 409 };
    }
    let afterStatus = before.status;
    let afterVerified = before.is_verified;
    if (status) {
      const updated = await client.query(
        'SELECT impacta.set_admin_user_status($1, $2) AS status',
        [req.params.id, status]
      );
      if (!updated.rows[0]?.status) return { error: 'Conta não encontrada.', statusCode: 404 };
      afterStatus = updated.rows[0].status;
    }
    if (verified !== null) {
      const updated = await client.query(
        'SELECT impacta.set_user_verification_status($1, $2) AS updated', [req.params.id, verified]
      );
      if (!updated.rows[0]?.updated) return { error: 'Conta não encontrada.', statusCode: 404 };
      afterVerified = verified;
    }
    const after = { id: before.id, status: afterStatus, is_verified: afterVerified };
    if (verified === true) {
      const pending = await client.query(
        "SELECT id FROM impacta.user_verification_requests WHERE user_id = $1 AND status = 'pending' FOR UPDATE",
        [req.params.id]
      );
      for (const application of pending.rows) {
        await client.query(
          `UPDATE impacta.user_verification_requests
              SET status = 'approved', reviewed_by = $2, reviewed_at = NOW(),
                  review_note = COALESCE(NULLIF($3, ''), 'Selo concedido directamente pela administração.')
            WHERE id = $1`,
          [application.id, req.user.id, cleanText(req.body?.reason, 1000)]
        );
      }
    }
    await client.query(
      `INSERT INTO impacta.administrative_audit_log
         (actor_user_id, action, target_type, target_id, reason, before_state, after_state)
       VALUES ($1, $2, 'user', $3, $4, $5::jsonb, $6::jsonb)`,
      [req.user.id,
        status && verified !== null ? `user_${status}_and_seal_${verified ? 'granted' : 'revoked'}`
          : status ? `user_${status}` : (verified ? 'user_seal_granted' : 'user_seal_revoked'), req.params.id,
        cleanText(req.body?.reason, 1000) || null,
        JSON.stringify({ status: before.status, is_verified: before.is_verified }), JSON.stringify(after)]
    );
    return { user: after };
  });
  if (result.error) return res.status(result.statusCode).json({ error: result.error });
  res.json(result);
}));

router.patch('/admin/communities/:id', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Comunidade inválida.' });
  const status = ['active', 'suspended'].includes(req.body?.status) ? req.body.status : '';
  if (!status) return res.status(400).json({ error: 'Escolhe um estado válido para a comunidade.' });
  const result = await database.withUserTransaction(req.user.id, async (client) => {
    const current = await client.query('SELECT id, status FROM impacta.communities WHERE id = $1 FOR UPDATE', [req.params.id]);
    if (!current.rowCount) return null;
    const before = current.rows[0];
    if (before.status === 'deleted') return { error: 'Uma comunidade eliminada não pode ser reactivada.', statusCode: 409 };
    const updated = await client.query('UPDATE impacta.communities SET status = $2 WHERE id = $1 RETURNING id, status', [req.params.id, status]);
    const after = updated.rows[0];
    await client.query(
      `INSERT INTO impacta.administrative_audit_log
         (actor_user_id, action, target_type, target_id, reason, before_state, after_state)
       VALUES ($1, $2, 'community', $3, $4, $5::jsonb, $6::jsonb)`,
      [req.user.id, `community_${status}`, req.params.id, cleanText(req.body?.reason, 1000) || null,
        JSON.stringify(before), JSON.stringify(after)]
    );
    return { community: after };
  });
  if (!result) return res.status(404).json({ error: 'Comunidade não encontrada.' });
  if (result.error) return res.status(result.statusCode).json({ error: result.error });
  res.json(result);
}));

router.patch('/admin/institutions/:id', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Instituição inválida.' });
  const active = typeof req.body?.is_active === 'boolean' ? req.body.is_active : null;
  const verified = typeof req.body?.is_verified === 'boolean' ? req.body.is_verified : null;
  if (active === null && verified === null) return res.status(400).json({ error: 'Indica se a instituição fica activa ou verificada.' });
  const result = await database.withUserTransaction(req.user.id, async (client) => {
    const current = await client.query('SELECT id, is_active, is_verified FROM impacta.institutions WHERE id = $1 FOR UPDATE', [req.params.id]);
    if (!current.rowCount) return null;
    const before = current.rows[0];
    const updated = await client.query(
      'UPDATE impacta.institutions SET is_active = $2, is_verified = $3 WHERE id = $1 RETURNING id, is_active, is_verified',
      [req.params.id, active === null ? before.is_active : active, verified === null ? before.is_verified : verified]
    );
    const after = updated.rows[0];
    await client.query(
      `INSERT INTO impacta.administrative_audit_log
         (actor_user_id, action, target_type, target_id, reason, before_state, after_state)
       VALUES ($1, 'institution_updated', 'institution', $2, $3, $4::jsonb, $5::jsonb)`,
      [req.user.id, req.params.id, cleanText(req.body?.reason, 1000) || null, JSON.stringify(before), JSON.stringify(after)]
    );
    return { institution: after };
  });
  if (!result) return res.status(404).json({ error: 'Instituição não encontrada.' });
  res.json(result);
}));

router.patch('/admin/comments/:id', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Comentário inválido.' });
  const status = ['published', 'hidden', 'deleted'].includes(req.body?.status) ? req.body.status : '';
  if (!status) return res.status(400).json({ error: 'Escolhe um estado válido para o comentário.' });
  const result = await database.withUserTransaction(req.user.id, async (client) => {
    const current = await client.query('SELECT id, status FROM impacta.comments WHERE id = $1 FOR UPDATE', [req.params.id]);
    if (!current.rowCount) return null;
    const before = current.rows[0];
    const updated = await client.query('UPDATE impacta.comments SET status = $2 WHERE id = $1 RETURNING id, status, deleted_at', [req.params.id, status]);
    const after = updated.rows[0];
    await client.query(
      `INSERT INTO impacta.administrative_audit_log
         (actor_user_id, action, target_type, target_id, reason, before_state, after_state)
       VALUES ($1, $2, 'comment', $3, $4, $5::jsonb, $6::jsonb)`,
      [req.user.id, `comment_${status}`, req.params.id, cleanText(req.body?.reason, 1000) || null,
        JSON.stringify(before), JSON.stringify(after)]
    );
    return { comment: after };
  });
  if (!result) return res.status(404).json({ error: 'Comentário não encontrado.' });
  res.json(result);
}));

router.patch('/admin/reports/:id', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Denúncia inválida.' });
  const status = ['in_review', 'resolved', 'dismissed'].includes(req.body?.status) ? req.body.status : '';
  if (!status) return res.status(400).json({ error: 'Escolhe uma acção válida para a denúncia.' });
  const note = cleanText(req.body?.note, 2000) || (status === 'in_review' ? null : 'Analisado pela administração.');
  const report = await database.withUserTransaction(req.user.id, async (client) => {
    const current = await client.query(
      'SELECT id, status, assigned_to, resolution_note FROM impacta.reports WHERE id = $1 FOR UPDATE', [req.params.id]
    );
    if (!current.rowCount) return null;
    const before = current.rows[0];
    const updated = await client.query(
      `UPDATE impacta.reports
          SET status = $2,
              assigned_to = CASE WHEN $2 = 'in_review' THEN $3 ELSE assigned_to END,
              resolution_note = CASE WHEN $2 IN ('resolved', 'dismissed') THEN $4 ELSE resolution_note END,
              reviewed_at = CASE WHEN $2 IN ('resolved', 'dismissed') THEN NOW() ELSE NULL END
        WHERE id = $1
        RETURNING id, status, assigned_to, resolution_note, reviewed_at`,
      [req.params.id, status, req.user.id, note]
    );
    const after = updated.rows[0];
    await client.query(
      `INSERT INTO impacta.administrative_audit_log
         (actor_user_id, action, target_type, target_id, reason, before_state, after_state)
       VALUES ($1, $2, 'report', $3, $4, $5::jsonb, $6::jsonb)`,
      [req.user.id, `report_${status}`, req.params.id, note, JSON.stringify(before), JSON.stringify(after)]
    );
    return after;
  });
  if (!report) return res.status(404).json({ error: 'A denúncia já não existe.' });
  res.json({ report });
}));

router.patch('/admin/posts/:id', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Publicação inválida.' });
  const status = ['published', 'hidden', 'deleted'].includes(req.body?.status) ? req.body.status : '';
  if (!status) return res.status(400).json({ error: 'Escolhe um estado válido para a publicação.' });
  const post = await database.withUserTransaction(req.user.id, async (client) => {
    const current = await client.query(
      'SELECT id, status, post_type, visibility FROM impacta.posts WHERE id = $1 FOR UPDATE', [req.params.id]
    );
    if (!current.rowCount) return null;
    const before = current.rows[0];
    const updated = await client.query(
      'UPDATE impacta.posts SET status = $2 WHERE id = $1 RETURNING id, status, post_type, visibility, deleted_at',
      [req.params.id, status]
    );
    const after = updated.rows[0];
    await client.query(
      `INSERT INTO impacta.administrative_audit_log
         (actor_user_id, action, target_type, target_id, reason, before_state, after_state)
       VALUES ($1, $2, 'post', $3, $4, $5::jsonb, $6::jsonb)`,
      [req.user.id, `post_${status}`, req.params.id, cleanText(req.body?.reason, 1000) || null, JSON.stringify(before), JSON.stringify(after)]
    );
    return after;
  });
  if (!post) return res.status(404).json({ error: 'A publicação já não existe.' });
  res.json({ post });
}));

router.get('/notifications', requireUser, asyncRoute(async (req, res) => {
  const notifications = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(
      `SELECT n.id, n.type, n.entity_type, n.entity_id, n.payload, n.read_at, n.created_at,
              actor.id AS actor_id, actor.display_name AS actor_name,
              actor.handle AS actor_handle, actor.is_verified AS actor_is_verified,
              actor.avatar_media_id AS actor_avatar_media_id
         FROM impacta.notifications n
         LEFT JOIN impacta.users actor ON actor.id = n.actor_id
        WHERE n.user_id = $1
        ORDER BY n.created_at DESC, n.id DESC
        LIMIT 100`,
      [req.user.id]
    );
    return result.rows.map((row) => ({
      ...row,
      ...notificationActorFields(row),
      time: relativeTime(row.created_at),
      unread: !row.read_at
    }));
  });
  res.json({ notifications });
}));

router.post('/notifications/read-all', requireUser, asyncRoute(async (req, res) => {
  const result = await database.withUserTransaction(req.user.id, async (client) => {
    const updated = await client.query(
      `UPDATE impacta.notifications
          SET read_at = NOW()
        WHERE user_id = $1 AND read_at IS NULL
        RETURNING id`,
      [req.user.id]
    );
    return updated.rowCount;
  });
  res.json({ updated: result });
}));

router.get('/inbox', requireUser, asyncRoute(async (req, res) => {
  const inbox = await database.withUserTransaction(req.user.id, async (client) => {
    const conversations = await client.query(
      `SELECT c.id, c.kind, c.title, cp.last_read_at,
              other.id AS other_user_id, other.is_verified AS other_is_verified,
              other.display_name AS other_name, other.handle AS other_handle,
              other.avatar_media_id AS other_avatar_media_id,
              last_message.body AS preview, last_message.created_at AS message_at,
              (SELECT COUNT(*) FROM impacta.messages unread
                WHERE unread.conversation_id = c.id AND unread.deleted_at IS NULL
                  AND unread.sender_id <> $1
                  AND unread.created_at > COALESCE(cp.last_read_at, cp.joined_at)) AS unread
         FROM impacta.conversation_participants cp
         JOIN impacta.conversations c ON c.id = cp.conversation_id AND c.deleted_at IS NULL
         LEFT JOIN LATERAL (
           SELECT m.body, m.created_at
             FROM impacta.messages m
            WHERE m.conversation_id = c.id AND m.deleted_at IS NULL
            ORDER BY m.created_at DESC, m.id DESC LIMIT 1
         ) last_message ON TRUE
         LEFT JOIN LATERAL (
            SELECT u.id, u.display_name, u.handle, u.is_verified, u.avatar_media_id
             FROM impacta.conversation_participants other_cp
             JOIN impacta.users u ON u.id = other_cp.user_id
            WHERE other_cp.conversation_id = c.id AND other_cp.user_id <> $1
              AND other_cp.left_at IS NULL
            ORDER BY other_cp.joined_at LIMIT 1
         ) other ON TRUE
        WHERE cp.user_id = $1 AND cp.left_at IS NULL
        ORDER BY COALESCE(last_message.created_at, c.created_at) DESC
        LIMIT 100`,
      [req.user.id]
    );
    const messages = conversations.rows.map((row) => {
      const name = row.title || row.other_name || '';
      return {
        id: row.id, name, initials: initials(name), type: row.kind,
        userId: row.kind === 'direct' ? row.other_user_id : null,
        verified: Boolean(row.other_is_verified),
        avatarUrl: row.kind === 'direct' && row.other_avatar_media_id ? `/api/media/${row.other_avatar_media_id}` : null,
        preview: row.preview || '', time: row.message_at ? relativeTime(row.message_at) : '',
        unread: Number(row.unread || 0), handle: row.other_handle || ''
      };
    });
    const notificationRows = await client.query(
      `SELECT n.id, n.type, n.entity_type, n.entity_id, n.payload, n.read_at, n.created_at,
              actor.id AS actor_id, actor.is_verified AS actor_is_verified,
              actor.display_name AS actor_name, actor.handle AS actor_handle,
              actor.avatar_media_id AS actor_avatar_media_id
         FROM impacta.notifications n
         LEFT JOIN impacta.users actor ON actor.id = n.actor_id
        WHERE n.user_id = $1
        ORDER BY n.created_at DESC, n.id DESC
        LIMIT 100`,
      [req.user.id]
    );
    const notifications = notificationRows.rows.map((row) => ({
      id: row.id, type: row.type, entity_type: row.entity_type, entity_id: row.entity_id,
      ...notificationActorFields(row), payload: row.payload || {},
      time: relativeTime(row.created_at), unread: !row.read_at
    }));
    const unreadCounts = await queryInboxUnreadCounts(client, req.user.id);
    return { messages, notifications, mentions: notifications.filter((item) => item.type === 'mention'), unreadCounts };
  });
  res.json(inbox);
}));

router.get('/feed/top-engaged', requireUser, asyncRoute(async (req, res) => {
  const posts = await database.withUserTransaction(req.user.id, async (client) => {
    const feedFilters = await loadFeedFilters(client, req.user.id);
    return queryPosts(client, req.user.id, {
      limit: 5, sortBy: 'engagement', publicOnly: true, excludeHiddenAuthors: true, feedFilters
    });
  });
  res.json({ posts });
}));

router.get('/feed/hidden-users', requireUser, asyncRoute(async (req, res) => {
  const users = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(
      `SELECT h.hidden_user_id AS id
         FROM impacta.hidden_feed_users h
        WHERE h.user_id = $1
        ORDER BY h.created_at DESC, h.hidden_user_id`,
      [req.user.id]
    );
    return result.rows.map((row) => ({ id: row.id }));
  });
  res.json({ users });
}));

router.get('/reels', requireUser, asyncRoute(async (req, res) => {
  const requestedLimit = Number.parseInt(req.query.limit, 10);
  const requestedOffset = Number.parseInt(req.query.offset, 10);
  const limit = Number.isInteger(requestedLimit) ? Math.min(48, Math.max(1, requestedLimit)) : 24;
  const offset = Number.isInteger(requestedOffset) ? Math.min(10000000, Math.max(0, requestedOffset)) : 0;
  const rows = await database.withUserTransaction(req.user.id, async (client) => {
    const feedFilters = await loadFeedFilters(client, req.user.id);
    return queryPosts(client, req.user.id, { type: 'reel', limit: limit + 1, offset, feedFilters });
  });
  const reels = rows.slice(0, limit);
  res.json({ reels, hasMore: rows.length > limit, nextOffset: offset + reels.length });
}));

router.get('/feed', requireUser, asyncRoute(async (req, res) => {
  const tab = ['foryou', 'following', 'popular', 'latest'].includes(req.query.tab) ? req.query.tab : 'foryou';
  const posts = await database.withUserTransaction(req.user.id, async (client) => {
    const feedFilters = await loadFeedFilters(client, req.user.id);
    return queryPosts(client, req.user.id, {
      limit: req.query.limit,
      sortBy: tab === 'latest' ? 'latest' : 'engagement',
      followingOnly: tab === 'following',
      excludeHiddenAuthors: true,
      feedFilters
    });
  });
  res.json({ posts });
}));

router.get('/posts/:id', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Publica\u00e7\u00e3o inv\u00e1lida.' });
  const posts = await database.withUserTransaction(req.user.id, (client) =>
    queryPosts(client, req.user.id, { postId: req.params.id, limit: 1 })
  );
  if (!posts.length) return res.status(404).json({ error: 'Esta publica\u00e7\u00e3o n\u00e3o est\u00e1 dispon\u00edvel.' });
  res.json({ post: posts[0] });
}));

router.post('/posts/:id/report', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Publicação inválida.' });
  const reasons = new Set(['spam', 'harassment', 'misinformation', 'inappropriate', 'copyright', 'hate_speech', 'impersonation', 'other']);
  const reason = cleanText(req.body?.reason, 30);
  if (!reasons.has(reason)) return res.status(400).json({ error: 'Escolhe um motivo válido para a denúncia.' });
  const description = cleanText(req.body?.description, 2000) || null;
  try {
    const report = await database.withUserTransaction(req.user.id, async (client) => {
      const target = await client.query(
        `SELECT p.author_id
           FROM impacta.posts p
          WHERE p.id = $1 AND p.status = 'published' AND p.deleted_at IS NULL
            AND impacta.can_view_post(p.id)`,
        [req.params.id]
      );
      if (!target.rowCount) return { error: 'Esta publicação já não está disponível.', status: 404 };
      if (String(target.rows[0].author_id) === String(req.user.id)) {
        return { error: 'Não podes denunciar uma publicação da tua própria conta.', status: 400 };
      }
      const inserted = await client.query(
        `INSERT INTO impacta.reports (reporter_id, post_id, reason, description)
         VALUES ($1, $2, $3, $4)
         RETURNING id, post_id, reason, description, status, created_at`,
        [req.user.id, req.params.id, reason, description]
      );
      return { report: inserted.rows[0] };
    });
    if (report.error) return res.status(report.status).json({ error: report.error });
    return res.status(201).json(report);
  } catch (error) {
    if (error.code === '23505' && error.constraint === 'reports_pending_post_once_idx') {
      return res.status(409).json({ error: 'Já enviaste uma denúncia pendente para esta publicação.' });
    }
    throw error;
  }
}));

router.get('/search', requireUser, asyncRoute(async (req, res) => {
  const query = cleanText(req.query.q, 120);
  if (query.length < 2) return res.json({ results: [] });
  const topicMatch = query.match(/^#([\p{L}\p{N}_]{1,64})$/u);
  const topicTag = topicMatch?.[1] || null;
  const topicOffset = topicTag ? Math.max(0, Math.min(100000, Number.parseInt(req.query.offset, 10) || 0)) : 0;
  const personQuery = query.replace(/^@/, '').trim();
  const peopleOffset = topicTag ? 0 : Math.max(0, Math.min(5000, Number.parseInt(req.query.offset, 10) || 0));
  const results = await database.withUserTransaction(req.user.id, async (client) => {
    const posts = await queryPosts(client, req.user.id, topicTag
      ? { hashtag: topicTag, limit: 31, offset: topicOffset }
      : { query, limit: 30 });
    if (topicTag) {
      const hasMore = posts.length > 30;
      return {
        results: posts.slice(0, 30).map((post) => ({ type: 'post', id: post.id, title: post.subject || post.content, author: post.userName, meta: post.time, post })),
        hasMore
      };
    }
    const users = personQuery.length < 2 ? { rows: [] } : await client.query(
      `SELECT u.id, u.handle, u.display_name, u.account_type, u.academic_major, u.academic_year,
              u.province, u.city, u.bio, u.preferred_language, u.profile_visibility, u.avatar_media_id,
              u.is_verified, COALESCE(i.name, u.custom_institution_name) AS institution_name,
              EXISTS (SELECT 1 FROM impacta.follows f WHERE f.follower_id = $1 AND f.followed_id = u.id) AS followed
         FROM impacta.users u LEFT JOIN impacta.institutions i ON i.id = u.institution_id
        WHERE impacta.can_view_active_profile(u.id)
          AND u.profile_visibility = 'public'
          AND (
            u.display_name ILIKE $2 OR u.handle ILIKE $2
            OR COALESCE(i.name, u.custom_institution_name, '') ILIKE $2
            OR COALESCE(u.academic_major, '') ILIKE $2
            OR COALESCE(u.academic_year, '') ILIKE $2
            OR COALESCE(u.city, '') ILIKE $2
            OR COALESCE(u.province, '') ILIKE $2
          )
        ORDER BY CASE
          WHEN lower(u.handle::text) = lower($3) THEN 0
          WHEN u.handle::text ILIKE $3 || '%' THEN 1
          WHEN u.display_name ILIKE $3 || '%' THEN 2
          WHEN COALESCE(i.name, u.custom_institution_name, '') ILIKE $3 || '%' THEN 3
          WHEN COALESCE(u.academic_major, '') ILIKE $3 || '%' THEN 4
          ELSE 5
        END, lower(u.display_name), lower(u.handle::text)
        LIMIT 21 OFFSET $4`,
      [req.user.id, `%${personQuery}%`, personQuery, peopleOffset]
    );
    const communities = await client.query(
      `SELECT c.id, c.name, c.slug, c.description, c.category, c.visibility,
              c.institution_id, community_institution.name AS institution_name,
              membership.status AS membership_status
         FROM impacta.communities c
         LEFT JOIN impacta.institutions community_institution ON community_institution.id = c.institution_id
         LEFT JOIN impacta.community_memberships membership
           ON membership.community_id = c.id AND membership.user_id = $1
        WHERE c.status = 'active' AND c.deleted_at IS NULL AND c.name ILIKE $2
        ORDER BY c.is_official DESC, c.name LIMIT 20`,
      [req.user.id, `%${query}%`]
    );
    const matchedUsers = users.rows.slice(0, 20);
    return { results: [
      ...posts.map((post) => ({ type: 'post', id: post.id, title: post.subject || post.content, author: post.userName, meta: post.time, post })),
      ...matchedUsers.map((row) => ({
        type: 'user', id: row.id, title: row.display_name, author: `@${row.handle}`,
        meta: row.institution_name || row.academic_major || '', followed: Boolean(row.followed),
        accountType: row.account_type || '',
        institution: row.institution_name || '', academicMajor: row.academic_major || '',
        academicYear: row.academic_year || '', city: row.city || '', province: row.province || '',
        initials: initials(row.display_name), verified: Boolean(row.is_verified),
        avatarUrl: row.avatar_media_id ? `/api/media/${row.avatar_media_id}` : null
      })),
      ...communities.rows.map((row) => ({
        type: 'community', id: row.id, title: row.name, meta: row.description || row.category || '',
        institutionId: row.institution_id || null, institutionName: row.institution_name || '',
        visibility: row.visibility, membershipStatus: row.membership_status || null,
        joined: row.membership_status === 'active'
      }))
    ], hasMore: false, userHasMore: users.rows.length > 20 };
  });
  res.json(results);
}));

router.get('/profile', requireUser, asyncRoute(async (req, res) => {
  const data = await database.withUserTransaction(req.user.id, async (client) => ({
    user: await currentProfile(client, req.user.id),
    posts: await queryPosts(client, req.user.id, { limit: 100 })
  }));
  res.json(data);
}));

router.get('/learning-progress', requireUser, asyncRoute(async (req, res) => {
  const contentType = req.query.contentType ? String(req.query.contentType) : null;
  const contentId = req.query.contentId ? String(req.query.contentId) : null;
  if ((contentType && !['reel', 'material'].includes(contentType)) ||
      (contentId && !validId(contentId)) || (contentId && !contentType)) {
    return res.status(400).json({ error: 'Indica um conteúdo válido para retomar o estudo.' });
  }
  const progress = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(
      `SELECT content_type, content_id, position_seconds, duration_seconds, notes, revision, updated_at
         FROM impacta.user_learning_progress
        WHERE user_id = $1
          AND ($2::text IS NULL OR content_type = $2)
          AND ($3::uuid IS NULL OR content_id = $3)
        ORDER BY updated_at DESC LIMIT 100`,
      [req.user.id, contentType, contentId]
    );
    return result.rows.map((row) => ({
      contentType: row.content_type, contentId: row.content_id,
      positionSeconds: Number(row.position_seconds), durationSeconds: Number(row.duration_seconds),
      notes: row.notes || '', revision: Number(row.revision), updatedAt: row.updated_at
    }));
  });
  res.setHeader('Cache-Control', 'private, no-store');
  res.json({ progress });
}));

router.put('/learning-progress/:contentType/:contentId', requireUser, asyncRoute(async (req, res) => {
  const { contentType, contentId } = req.params;
  const positionSeconds = Number(req.body?.positionSeconds);
  const durationSeconds = Number(req.body?.durationSeconds || 0);
  const notes = String(req.body?.notes || '');
  const clientRevision = Number(req.body?.revision || 0);
  if (!['reel', 'material'].includes(contentType) || !validId(contentId) ||
      !Number.isFinite(positionSeconds) || positionSeconds < 0 || positionSeconds > 604800 ||
      !Number.isFinite(durationSeconds) || durationSeconds < 0 || durationSeconds > 604800 ||
      notes.length > 3000 || !Number.isSafeInteger(clientRevision) || clientRevision < 0) {
    return res.status(400).json({ error: 'Os dados de progresso ou as notas não são válidos.' });
  }
  const saved = await database.withUserTransaction(req.user.id, async (client) => {
    const accessible = contentType === 'reel'
      ? await client.query(
        `SELECT id FROM impacta.posts
          WHERE id = $1 AND post_type = 'reel' AND status = 'published'
            AND deleted_at IS NULL AND impacta.can_view_post(id)`, [contentId])
      : await client.query(
        `SELECT media.id FROM impacta.media_assets media
          JOIN impacta.post_media link ON link.media_asset_id = media.id
          JOIN impacta.posts post ON post.id = link.post_id
         WHERE media.id = $1 AND media.status = 'ready'
           AND post.status = 'published' AND post.deleted_at IS NULL
           AND impacta.can_view_post(post.id) LIMIT 1`, [contentId]);
    if (!accessible.rowCount) return null;
    const result = await client.query(
      `INSERT INTO impacta.user_learning_progress
         (user_id, content_type, content_id, position_seconds, duration_seconds, notes)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (user_id, content_type, content_id) DO UPDATE SET
         position_seconds = CASE
           WHEN impacta.user_learning_progress.revision <= $7
             THEN EXCLUDED.position_seconds ELSE impacta.user_learning_progress.position_seconds END,
         duration_seconds = CASE
           WHEN impacta.user_learning_progress.revision <= $7
             THEN EXCLUDED.duration_seconds ELSE impacta.user_learning_progress.duration_seconds END,
         notes = CASE
           WHEN impacta.user_learning_progress.revision <= $7
             THEN EXCLUDED.notes ELSE impacta.user_learning_progress.notes END,
         revision = GREATEST(impacta.user_learning_progress.revision, $7) + 1,
         updated_at = NOW()
       RETURNING content_type, content_id, position_seconds, duration_seconds, notes, revision, updated_at`,
      [req.user.id, contentType, contentId, positionSeconds, durationSeconds, cleanText(notes, 3000), clientRevision]
    );
    const row = result.rows[0];
    return {
      contentType: row.content_type, contentId: row.content_id,
      positionSeconds: Number(row.position_seconds), durationSeconds: Number(row.duration_seconds),
      notes: row.notes || '', revision: Number(row.revision), updatedAt: row.updated_at
    };
  });
  if (!saved) return res.status(404).json({ error: 'Este conteúdo já não está disponível para a tua conta.' });
  res.setHeader('Cache-Control', 'private, no-store');
  res.json({ progress: saved });
}));

router.get('/profile/metrics', requireUser, asyncRoute(async (req, res) => {
  const period = String(req.query.period || '30');
  const days = period === 'all' ? 0 : Number(period);
  if (![0, 7, 30, 90, 365].includes(days)) {
    return res.status(400).json({ error: 'Escolhe um período válido para as métricas.' });
  }
  const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 25));
  const offset = Math.max(0, Number.parseInt(req.query.offset, 10) || 0);

  const data = await database.withUserTransaction(req.user.id, async (client) => {
    const postsCte = `
      WITH own_posts AS (
        SELECT p.id,
               p.post_type,
               p.subject_area,
               LEFT(COALESCE(NULLIF(BTRIM(p.content), ''), NULLIF(BTRIM(p.subject_area), ''), 'Publicação sem texto'), 180) AS excerpt,
               COALESCE(p.published_at, p.created_at) AS published_at,
               (SELECT COUNT(*)::int FROM impacta.post_likes l WHERE l.post_id = p.id) AS likes,
               (SELECT COUNT(*)::int FROM impacta.comments c
                 WHERE c.post_id = p.id AND c.status = 'published' AND c.deleted_at IS NULL) AS comments,
               (SELECT COUNT(*)::int FROM impacta.post_share_events s WHERE s.post_id = p.id) AS shares,
               (SELECT COUNT(*)::int FROM impacta.post_material_events e
                 WHERE e.post_id = p.id AND e.event_type = 'read') AS material_reads,
               (SELECT COUNT(*)::int FROM impacta.post_material_events e
                 WHERE e.post_id = p.id AND e.event_type = 'download') AS material_downloads,
               (SELECT COUNT(*)::int FROM impacta.post_material_events e
                 WHERE e.post_id = p.id AND e.event_type = 'offline') AS offline_saves
          FROM impacta.posts p
         WHERE p.author_id = $1
           AND p.shared_post_id IS NULL
           AND p.status = 'published'
           AND p.deleted_at IS NULL
           AND ($2::int = 0 OR COALESCE(p.published_at, p.created_at) >= NOW() - ($2::int * INTERVAL '1 day'))
      )
    `;
    const summaryResult = await client.query(`${postsCte}
      SELECT COUNT(*)::int AS posts,
             COALESCE(SUM(likes), 0)::int AS likes,
             COALESCE(SUM(comments), 0)::int AS comments,
             COALESCE(SUM(shares), 0)::int AS shares,
             COALESCE(SUM(material_reads), 0)::int AS material_reads,
             COALESCE(SUM(material_downloads), 0)::int AS material_downloads,
             COALESCE(SUM(offline_saves), 0)::int AS offline_saves,
             COALESCE(SUM(likes + comments + shares + material_reads + material_downloads + offline_saves), 0)::int AS interactions
        FROM own_posts
    `, [req.user.id, days]);
    const postsResult = await client.query(`${postsCte}
      SELECT id, post_type, subject_area, excerpt, published_at,
             likes, comments, shares, material_reads, material_downloads, offline_saves,
             (likes + comments + shares + material_reads + material_downloads + offline_saves)::int AS interactions
        FROM own_posts
       ORDER BY interactions DESC, published_at DESC, id DESC
       LIMIT $3 OFFSET $4
    `, [req.user.id, days, limit, offset]);
    const summary = summaryResult.rows[0] || {};
    return {
      period_days: days || null,
      summary,
      posts: postsResult.rows,
      pagination: {
        limit,
        offset,
        total: Number(summary.posts || 0),
        has_more: offset + postsResult.rowCount < Number(summary.posts || 0)
      }
    };
  });
  res.set('Cache-Control', 'private, no-store');
  res.json(data);
}));

router.patch('/profile', requireUser, asyncRoute(async (req, res) => {
  const body = req.body || {};
  const hasAcademicMajor = Object.prototype.hasOwnProperty.call(body, 'academicMajor');
  const hasAccountType = Object.prototype.hasOwnProperty.call(body, 'accountType');
  const hasInstitutionFields = ['institutionId', 'customInstitutionName', 'customInstitutionProvince']
    .some((field) => Object.prototype.hasOwnProperty.call(body, field));
  const hasBio = Object.prototype.hasOwnProperty.call(body, 'bio');
  const hasCity = Object.prototype.hasOwnProperty.call(body, 'city');
  const hasProvince = Object.prototype.hasOwnProperty.call(body, 'province');
  const hasPreferredLanguage = Object.prototype.hasOwnProperty.call(body, 'preferredLang');
  const hasProfileVisibility = Object.prototype.hasOwnProperty.call(body, 'profileVisibility');
  const hasIdentityLabel = Object.prototype.hasOwnProperty.call(body, 'identityLabel');
  const hasAcademicYear = Object.prototype.hasOwnProperty.call(body, 'academicYear');
  const hasProfileDetails = Object.prototype.hasOwnProperty.call(body, 'profileDetails');
  const hasSocialLinks = Object.prototype.hasOwnProperty.call(body, 'socialLinks');
  const hasPreferences = ['showSocialLinks', 'emailNotifications', 'pushNotifications', 'connectionMode',
    'learningPreferences', 'accessibilityPreferences', 'feedFilters']
    .some((field) => Object.prototype.hasOwnProperty.call(body, field));
  if (!hasAcademicMajor && !hasAccountType && !hasInstitutionFields && !hasBio &&
      !hasCity && !hasProvince && !hasPreferredLanguage && !hasProfileVisibility &&
      !hasIdentityLabel && !hasAcademicYear && !hasProfileDetails && !hasSocialLinks && !hasPreferences) {
    return res.status(400).json({ error: 'Indica os dados do perfil que queres atualizar.' });
  }
  const accountType = hasAccountType ? body.accountType : null;
  if (hasAccountType && !['student', 'professor', 'creator'].includes(accountType)) {
    return res.status(400).json({ error: 'Escolhe estudante, docente ou outro perfil.' });
  }
  const academicMajor = hasAcademicMajor ? cleanText(body.academicMajor, 200) : null;
  const submittedInstitutionId = body.institutionId === '' || body.institutionId === undefined
    ? null : body.institutionId;
  if (hasInstitutionFields && submittedInstitutionId !== null && !validId(submittedInstitutionId)) {
    return res.status(400).json({ error: 'A instituição selecionada é inválida.' });
  }
  const institutionId = submittedInstitutionId;
  const customInstitutionName = hasInstitutionFields ? cleanText(body.customInstitutionName, 255) : '';
  const customInstitutionProvince = customInstitutionName
    ? cleanText(body.customInstitutionProvince, 120) : '';
  if (customInstitutionName && customInstitutionName.length < 2) {
    return res.status(400).json({ error: 'O nome da instituição deve ter pelo menos 2 caracteres.' });
  }
  if (institutionId && customInstitutionName) {
    return res.status(400).json({ error: 'Escolhe uma instituição da lista ou escreve outra, não ambas.' });
  }
  const bio = hasBio ? cleanText(body.bio, 500) : null;
  const city = hasCity ? cleanText(body.city, 120) : null;
  const province = hasProvince ? cleanText(body.province, 120) : null;
  const preferredLanguage = hasPreferredLanguage ? body.preferredLang : null;
  if (hasPreferredLanguage && !['pt-AO', 'en', 'fr'].includes(preferredLanguage)) {
    return res.status(400).json({ error: 'Escolhe um idioma disponível.' });
  }
  const profileVisibility = hasProfileVisibility ? body.profileVisibility : null;
  if (hasProfileVisibility && !['public', 'private'].includes(profileVisibility)) {
    return res.status(400).json({ error: 'Escolhe um perfil público ou privado.' });
  }
  const identityLabel = hasIdentityLabel ? cleanText(body.identityLabel, 80) : null;
  const academicYear = hasAcademicYear ? cleanText(body.academicYear, 60) : null;
  if (hasAcademicYear && academicYear && !/^(1|2|3|4|5)(º|o) Ano$|^(Mestrado|Doutoramento|Outro)$/i.test(academicYear)) {
    return res.status(400).json({ error: 'Indica um ano de estudo válido.' });
  }
  if (hasProfileDetails && (!body.profileDetails || typeof body.profileDetails !== 'object' || Array.isArray(body.profileDetails))) {
    return res.status(400).json({ error: 'Confirma os dados complementares do perfil.' });
  }
  const detailsInput = hasProfileDetails ? body.profileDetails : {};
  if (hasProfileDetails && detailsInput.feedArea !== undefined && typeof detailsInput.feedArea !== 'string') {
    return res.status(400).json({ error: 'Indica uma área de conteúdo válida.' });
  }
  const contentArea = hasProfileDetails ? cleanText(detailsInput.feedArea, 100) : '';
  if (hasProfileDetails && detailsInput.contentCreator !== undefined && typeof detailsInput.contentCreator !== 'boolean') {
    return res.status(400).json({ error: 'Confirma se publicas conteúdo como criador.' });
  }
  const profileDetails = {
    degree: cleanText(detailsInput.degree, 100),
    department: cleanText(detailsInput.department, 160),
    teachingCourses: cleanText(detailsInput.teachingCourses, 300),
    officeHours: cleanText(detailsInput.officeHours, 160),
    feedArea: contentArea,
    contentCreator: detailsInput.contentCreator === true
  };
  if (Object.prototype.hasOwnProperty.call(body, 'feedFilters') && !isValidFeedFilters(body.feedFilters)) {
    return res.status(400).json({ error: 'Escolhe até 3 filtros de conteúdo válidos.' });
  }
  const socialPlatforms = ['linkedin', 'github', 'instagram', 'website', 'whatsapp'];
  const socialLinks = {};
  if (hasSocialLinks) {
    if (!body.socialLinks || typeof body.socialLinks !== 'object' || Array.isArray(body.socialLinks)) {
      return res.status(400).json({ error: 'Confirma os endereços das redes sociais.' });
    }
    for (const platform of socialPlatforms) {
      const value = cleanText(body.socialLinks[platform], 2048);
      if (value) socialLinks[platform] = value;
    }
  }
  for (const field of ['showSocialLinks', 'emailNotifications', 'pushNotifications']) {
    if (Object.prototype.hasOwnProperty.call(body, field) && typeof body[field] !== 'boolean') {
      return res.status(400).json({ error: 'Confirma as preferências de privacidade e notificação.' });
    }
  }
  if (Object.prototype.hasOwnProperty.call(body, 'connectionMode') &&
      !['automatic', 'save_data', 'full_quality'].includes(body.connectionMode)) {
    return res.status(400).json({ error: 'Escolhe um modo de ligação válido.' });
  }
  const validLearningPreferences = (value) => value && typeof value === 'object' && !Array.isArray(value) &&
    Number.isInteger(value.offlineBudgetMb) && [100, 250, 500, 1024, 2048].includes(value.offlineBudgetMb) &&
    typeof value.wifiOnly === 'boolean' &&
    ['library', 'institution', 'course', 'community'].includes(value.packageScope) &&
    Array.isArray(value.offlinePackages) && value.offlinePackages.length <= 20 &&
    value.offlinePackages.every((item) => item && typeof item === 'object' &&
      validId(item.id) && cleanText(item.name, 80) &&
      ['library', 'institution', 'course', 'community'].includes(item.scope) &&
      Array.isArray(item.mediaIds) && item.mediaIds.length <= 100 && item.mediaIds.every(validId));
  const validAccessibilityPreferences = (value) => value && typeof value === 'object' && !Array.isArray(value) &&
    ['normal', 'large', 'xlarge'].includes(value.textSize) &&
    ['highContrast', 'reduceMotion', 'captions', 'readAloud', 'largeTargets', 'easyReading']
      .every((field) => typeof value[field] === 'boolean');
  if (Object.prototype.hasOwnProperty.call(body, 'learningPreferences') && !validLearningPreferences(body.learningPreferences)) {
    return res.status(400).json({ error: 'Confirma as preferências dos pacotes offline e do espaço.' });
  }
  if (Object.prototype.hasOwnProperty.call(body, 'accessibilityPreferences') && !validAccessibilityPreferences(body.accessibilityPreferences)) {
    return res.status(400).json({ error: 'Confirma as opções de acessibilidade.' });
  }
  const result = await database.withUserTransaction(req.user.id, async (client) => {
    if (hasInstitutionFields && institutionId) {
      const selectedInstitution = await client.query(
        `SELECT i.id
           FROM impacta.institutions i
          WHERE i.id = $1`,
        [institutionId]
      );
      if (!selectedInstitution.rowCount) return { invalidInstitution: true };
    }
    await client.query(
      `UPDATE impacta.users
          SET account_type = COALESCE($1, account_type),
              academic_major = CASE WHEN $2 THEN NULLIF($3, '') ELSE academic_major END,
              institution_id = CASE WHEN $4 THEN $5::uuid ELSE institution_id END,
              custom_institution_name = CASE WHEN $4 THEN NULLIF($6, '') ELSE custom_institution_name END,
              custom_institution_province = CASE
                WHEN $4 AND NULLIF($6, '') IS NOT NULL THEN NULLIF($7, '')
                WHEN $4 THEN NULL
                ELSE custom_institution_province
              END,
              bio = CASE WHEN $8 THEN NULLIF($9, '') ELSE bio END,
              city = CASE WHEN $10 THEN NULLIF($11, '') ELSE city END,
              province = CASE WHEN $12 THEN NULLIF($13, '') ELSE province END,
              preferred_language = COALESCE($14, preferred_language),
              profile_visibility = COALESCE($15, profile_visibility),
              identity_label = CASE
                WHEN lower(btrim(regexp_replace(handle::text, '^@', ''))) = 'abel.dengue' THEN 'Fundador do Impactaao'
                WHEN $16 AND lower(btrim($17)) IN ('fundador do impacta', 'fundador do impactaao') THEN NULL
                WHEN $16 THEN NULLIF($17, '')
                WHEN lower(btrim(COALESCE(identity_label, ''))) IN ('fundador do impacta', 'fundador do impactaao') THEN NULL
                ELSE identity_label
              END,
              academic_year = CASE WHEN $18 THEN NULLIF($19, '') ELSE academic_year END,
              profile_details = CASE WHEN $20 THEN $21::jsonb ELSE profile_details END
        WHERE id = $22`,
      [accountType, hasAcademicMajor, academicMajor, hasInstitutionFields,
        institutionId, customInstitutionName, customInstitutionProvince,
        hasBio, bio, hasCity, city, hasProvince, province, preferredLanguage,
        profileVisibility, hasIdentityLabel, identityLabel, hasAcademicYear,
        academicYear, hasProfileDetails, JSON.stringify(profileDetails), req.user.id]
    );
    if (hasPreferences) {
      await client.query(
        `INSERT INTO impacta.user_preferences
            (user_id, email_notifications, push_notifications, show_social_links, connection_mode,
             learning_preferences, accessibility_preferences, feed_filters)
         VALUES ($1, COALESCE($2, TRUE), COALESCE($3, TRUE), COALESCE($4, FALSE), COALESCE($5, 'automatic'),
                 COALESCE($6::jsonb, '{}'::jsonb), COALESCE($7::jsonb, '{}'::jsonb),
                 COALESCE($8::jsonb, '{"categories":[]}'::jsonb))
         ON CONFLICT (user_id) DO UPDATE SET
            email_notifications = COALESCE($2, impacta.user_preferences.email_notifications),
            push_notifications = COALESCE($3, impacta.user_preferences.push_notifications),
            show_social_links = COALESCE($4, impacta.user_preferences.show_social_links),
            connection_mode = COALESCE($5, impacta.user_preferences.connection_mode),
            learning_preferences = COALESCE($6::jsonb, impacta.user_preferences.learning_preferences),
            accessibility_preferences = COALESCE($7::jsonb, impacta.user_preferences.accessibility_preferences),
            feed_filters = COALESCE($8::jsonb, impacta.user_preferences.feed_filters)`,
        [req.user.id, body.emailNotifications ?? null, body.pushNotifications ?? null,
          body.showSocialLinks ?? null, body.connectionMode ?? null,
          body.learningPreferences ? JSON.stringify(body.learningPreferences) : null,
          body.accessibilityPreferences ? JSON.stringify(body.accessibilityPreferences) : null,
          body.feedFilters ? JSON.stringify(normalizeFeedFilters(body.feedFilters)) : null]
      );
    }
    if (hasSocialLinks) {
      await client.query(
        `DELETE FROM impacta.user_social_links
          WHERE user_id = $1 AND NOT (platform = ANY($2::text[]))`,
        [req.user.id, Object.keys(socialLinks)]
      );
      for (const [platform, url] of Object.entries(socialLinks)) {
        await client.query(
          `INSERT INTO impacta.user_social_links (user_id, platform, url)
           VALUES ($1, $2, $3)
           ON CONFLICT (user_id, platform) DO UPDATE SET url = EXCLUDED.url`,
          [req.user.id, platform, url]
        );
      }
    }
    return { user: await currentProfile(client, req.user.id) };
  });
  if (result.invalidInstitution) return res.status(400).json({ error: 'A instituição já não está disponível.' });
  res.json({ user: result.user });
}));

router.post('/profile/pause', requireUser, asyncRoute(async (req, res) => {
  if (typeof req.body?.paused !== 'boolean') {
    return res.status(400).json({ error: 'Indica se queres pausar ou reactivar a visibilidade do perfil.' });
  }
  const result = await database.withUserTransaction(req.user.id, async (client) => {
    const updated = await client.query(
      `UPDATE impacta.users
          SET account_paused_at = CASE WHEN $2 THEN COALESCE(account_paused_at, NOW()) ELSE NULL END
        WHERE id = $1 AND deletion_requested_at IS NULL
        RETURNING id`,
      [req.user.id, req.body.paused]
    );
    return { updated: updated.rowCount > 0, user: await currentProfile(client, req.user.id) };
  });
  if (!result.updated) return res.status(409).json({ error: 'A conta está agendada para eliminação. Cancela o pedido antes de reactivar o perfil.' });
  res.json({ user: result.user });
}));

router.post('/account/deletion', requireUser, asyncRoute(async (req, res) => {
  if (req.body?.confirmation !== 'ELIMINAR') {
    return res.status(400).json({ error: 'Escreve ELIMINAR para confirmar o pedido.' });
  }
  if (!await verifyCurrentPassword(req.user.id, req.body?.password)) {
    return res.status(401).json({ error: 'A palavra-passe actual não está correcta.' });
  }
  const scheduledFor = await database.withUserTransaction(req.user.id, async (client) => {
    const updated = await client.query(
      `UPDATE impacta.users
          SET deletion_requested_at = COALESCE(deletion_requested_at, NOW()),
              deletion_scheduled_for = COALESCE(deletion_scheduled_for, NOW() + INTERVAL '30 days')
        WHERE id = $1
        RETURNING deletion_scheduled_for`,
      [req.user.id]
    );
    return updated.rows[0]?.deletion_scheduled_for || null;
  });
  if (!scheduledFor) return res.status(409).json({ error: 'Não foi possível agendar a eliminação desta conta.' });
  res.json({ deletionScheduledFor: scheduledFor });
}));

router.post('/account/deletion/cancel', requireUser, asyncRoute(async (req, res) => {
  if (!await verifyCurrentPassword(req.user.id, req.body?.password)) {
    return res.status(401).json({ error: 'A palavra-passe actual não está correcta.' });
  }
  const user = await database.withUserTransaction(req.user.id, async (client) => {
    await client.query(
      `UPDATE impacta.users SET deletion_requested_at = NULL, deletion_scheduled_for = NULL
        WHERE id = $1 AND deletion_requested_at IS NOT NULL`,
      [req.user.id]
    );
    return currentProfile(client, req.user.id);
  });
  res.json({ user });
}));

router.patch('/profile/avatar', requireUser, asyncRoute(async (req, res) => {
  const mediaAssetId = req.body?.mediaAssetId;
  if (!validId(mediaAssetId)) return res.status(400).json({ error: 'Ficheiro de imagem inválido.' });
  const user = await database.withUserTransaction(req.user.id, async (client) => {
    const updated = await client.query(
      `UPDATE impacta.users AS u SET avatar_media_id = $1
        WHERE u.id = $2 AND EXISTS (
          SELECT 1 FROM impacta.media_assets m
           WHERE m.id = $1 AND m.uploaded_by = $2 AND m.status = 'ready' AND m.access_scope = 'public'
        )`,
      [mediaAssetId, req.user.id]
    );
    return updated.rowCount ? currentProfile(client, req.user.id) : null;
  });
  if (!user) return res.status(409).json({ error: 'A imagem ainda não foi validada ou não pertence à tua conta.' });
  res.json({ user });
}));

router.post('/posts', requireUser, asyncRoute(async (req, res) => {
  const content = cleanText(req.body?.content, 10000);
  const subject = cleanText(req.body?.subject, 100);
  const clientActionId = req.body?.clientActionId || null;
  if (clientActionId && !validId(clientActionId)) return res.status(400).json({ error: 'Identificador de envio inválido.' });
  const mediaAssetIds = Array.isArray(req.body?.mediaAssetIds)
    ? [...new Set(req.body.mediaAssetIds)]
    : (req.body?.mediaAssetId ? [req.body.mediaAssetId] : []);
  const mediaAssetId = mediaAssetIds[0] || null;
  const allowedTypes = ['standard', 'question', 'resource', 'reel', 'audio_note'];
  const type = allowedTypes.includes(req.body?.type) ? req.body.type : 'standard';
  if (mediaAssetIds.length > 10) return res.status(400).json({ error: 'Podes anexar no máximo 10 imagens por publicação.' });
  if (mediaAssetIds.some((id) => !validId(id))) return res.status(400).json({ error: 'Ficheiro inválido.' });
  if (!content && !mediaAssetIds.length) return res.status(400).json({ error: 'Escreve o conteúdo ou anexa um ficheiro.' });

  const post = await database.withUserTransaction(req.user.id, async (client) => {
    if (clientActionId) {
      const existing = await client.query(
        'SELECT id FROM impacta.posts WHERE author_id = $1 AND client_action_id = $2',
        [req.user.id, clientActionId]
      );
      if (existing.rowCount) {
        const rows = await queryPosts(client, req.user.id, { limit: 100 });
        return rows.find((item) => item.id === existing.rows[0].id) || null;
      }
    }
    let media = null;
    if (mediaAssetId) {
      const result = await client.query(
        'SELECT id, mime_type, status FROM impacta.media_assets WHERE id = ANY($1::uuid[]) AND uploaded_by = $2',
        [mediaAssetIds, req.user.id]
      );
      media = result.rows[0];
      if (result.rows.length !== mediaAssetIds.length) {
        const error = new Error('Este ficheiro não pertence à tua conta.');
        error.statusCode = 403;
        throw error;
      }
      const unavailableMedia = result.rows.find((item) => !['ready', 'quarantined'].includes(item.status));
      if (unavailableMedia) {
        const error = new Error(unavailableMedia.status === 'rejected' ? 'O ficheiro não passou a validação.' : 'O ficheiro não está disponível para publicação.');
        error.statusCode = unavailableMedia.status === 'rejected' ? 422 : 409;
        throw error;
      }
      if (mediaAssetIds.length > 1 && result.rows.some((item) => !item.mime_type.startsWith('image/'))) {
        const error = new Error('Uma publicação em carrossel só pode conter imagens.');
        error.statusCode = 400;
        throw error;
      }
      const requiredType = media.mime_type.startsWith('video/') ? 'reel'
        : media.mime_type.startsWith('audio/') ? 'audio_note'
          : ['application/pdf', 'application/epub+zip'].includes(media.mime_type) ? 'resource' : null;
      if (requiredType && type !== requiredType) {
        const error = new Error('O tipo de publicação não corresponde ao ficheiro anexado.');
        error.statusCode = 400;
        throw error;
      }
    }

    const inserted = await client.query(
      "INSERT INTO impacta.posts (author_id, post_type, content, subject_area, language, visibility, status, client_action_id) VALUES ($1, $2, NULLIF($3, ''), NULLIF($4, ''), 'pt-AO', 'public', 'draft', $5) RETURNING id",
      [req.user.id, type, content, subject, clientActionId]
    );
    const postId = inserted.rows[0].id;
    for (const [sortOrder, assetId] of mediaAssetIds.entries()) {
      await client.query(
        'INSERT INTO impacta.post_media (post_id, media_asset_id, sort_order) VALUES ($1, $2, $3)',
        [postId, assetId, sortOrder]
      );
    }
    const tags = [...new Set(((content || '').match(/#([\p{L}\p{N}_]{1,64})/gu) || []).map((value) => value.slice(1).toLowerCase()))];
    for (const tag of tags) {
      const hashtag = await client.query(
        'INSERT INTO impacta.hashtags (tag) VALUES ($1) ON CONFLICT (tag) DO NOTHING RETURNING id', [tag]
      );
      const hashtagId = hashtag.rows[0]?.id || (await client.query('SELECT id FROM impacta.hashtags WHERE tag = $1', [tag])).rows[0]?.id;
      if (hashtagId) await client.query(
        'INSERT INTO impacta.post_hashtags (post_id, hashtag_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [postId, hashtagId]
      );
    }
    await client.query("UPDATE impacta.posts SET status = 'published' WHERE id = $1", [postId]);
    const rows = await queryPosts(client, req.user.id, { limit: 100 });
    return rows.find((item) => item.id === postId);
  });
  res.status(201).json({ post });
}));
router.post('/posts/:id/like', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Publicação inválida.' });
  const state = await database.withUserTransaction(req.user.id, async (client) => {
    await client.query(
      'INSERT INTO impacta.post_likes (post_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [req.params.id, req.user.id]
    );
    const result = await client.query('SELECT COUNT(*)::int AS count FROM impacta.post_likes WHERE post_id = $1', [req.params.id]);
    return Number(result.rows[0]?.count || 0);
  });
  res.json({ liked: true, count: state });
}));

router.delete('/posts/:id/like', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Publicação inválida.' });
  const state = await database.withUserTransaction(req.user.id, async (client) => {
    await client.query('DELETE FROM impacta.post_likes WHERE post_id = $1 AND user_id = $2', [req.params.id, req.user.id]);
    const result = await client.query('SELECT COUNT(*)::int AS count FROM impacta.post_likes WHERE post_id = $1', [req.params.id]);
    return Number(result.rows[0]?.count || 0);
  });
  res.json({ liked: false, count: state });
}));

router.post('/posts/:id/bookmark', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Publicação inválida.' });
  await database.withUserTransaction(req.user.id, (client) => client.query(
    `INSERT INTO impacta.bookmarks (user_id, post_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
    [req.user.id, req.params.id]
  ));
  res.json({ saved: true });
}));

router.delete('/posts/:id/bookmark', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Publicação inválida.' });
  await database.withUserTransaction(req.user.id, (client) => client.query(
    'DELETE FROM impacta.bookmarks WHERE user_id = $1 AND post_id = $2', [req.user.id, req.params.id]
  ));
  res.json({ saved: false });
}));

router.get('/posts/:id/comment-mentions', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Publicação inválida.' });
  const query = cleanText(req.query.q, 30).replace(/^@/, '').trim();
  if (query.length < 2) return res.json({ users: [] });

  const users = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(
      `SELECT u.id, u.handle, u.display_name, u.avatar_media_id, u.is_verified
         FROM impacta.users u
        WHERE impacta.is_comment_mention_target_active(u.id)
          AND (
            u.id = $2 OR (u.account_paused_at IS NULL AND u.deletion_requested_at IS NULL)
          )
          AND (
            u.profile_visibility = 'public' OR u.id = $2
            OR EXISTS (
              SELECT 1 FROM impacta.comments visible_comment
               WHERE visible_comment.post_id = $1
                 AND visible_comment.author_id = u.id
                 AND visible_comment.status = 'published'
                 AND visible_comment.deleted_at IS NULL
            )
            OR EXISTS (
              SELECT 1 FROM impacta.posts visible_post
               WHERE visible_post.id = $1 AND visible_post.author_id = u.id
                 AND visible_post.status = 'published' AND visible_post.deleted_at IS NULL
                 AND impacta.can_view_post(visible_post.id)
            )
          )
          AND (
            LEFT(LOWER(u.handle::text), LENGTH($3)) = LOWER($3)
            OR LEFT(LOWER(u.display_name), LENGTH($3)) = LOWER($3)
          )
          AND EXISTS (
            SELECT 1 FROM impacta.posts visible_post
             WHERE visible_post.id = $1 AND visible_post.status = 'published'
               AND visible_post.deleted_at IS NULL
               AND impacta.can_view_post(visible_post.id)
          )
        ORDER BY CASE
          WHEN LOWER(u.handle::text) = LOWER($3) THEN 0
          WHEN LEFT(LOWER(u.handle::text), LENGTH($3)) = LOWER($3) THEN 1
          WHEN LEFT(LOWER(u.display_name), LENGTH($3)) = LOWER($3) THEN 2
          ELSE 3
        END, LOWER(u.display_name), LOWER(u.handle::text)
        LIMIT 7`,
      [req.params.id, req.user.id, query]
    );
    return result.rows.map((row) => ({
      id: row.id,
      title: row.display_name,
      author: `@${String(row.handle || '').replace(/^@/, '')}`,
      initials: initials(row.display_name),
      verified: Boolean(row.is_verified),
      avatarUrl: row.avatar_media_id ? `/api/media/${row.avatar_media_id}` : null
    }));
  });
  res.set('Cache-Control', 'private, no-store');
  return res.json({ users });
}));

function extractCommentMentionHandles(contents) {
  const handles = new Set();
  const pattern = /(?:^|[\s([{])@([a-zA-Z0-9._]{2,30})/g;
  for (const content of contents) {
    const text = String(content || '');
    let match;
    while ((match = pattern.exec(text)) !== null) {
      const handle = match[1].replace(/\.+$/, '').toLowerCase();
      if (handle.length >= 2) handles.add(handle);
    }
    pattern.lastIndex = 0;
  }
  return [...handles];
}

async function resolveCommentMentionProfiles(client, viewerId, postId, contents) {
  const handles = extractCommentMentionHandles(contents);
  if (!handles.length) return [];
  const result = await client.query(
    `SELECT u.id, u.handle, u.display_name, u.avatar_media_id, u.is_verified
       FROM impacta.users u
      WHERE LOWER(u.handle::text) = ANY($3::text[])
        AND impacta.is_comment_mention_target_active(u.id)
        AND (u.id = $1 OR (u.account_paused_at IS NULL AND u.deletion_requested_at IS NULL))
        AND (
          u.profile_visibility = 'public' OR u.id = $1
          OR EXISTS (
            SELECT 1 FROM impacta.comments visible_comment
             WHERE visible_comment.post_id = $2 AND visible_comment.author_id = u.id
               AND visible_comment.status = 'published' AND visible_comment.deleted_at IS NULL
          )
          OR EXISTS (
            SELECT 1 FROM impacta.posts visible_post
             WHERE visible_post.id = $2 AND visible_post.author_id = u.id
               AND visible_post.status = 'published' AND visible_post.deleted_at IS NULL
               AND impacta.can_view_post(visible_post.id)
          )
        )
      ORDER BY LOWER(u.display_name), LOWER(u.handle::text)`,
    [viewerId, postId, handles]
  );
  return result.rows.map((row) => ({
    id: row.id,
    handle: String(row.handle || '').replace(/^@/, ''),
    name: row.display_name,
    initials: initials(row.display_name),
    verified: Boolean(row.is_verified),
    avatarUrl: row.avatar_media_id ? `/api/media/${row.avatar_media_id}` : null
  }));
}

async function resolveCommentMentionProfilesSafely(client, viewerId, postId, contents) {
  if (!extractCommentMentionHandles(contents).length) return [];
  await client.query('SAVEPOINT comment_mention_profile_lookup');
  try {
    const profiles = await resolveCommentMentionProfiles(client, viewerId, postId, contents);
    await client.query('RELEASE SAVEPOINT comment_mention_profile_lookup');
    return profiles;
  } catch (error) {
    await client.query('ROLLBACK TO SAVEPOINT comment_mention_profile_lookup');
    await client.query('RELEASE SAVEPOINT comment_mention_profile_lookup');
    console.error('[Impacta API] Resolução de perfis mencionados ignorada:', error.code || 'ERROR');
    return [];
  }
}

router.get('/posts/:id/comments', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Publicação inválida.' });
  const comments = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(
      "SELECT c.id, c.parent_comment_id, c.content, c.created_at, " +
      "u.id AS user_id, u.display_name, u.handle, u.is_verified, u.avatar_media_id, attached.id AS media_asset_id, attached.mime_type AS media_mime_type " +
      "FROM impacta.comments c JOIN impacta.users u ON u.id = c.author_id " +
      "LEFT JOIN impacta.media_assets attached ON attached.id = c.media_asset_id AND attached.status = 'ready' " +
      "WHERE c.post_id = $1 AND c.status = 'published' AND c.deleted_at IS NULL " +
      "ORDER BY c.created_at, c.id LIMIT 200",
      [req.params.id]
    );
    const mentions = await resolveCommentMentionProfilesSafely(client, req.user.id, req.params.id, result.rows.map((row) => row.content));
    const mentionsByHandle = new Map(mentions.map((mention) => [mention.handle.toLowerCase(), mention]));
    return result.rows.map((row) => ({
      id: row.id, userId: row.user_id, commentId: row.id, parentId: row.parent_comment_id, content: row.content,
      time: relativeTime(row.created_at), createdAt: row.created_at,
      userName: row.display_name, handle: '@' + row.handle,
      initials: initials(row.display_name), verified: Boolean(row.is_verified),
      avatarUrl: row.avatar_media_id ? '/api/media/' + row.avatar_media_id : null,
      mediaType: row.media_mime_type?.startsWith('image/') ? 'image' : null,
      mediaUrl: row.media_asset_id ? '/api/media/' + row.media_asset_id : null,
      mentions: extractCommentMentionHandles([row.content]).map((handle) => mentionsByHandle.get(handle)).filter(Boolean)
    }));
  });
  res.json({ comments });
}));

router.post('/posts/:id/comments', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Publicação inválida.' });
  const rawContent = String(req.body?.content ?? '').trim();
  if ([...rawContent].length > 1000) return res.status(400).json({ error: 'O comentário pode ter no máximo 1.000 caracteres.' });
  const content = cleanText(rawContent, 1000) || null;
  const mediaAssetId = req.body?.mediaAssetId || null;
  const clientActionId = req.body?.clientActionId || null;
  if (clientActionId && !validId(clientActionId)) return res.status(400).json({ error: 'Identificador de envio inválido.' });
  if (mediaAssetId && !validId(mediaAssetId)) return res.status(400).json({ error: 'Imagem inválida.' });

  if (!content && !mediaAssetId) return res.status(400).json({ error: 'Escreve o comentário ou anexa uma imagem.' });
  const comment = await database.withUserTransaction(req.user.id, async (client) => {
    if (clientActionId) {
      const existing = await client.query(
        `SELECT id, content, created_at, media_asset_id
           FROM impacta.comments WHERE author_id = $1 AND client_action_id = $2`,
        [req.user.id, clientActionId]
      );
      if (existing.rowCount) {
        const existingComment = existing.rows[0];
        return {
          ...existingComment,
          mediaAssetId: existingComment.media_asset_id,
          mentions: await resolveCommentMentionProfilesSafely(client, req.user.id, req.params.id, [existingComment.content])
        };
      }
    }
    if (mediaAssetId) {
      const mediaResult = await client.query(
        'SELECT id, mime_type, status, access_scope, requested_scope FROM impacta.media_assets WHERE id = $1 AND uploaded_by = $2',
        [mediaAssetId, req.user.id]
      );
      const media = mediaResult.rows[0];
      if (!media || !media.mime_type.startsWith('image/')) {
        const error = new Error('A imagem não pertence à tua conta ou não é válida.');
        error.statusCode = 400;
        throw error;
      }
      const pendingPrivate = media.status === 'quarantined' && media.access_scope === 'private' && media.requested_scope === 'post';
      const readyPostImage = media.status === 'ready' && ['post', 'public'].includes(media.access_scope);
      if (!pendingPrivate && !readyPostImage) {
        const error = new Error('A imagem não passou a validação.');
        error.statusCode = 422;
        throw error;
      }
    }
    const result = await client.query(
      'INSERT INTO impacta.comments (post_id, author_id, content, media_asset_id, client_action_id) VALUES ($1, $2, $3, $4, $5) RETURNING id, content, created_at',
      [req.params.id, req.user.id, content, mediaAssetId, clientActionId]
    );
    return {
      ...result.rows[0],
      mediaAssetId,
      mentions: await resolveCommentMentionProfilesSafely(client, req.user.id, req.params.id, [content])
    };
  });
  res.status(201).json({
    comment: {
      id: comment.id, content: comment.content, createdAt: comment.created_at,
      mediaUrl: comment.mediaAssetId ? '/api/media/' + comment.mediaAssetId : null,
      mentions: comment.mentions || []
    }
  });
}));
router.post('/posts/:id/share', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Publicação inválida.' });
  const targets = new Set(['profile', 'copy_link', 'whatsapp', 'facebook', 'linkedin', 'x', 'telegram']);
  const target = req.body?.target;
  if (!targets.has(target)) return res.status(400).json({ error: 'Escolhe onde queres partilhar.' });

  const result = await database.withUserTransaction(req.user.id, async (client) => {
    const post = await client.query(
      `SELECT COALESCE(p.shared_post_id, p.id) AS source_id
         FROM impacta.posts p
        WHERE p.id = $1 AND p.status = 'published' AND p.deleted_at IS NULL`,
      [req.params.id]
    );
    if (!post.rowCount) {
      const error = new Error('Esta publicação não está disponível.');
      error.statusCode = 404;
      throw error;
    }
    const sourceResult = await client.query(
      `SELECT id, community_id, subject_area, language, visibility
         FROM impacta.posts
        WHERE id = $1 AND status = 'published' AND deleted_at IS NULL`,
      [post.rows[0].source_id]
    );
    const source = sourceResult.rows[0];
    if (!source) {
      const error = new Error('A publicação original não está disponível para partilha.');
      error.statusCode = 404;
      throw error;
    }

    let sharedPostId = null;
    if (target === 'profile') {
      const previous = await client.query(
        `SELECT shared_post_id FROM impacta.post_share_events
          WHERE post_id = $1 AND user_id = $2 AND target = 'profile'`,
        [source.id, req.user.id]
      );
      sharedPostId = previous.rows[0]?.shared_post_id || null;
      if (!sharedPostId) {
        const created = await client.query(
          `INSERT INTO impacta.posts
             (author_id, shared_post_id, community_id, post_type, content, subject_area, language, visibility, status)
           VALUES ($1, $2, $3, 'standard', NULL, $4, $5, $6, 'draft') RETURNING id`,
          [
            req.user.id,
            source.id,
            source.visibility === 'community' ? source.community_id : null,
            source.subject_area,
            source.language,
            source.visibility
          ]
        );
        sharedPostId = created.rows[0].id;
        await client.query(
          `INSERT INTO impacta.post_share_events (post_id, user_id, target, shared_post_id)
           VALUES ($1, $2, 'profile', $3)`,
          [source.id, req.user.id, sharedPostId]
        );
        await client.query("UPDATE impacta.posts SET status = 'published' WHERE id = $1", [sharedPostId]);
      }
    } else {
      await client.query(
        `INSERT INTO impacta.post_share_events (post_id, user_id, target)
         VALUES ($1, $2, $3)`,
        [source.id, req.user.id, target]
      );
    }

    const count = await client.query(
      'SELECT COUNT(*)::int AS count FROM impacta.post_share_events WHERE post_id = $1', [source.id]
    );
    const sharedPost = sharedPostId
      ? (await queryPosts(client, req.user.id, { limit: 100 })).find((item) => item.id === sharedPostId) || null
      : null;
    return { shares: Number(count.rows[0]?.count || 0), sharedPostId, sharedPost };
  });
  res.status(201).json(result);
}));

router.post('/users/:id/follow', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.id) || req.params.id === req.user.id) return res.status(400).json({ error: 'Perfil inválido.' });
  await database.withUserTransaction(req.user.id, (client) => client.query(
    'INSERT INTO impacta.follows (follower_id, followed_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
    [req.user.id, req.params.id]
  ));
  res.json({ followed: true });
}));

router.delete('/users/:id/follow', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Perfil inválido.' });
  await database.withUserTransaction(req.user.id, (client) => client.query(
    'DELETE FROM impacta.follows WHERE follower_id = $1 AND followed_id = $2', [req.user.id, req.params.id]
  ));
  res.json({ followed: false });
}));

router.post('/users/:id/hide', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.id) || String(req.params.id) === String(req.user.id)) {
    return res.status(400).json({ error: 'Escolhe um perfil válido para ocultar.' });
  }
  const hidden = await database.withUserTransaction(req.user.id, async (client) => {
    const target = await client.query(
      'SELECT id FROM impacta.users WHERE id = $1 AND impacta.can_view_active_profile(id)', [req.params.id]
    );
    if (!target.rowCount) return false;
    await client.query(
      `INSERT INTO impacta.hidden_feed_users (user_id, hidden_user_id)
       VALUES ($1, $2) ON CONFLICT (user_id, hidden_user_id) DO NOTHING`,
      [req.user.id, req.params.id]
    );
    return true;
  });
  if (!hidden) return res.status(404).json({ error: 'Este perfil já não está disponível.' });
  res.json({ hidden: true });
}));

router.delete('/users/:id/hide', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.id) || String(req.params.id) === String(req.user.id)) {
    return res.status(400).json({ error: 'Perfil inválido.' });
  }
  await database.withUserTransaction(req.user.id, (client) => client.query(
    'DELETE FROM impacta.hidden_feed_users WHERE user_id = $1 AND hidden_user_id = $2',
    [req.user.id, req.params.id]
  ));
  res.json({ hidden: false });
}));

router.post('/communities', requireUser, asyncRoute(async (req, res) => {
  const name = cleanText(req.body?.name, 180);
  const description = cleanText(req.body?.description, 2000);
  const visibility = req.body?.visibility ?? 'public';
  const institutionId = req.body?.institutionId ? String(req.body.institutionId).trim() : null;
  if (name.length < 2) return res.status(400).json({ error: 'O nome da comunidade deve ter pelo menos duas letras.' });
  if (!['public', 'private'].includes(visibility)) return res.status(400).json({ error: 'Escolhe se a comunidade é aberta ou privada.' });
  if (institutionId && !validId(institutionId)) return res.status(400).json({ error: 'A instituição seleccionada é inválida.' });
  const slug = name.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 110);
  if (slug.length < 2) return res.status(400).json({ error: 'Escolhe outro nome para a comunidade.' });
  const community = await database.withUserTransaction(req.user.id, async (client) => {
    let institutionName = '';
    if (institutionId) {
      const institutionResult = await client.query(
        'SELECT name FROM impacta.institutions WHERE id = $1 AND is_active', [institutionId]
      );
      if (!institutionResult.rowCount) {
        return { error: 'A instituição seleccionada já não está disponível.', statusCode: 400 };
      }
      institutionName = institutionResult.rows[0].name;
    }
    const result = await client.query(
      `INSERT INTO impacta.communities (name, slug, description, created_by, category, visibility, institution_id)
       VALUES ($1, $2, $3, $4, 'academic', $5, $6)
       RETURNING id, name, slug, description, category, visibility, institution_id`,
      [name, slug, description || null, req.user.id, visibility, institutionId]
    );
    const created = result.rows[0];
    await client.query(
      `INSERT INTO impacta.community_memberships (community_id, user_id, role, status)
       VALUES ($1, $2, 'owner', 'active')`, [created.id, req.user.id]
    );
    return {
      ...created,
      institutionId: created.institution_id || null,
      institutionName,
      joined: true,
      emoji: ''
    };
  });
  if (community.error) return res.status(community.statusCode).json({ error: community.error });
  res.status(201).json({ community });
}));

router.post('/communities/:id/join', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Comunidade inválida.' });
  const result = await database.withUserTransaction(req.user.id, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))', [req.params.id, req.user.id]);
    const communityResult = await client.query(
      `SELECT visibility FROM impacta.communities
        WHERE id = $1 AND status = 'active' AND deleted_at IS NULL`, [req.params.id]
    );
    const community = communityResult.rows[0];
    if (!community) return { error: 'Esta comunidade não está disponível.', statusCode: 404 };
    const requestedStatus = community.visibility === 'private' ? 'pending' : 'active';
    const existing = await client.query(
      'SELECT status FROM impacta.community_memberships WHERE community_id = $1 AND user_id = $2 FOR UPDATE',
      [req.params.id, req.user.id]
    );
    if (!existing.rowCount) {
      await client.query(
        `INSERT INTO impacta.community_memberships (community_id, user_id, role, status)
         VALUES ($1, $2, 'member', $3)`, [req.params.id, req.user.id, requestedStatus]
      );
      return { joined: requestedStatus === 'active', pending: requestedStatus === 'pending', status: requestedStatus };
    }
    const currentStatus = existing.rows[0].status;
    if (currentStatus === 'banned') return { error: 'Não podes aderir a esta comunidade.', statusCode: 403 };
    if (currentStatus === 'active' || (currentStatus === 'pending' && requestedStatus === 'pending')) {
      return { joined: currentStatus === 'active', pending: currentStatus === 'pending', status: currentStatus };
    }
    if (currentStatus === 'left' || currentStatus === 'pending') {
      await client.query(
        `UPDATE impacta.community_memberships SET status = $3, left_at = NULL
          WHERE community_id = $1 AND user_id = $2`, [req.params.id, req.user.id, requestedStatus]
      );
    }
    return { joined: requestedStatus === 'active', pending: requestedStatus === 'pending', status: requestedStatus };
  });
  if (result.error) return res.status(result.statusCode).json({ error: result.error });
  res.json(result);
}));

router.patch('/communities/:id/requests/:userId', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.id) || !validId(req.params.userId)) return res.status(400).json({ error: 'Pedido inválido.' });
  const decision = req.body?.decision;
  if (!['approve', 'reject'].includes(decision)) return res.status(400).json({ error: 'Escolhe aprovar ou recusar o pedido.' });
  const result = await database.withUserTransaction(req.user.id, async (client) => {
    const permission = await client.query(
      'SELECT impacta.is_community_manager($1) AS can_manage', [req.params.id]
    );
    if (!permission.rows[0]?.can_manage) return { error: 'Só um responsável pode analisar os pedidos.', statusCode: 403 };
    const reviewed = await client.query(
      `UPDATE impacta.community_memberships membership
          SET status = $3, left_at = CASE WHEN $3 = 'left' THEN NOW() ELSE NULL END
         FROM impacta.communities community
        WHERE membership.community_id = community.id
          AND membership.community_id = $1 AND membership.user_id = $2
          AND membership.status = 'pending'
          AND community.status = 'active' AND community.deleted_at IS NULL
          AND community.visibility = 'private'
        RETURNING membership.status`,
      [req.params.id, req.params.userId, decision === 'approve' ? 'active' : 'left']
    );
    if (!reviewed.rowCount) return { error: 'Este pedido já não está pendente.', statusCode: 409 };
    return { userId: req.params.userId, status: reviewed.rows[0].status };
  });
  if (result.error) return res.status(result.statusCode).json({ error: result.error });
  res.json({ request: result });
}));

router.delete('/communities/:id/join', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Comunidade inválida.' });
  await database.withUserTransaction(req.user.id, (client) => client.query(
    `UPDATE impacta.community_memberships SET status = 'left', left_at = NOW()
      WHERE community_id = $1 AND user_id = $2 AND status IN ('active','pending')`,
    [req.params.id, req.user.id]
  ));
  res.json({ joined: false, pending: false, status: 'left' });
}));

async function ensureCommunityChat(client, communityId, userId) {
  const result = await client.query(
    `SELECT c.id, c.name, c.description,
            impacta.community_active_member_count(c.id) AS member_count,
            impacta.is_active_community_member(c.id) AS is_member,
            impacta.is_community_manager(c.id) AS can_manage
       FROM impacta.communities c
      WHERE c.id = $1 AND c.status = 'active' AND c.deleted_at IS NULL`,
    [communityId]
  );
  const row = result.rows[0];
  if (!row || (!row.is_member && !row.can_manage)) {
    const error = new Error('Acede ao chat depois de aderires à comunidade.');
    error.statusCode = row ? 403 : 404;
    throw error;
  }
  await client.query(
    `INSERT INTO impacta.community_chat_settings (community_id, created_by)
     VALUES ($1, $2) ON CONFLICT (community_id) DO NOTHING`, [communityId, userId]
  );
  return {
    id: row.id, name: row.name, description: row.description || '',
    memberCount: Number(row.member_count || 0), isMember: Boolean(row.is_member),
    canManage: Boolean(row.can_manage)
  };
}

router.get('/communities/:id/chat', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Comunidade inválida.' });
  const payload = await database.withUserTransaction(req.user.id, async (client) => {
    const community = await ensureCommunityChat(client, req.params.id, req.user.id);
    if (community.isMember) {
      await client.query(
        `INSERT INTO impacta.community_chat_preferences (community_id, user_id)
         VALUES ($1, $2) ON CONFLICT (community_id, user_id) DO NOTHING`, [req.params.id, req.user.id]
      );
      await client.query(
        `UPDATE impacta.community_chat_preferences SET last_read_at = NOW()
          WHERE community_id = $1 AND user_id = $2`, [req.params.id, req.user.id]
      );
    }
    const settings = await client.query(
      'SELECT chat_open, closed_at FROM impacta.community_chat_settings WHERE community_id = $1', [req.params.id]
    );
    const preference = community.isMember
      ? await client.query('SELECT muted FROM impacta.community_chat_preferences WHERE community_id = $1 AND user_id = $2', [req.params.id, req.user.id])
      : { rows: [] };
    const messageResult = await client.query(
        `SELECT message.id, message.sender_id, message.body, message.created_at,
                message.reply_to_message_id, message.is_pinned, message.edited_at,
                sender.display_name, sender.handle, sender.is_verified, sender.avatar_media_id,
                attachment.id AS attachment_id, attachment.original_filename,
                attachment.mime_type, attachment.size_bytes,
                reply.body AS reply_body, reply_sender.display_name AS reply_sender_name,
                COALESCE(reactions.items, '[]'::jsonb) AS reactions
           FROM (
             SELECT * FROM impacta.community_chat_messages
              WHERE community_id = $1 AND deleted_at IS NULL
              ORDER BY created_at DESC, id DESC LIMIT 100
           ) message
           JOIN impacta.users sender ON sender.id = message.sender_id
           LEFT JOIN impacta.media_assets attachment
             ON attachment.id = message.attachment_asset_id AND attachment.status = 'ready'
           LEFT JOIN impacta.community_chat_messages reply
             ON reply.community_id = message.community_id AND reply.id = message.reply_to_message_id
            AND reply.deleted_at IS NULL
           LEFT JOIN impacta.users reply_sender ON reply_sender.id = reply.sender_id
           LEFT JOIN LATERAL (
             SELECT jsonb_agg(jsonb_build_object('emoji', grouped.emoji, 'count', grouped.count, 'mine', grouped.mine)) AS items
               FROM (
                 SELECT reaction.emoji, COUNT(*)::int AS count,
                        BOOL_OR(reaction.user_id = $2) AS mine
                   FROM impacta.community_chat_reactions reaction
                  WHERE reaction.community_id = $1 AND reaction.message_id = message.id
                  GROUP BY reaction.emoji
               ) grouped
           ) reactions ON TRUE
          ORDER BY message.created_at, message.id`, [req.params.id, req.user.id]
    );
    const memberResult = await client.query(
        `SELECT member.id, member.display_name, member.handle, member.avatar_media_id, membership.role
           FROM impacta.community_memberships membership
           JOIN impacta.users member ON member.id = membership.user_id
          WHERE membership.community_id = $1 AND membership.status = 'active'
            AND membership.left_at IS NULL
            AND impacta.can_view_active_profile(member.id)
          ORDER BY CASE membership.role WHEN 'owner' THEN 0 WHEN 'moderator' THEN 1 ELSE 2 END,
                   membership.joined_at, member.display_name
          LIMIT 100`, [req.params.id]
    );
    const joinRequestResult = community.canManage ? await client.query(
      `SELECT membership.user_id, membership.joined_at AS requested_at,
              applicant.display_name, applicant.handle, applicant.avatar_media_id
         FROM impacta.community_memberships membership
         LEFT JOIN impacta.users applicant
           ON applicant.id = membership.user_id
          AND impacta.can_view_active_profile(applicant.id)
        WHERE membership.community_id = $1 AND membership.status = 'pending'
        ORDER BY membership.joined_at, membership.user_id
        LIMIT 100`, [req.params.id]
    ) : { rows: [] };
    return {
      community,
      joinRequests: joinRequestResult.rows.map((item) => ({
        userId: item.user_id, requestedAt: item.requested_at,
        name: item.display_name || null, handle: item.handle || null,
        avatarUrl: item.avatar_media_id ? `/api/media/${item.avatar_media_id}` : null
      })),
      canManage: community.canManage,
      chatOpen: Boolean(settings.rows[0]?.chat_open),
      closedAt: settings.rows[0]?.closed_at || null,
      muted: Boolean(preference.rows[0]?.muted),
      messages: messageResult.rows.map((item) => ({
        id: item.id, senderId: item.sender_id, isOwn: item.sender_id === req.user.id, sender: item.display_name,
        handle: item.handle, verified: Boolean(item.is_verified),
        avatarUrl: item.avatar_media_id ? `/api/media/${item.avatar_media_id}` : null,
        body: item.body || '', createdAt: item.created_at, editedAt: item.edited_at, isPinned: Boolean(item.is_pinned),
        replyTo: item.reply_to_message_id ? {
          id: item.reply_to_message_id, body: item.reply_body || '', sender: item.reply_sender_name || 'Mensagem'
        } : null,
        attachment: item.attachment_id ? {
          id: item.attachment_id, name: item.original_filename || 'Anexo',
          mimeType: item.mime_type, sizeBytes: Number(item.size_bytes || 0)
        } : null,
        reactions: item.reactions || []
      })),
      members: memberResult.rows.map((item) => ({
        id: item.id, name: item.display_name, handle: item.handle,
        avatarUrl: item.avatar_media_id ? `/api/media/${item.avatar_media_id}` : null,
        role: item.role
      }))
    };
  });
  res.json(payload);
}));

router.post('/communities/:id/chat/messages', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Comunidade inválida.' });
  const body = cleanText(req.body?.body, 10000);
  const mediaAssetId = req.body?.mediaAssetId || null;
  const replyToMessageId = req.body?.replyToMessageId || null;
  if (mediaAssetId && !validId(mediaAssetId)) return res.status(400).json({ error: 'Anexo inválido.' });
  if (replyToMessageId && !validId(replyToMessageId)) return res.status(400).json({ error: 'Resposta inválida.' });
  if (!body && !mediaAssetId) return res.status(400).json({ error: 'Escreve uma mensagem ou escolhe um anexo.' });
  const message = await database.withUserTransaction(req.user.id, async (client) => {
    const community = await ensureCommunityChat(client, req.params.id, req.user.id);
    const setting = await client.query(
      'SELECT chat_open FROM impacta.community_chat_settings WHERE community_id = $1', [req.params.id]
    );
    if (!setting.rows[0]?.chat_open && !community.canManage) {
      const error = new Error('O chat foi pausado por um responsável da comunidade.');
      error.statusCode = 423;
      throw error;
    }
    if (mediaAssetId) {
      const asset = await client.query(
        `SELECT status, requested_scope, access_scope FROM impacta.media_assets
          WHERE id = $1 AND uploaded_by = $2`, [mediaAssetId, req.user.id]
      );
      const uploaded = asset.rows[0];
      if (!uploaded) {
        const error = new Error('Este anexo não pertence à tua conta.');
        error.statusCode = 403;
        throw error;
      }
      if (uploaded.status !== 'ready' || uploaded.requested_scope !== 'post' || uploaded.access_scope !== 'post') {
        const error = new Error(uploaded.status === 'rejected' ? 'O anexo não passou na validação.' : 'O anexo ainda está a ser preparado.');
        error.statusCode = 409;
        throw error;
      }
    }
    if (replyToMessageId) {
      const reply = await client.query(
        `SELECT id FROM impacta.community_chat_messages
          WHERE community_id = $1 AND id = $2 AND deleted_at IS NULL`, [req.params.id, replyToMessageId]
      );
      if (!reply.rowCount) {
        const error = new Error('A mensagem a que queres responder já não está disponível.');
        error.statusCode = 404;
        throw error;
      }
    }
    const result = await client.query(
      `INSERT INTO impacta.community_chat_messages
         (community_id, sender_id, body, attachment_asset_id, reply_to_message_id)
       VALUES ($1, $2, NULLIF($3, ''), $4, $5) RETURNING id, created_at`,
      [req.params.id, req.user.id, body || '', mediaAssetId, replyToMessageId]
    );
    return result.rows[0];
  });
  res.status(201).json({ message });
}));

router.patch('/communities/:id/chat', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Comunidade inválida.' });
  if (typeof req.body?.chatOpen !== 'boolean') return res.status(400).json({ error: 'Indica se queres abrir ou pausar o chat.' });
  const chatOpen = await database.withUserTransaction(req.user.id, async (client) => {
    const community = await ensureCommunityChat(client, req.params.id, req.user.id);
    if (!community.canManage) {
      const error = new Error('Só os responsáveis da comunidade podem alterar o estado do chat.');
      error.statusCode = 403;
      throw error;
    }
    const result = await client.query(
      `UPDATE impacta.community_chat_settings
          SET chat_open = $2,
              closed_by = CASE WHEN $2 THEN NULL ELSE $3::uuid END,
              closed_at = CASE WHEN $2 THEN NULL ELSE NOW() END
        WHERE community_id = $1 RETURNING chat_open`,
      [req.params.id, req.body.chatOpen, req.user.id]
    );
    return Boolean(result.rows[0]?.chat_open);
  });
  res.json({ chatOpen });
}));

router.patch('/communities/:id/chat/preferences', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Comunidade inválida.' });
  if (typeof req.body?.muted !== 'boolean') return res.status(400).json({ error: 'Indica se queres silenciar o chat.' });
  const muted = await database.withUserTransaction(req.user.id, async (client) => {
    const community = await ensureCommunityChat(client, req.params.id, req.user.id);
    if (!community.isMember) {
      const error = new Error('Esta preferência só está disponível para membros ativos.');
      error.statusCode = 403;
      throw error;
    }
    const result = await client.query(
      `INSERT INTO impacta.community_chat_preferences (community_id, user_id, muted)
       VALUES ($1, $2, $3)
       ON CONFLICT (community_id, user_id) DO UPDATE SET muted = EXCLUDED.muted
       RETURNING muted`, [req.params.id, req.user.id, req.body.muted]
    );
    return Boolean(result.rows[0]?.muted);
  });
  res.json({ muted });
}));

router.patch('/communities/:id/chat/messages/:messageId', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.id) || !validId(req.params.messageId)) return res.status(400).json({ error: 'Mensagem inválida.' });
  const body = cleanText(req.body?.body, 10000);
  if (!body) return res.status(400).json({ error: 'A mensagem não pode ficar vazia.' });
  const message = await database.withUserTransaction(req.user.id, async (client) => {
    await ensureCommunityChat(client, req.params.id, req.user.id);
    const result = await client.query(
      `UPDATE impacta.community_chat_messages
          SET body = $3, edited_at = NOW()
        WHERE community_id = $1 AND id = $2 AND deleted_at IS NULL
          AND (sender_id = $4 OR impacta.is_community_manager(community_id))
        RETURNING id, body, edited_at AS "editedAt"`,
      [req.params.id, req.params.messageId, body, req.user.id]
    );
    if (!result.rowCount) {
      const error = new Error('Mensagem indisponível ou sem permissão para editar.');
      error.statusCode = 404;
      throw error;
    }
    return result.rows[0];
  });
  res.json({ message });
}));

router.delete('/communities/:id/chat/messages/:messageId', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.id) || !validId(req.params.messageId)) return res.status(400).json({ error: 'Mensagem inválida.' });
  const deleted = await database.withUserTransaction(req.user.id, async (client) => {
    await ensureCommunityChat(client, req.params.id, req.user.id);
    const result = await client.query(
      `UPDATE impacta.community_chat_messages SET deleted_at = NOW()
        WHERE community_id = $1 AND id = $2 AND deleted_at IS NULL
          AND (sender_id = $3 OR impacta.is_community_manager(community_id))
        RETURNING id`, [req.params.id, req.params.messageId, req.user.id]
    );
    return result.rowCount > 0;
  });
  if (!deleted) return res.status(404).json({ error: 'Mensagem indisponível ou sem permissão para apagar.' });
  res.json({ deleted: true });
}));

router.patch('/communities/:id/chat/messages/:messageId/pin', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.id) || !validId(req.params.messageId)) return res.status(400).json({ error: 'Mensagem inválida.' });
  if (typeof req.body?.pinned !== 'boolean') return res.status(400).json({ error: 'Indica se queres fixar a mensagem.' });
  await database.withUserTransaction(req.user.id, async (client) => {
    const community = await ensureCommunityChat(client, req.params.id, req.user.id);
    if (!community.canManage) {
      const error = new Error('Só os responsáveis podem fixar mensagens.');
      error.statusCode = 403;
      throw error;
    }
    const exists = await client.query(
      `SELECT id FROM impacta.community_chat_messages
        WHERE community_id = $1 AND id = $2 AND deleted_at IS NULL`, [req.params.id, req.params.messageId]
    );
    if (!exists.rowCount) {
      const error = new Error('Mensagem não encontrada.');
      error.statusCode = 404;
      throw error;
    }
    if (req.body.pinned) await client.query(
      `UPDATE impacta.community_chat_messages SET is_pinned = FALSE
        WHERE community_id = $1 AND is_pinned AND id <> $2`, [req.params.id, req.params.messageId]
    );
    await client.query(
      `UPDATE impacta.community_chat_messages SET is_pinned = $3
        WHERE community_id = $1 AND id = $2`, [req.params.id, req.params.messageId, req.body.pinned]
    );
  });
  res.json({ pinned: req.body.pinned });
}));

router.post('/communities/:id/chat/messages/:messageId/reactions', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.id) || !validId(req.params.messageId)) return res.status(400).json({ error: 'Mensagem inválida.' });
  const emoji = String(req.body?.emoji || '');
  if (!['👍', '❤️', '😂', '👏', '💡'].includes(emoji)) return res.status(400).json({ error: 'Reação não suportada.' });
  const active = await database.withUserTransaction(req.user.id, async (client) => {
    await ensureCommunityChat(client, req.params.id, req.user.id);
    const message = await client.query(
      `SELECT id FROM impacta.community_chat_messages
        WHERE community_id = $1 AND id = $2 AND deleted_at IS NULL`, [req.params.id, req.params.messageId]
    );
    if (!message.rowCount) {
      const error = new Error('Mensagem não encontrada.');
      error.statusCode = 404;
      throw error;
    }
    const removed = await client.query(
      `DELETE FROM impacta.community_chat_reactions
        WHERE community_id = $1 AND message_id = $2 AND user_id = $3 AND emoji = $4`,
      [req.params.id, req.params.messageId, req.user.id, emoji]
    );
    if (!removed.rowCount) {
      await client.query(
        `INSERT INTO impacta.community_chat_reactions (community_id, message_id, user_id, emoji)
         VALUES ($1, $2, $3, $4)`, [req.params.id, req.params.messageId, req.user.id, emoji]
      );
      return true;
    }
    return false;
  });
  res.json({ active });
}));

router.get('/communities/:id/chat/media/:assetId', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.id) || !validId(req.params.assetId)) return res.status(404).end();
  const media = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(
      'SELECT storage_key, mime_type FROM impacta.get_community_chat_media_file($1, $2)',
      [req.params.id, req.params.assetId]
    );
    return result.rows[0] || null;
  });
  if (!media?.storage_key) return res.status(404).end();
  const root = mediaStorageRoot();
  const file = path.resolve(root, media.storage_key);
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return res.status(404).end();
  res.type(media.mime_type);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.sendFile(file);
}));

router.post('/conversations', requireUser, asyncRoute(async (req, res) => {
  const otherUserId = req.body?.userId;
  const body = cleanText(req.body?.body, 10000);
  const clientActionId = req.body?.clientActionId || null;
  if (clientActionId && !validId(clientActionId)) return res.status(400).json({ error: 'Identificador de envio inválido.' });
  if (!validId(otherUserId) || otherUserId === req.user.id || !body) {
    return res.status(400).json({ error: 'Indica um colega e escreve a mensagem.' });
  }
  const conversation = await database.withUserTransaction(req.user.id, async (client) => {
    if (clientActionId) {
      const sent = await client.query(
        'SELECT conversation_id FROM impacta.messages WHERE sender_id = $1 AND client_action_id = $2',
        [req.user.id, clientActionId]
      );
      if (sent.rowCount) return sent.rows[0].conversation_id;
    }
    const existing = await client.query(
      `SELECT c.id FROM impacta.conversations c
        JOIN impacta.conversation_participants mine ON mine.conversation_id = c.id AND mine.user_id = $1 AND mine.left_at IS NULL
        JOIN impacta.conversation_participants theirs ON theirs.conversation_id = c.id AND theirs.user_id = $2 AND theirs.left_at IS NULL
       WHERE c.kind = 'direct' AND c.deleted_at IS NULL LIMIT 1`,
      [req.user.id, otherUserId]
    );
    let id = existing.rows[0]?.id;
    if (!id) {
      const created = await client.query(
        `INSERT INTO impacta.conversations (kind, created_by) VALUES ('direct', $1) RETURNING id`, [req.user.id]
      );
      id = created.rows[0].id;
      await client.query(
        `INSERT INTO impacta.conversation_participants (conversation_id, user_id, role)
         VALUES ($1, $2, 'admin'), ($1, $3, 'member')`, [id, req.user.id, otherUserId]
      );
    }
    await client.query(
      `INSERT INTO impacta.messages (conversation_id, sender_id, body, client_action_id) VALUES ($1, $2, $3, $4)`,
      [id, req.user.id, body, clientActionId]
    );
    return id;
  });
  res.status(201).json({ conversationId: conversation });
}));

router.post('/conversations/:id/messages', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Conversa inválida.' });
  const body = cleanText(req.body?.body, 10000);
  const mediaAssetId = req.body?.mediaAssetId || null;
  const clientActionId = req.body?.clientActionId || null;
  if (clientActionId && !validId(clientActionId)) return res.status(400).json({ error: 'Identificador de envio inválido.' });
  if (mediaAssetId && !validId(mediaAssetId)) return res.status(400).json({ error: 'Anexo inválido.' });
  if (!body && !mediaAssetId) return res.status(400).json({ error: 'Escreve uma mensagem ou escolhe um anexo.' });
  const message = await database.withUserTransaction(req.user.id, async (client) => {
    if (clientActionId) {
      const existing = await client.query(
        `SELECT m.id, m.sender_id, m.body, m.created_at, media.id AS attachment_id,
                media.original_filename AS attachment_name, media.mime_type AS attachment_mime_type,
                media.size_bytes AS attachment_size_bytes
           FROM impacta.messages m
           LEFT JOIN impacta.media_assets media ON media.id = m.attachment_asset_id AND media.status = 'ready'
          WHERE m.sender_id = $1 AND m.client_action_id = $2`,
        [req.user.id, clientActionId]
      );
      if (existing.rowCount) {
        const row = existing.rows[0];
        return {
          id: row.id, sender_id: row.sender_id, body: row.body, created_at: row.created_at,
          attachment: row.attachment_id ? {
            id: row.attachment_id, name: row.attachment_name,
            mimeType: row.attachment_mime_type, sizeBytes: Number(row.attachment_size_bytes),
            url: `/api/media/${row.attachment_id}`
          } : null
        };
      }
    }
    let attachment = null;
    if (mediaAssetId) {
      const assetResult = await client.query(
        `SELECT id, status, requested_scope, access_scope, original_filename, mime_type, size_bytes
           FROM impacta.media_assets
          WHERE id = $1 AND uploaded_by = $2`, [mediaAssetId, req.user.id]
      );
      const asset = assetResult.rows[0];
      if (!asset) {
        const error = new Error('Este anexo não pertence à tua conta.');
        error.statusCode = 403;
        throw error;
      }
      if (asset.status !== 'ready') {
        const error = new Error(asset.status === 'rejected' ? 'O anexo não passou na validação.' : 'O anexo ainda está a ser preparado.');
        error.statusCode = 409;
        throw error;
      }
      if (asset.requested_scope !== 'conversation' || asset.access_scope !== 'conversation') {
        const error = new Error('Este anexo não está preparado para uma conversa privada.');
        error.statusCode = 403;
        throw error;
      }
      attachment = {
        id: asset.id,
        name: asset.original_filename,
        mimeType: asset.mime_type,
        sizeBytes: Number(asset.size_bytes),
        url: `/api/media/${asset.id}`
      };
    }
    const result = await client.query(
      `INSERT INTO impacta.messages (conversation_id, sender_id, body, attachment_asset_id, client_action_id)
       VALUES ($1, $2, NULLIF($3, ''), $4, $5) RETURNING id, sender_id, body, created_at`,
      [req.params.id, req.user.id, body, mediaAssetId, clientActionId]
    );
    return { ...result.rows[0], attachment };
  });
  res.status(201).json({ message });
}));

router.get('/conversations/:id/messages', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Conversa inválida.' });
  const afterCreatedAt = req.query.afterCreatedAt ? String(req.query.afterCreatedAt) : null;
  const afterId = req.query.afterId ? String(req.query.afterId) : null;
  if ((afterCreatedAt && !afterId) || (!afterCreatedAt && afterId) ||
      (afterCreatedAt && (!validId(afterId) || !Number.isFinite(Date.parse(afterCreatedAt))))) {
    return res.status(400).json({ error: 'Cursor de mensagens inválido.' });
  }
  const inboxData = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(
      `SELECT m.id, m.sender_id, m.body, m.created_at, u.display_name, u.handle, u.is_verified,
              u.avatar_media_id,
              media.id AS attachment_id, media.original_filename AS attachment_name,
              media.mime_type AS attachment_mime_type, media.size_bytes AS attachment_size_bytes
         FROM impacta.messages m JOIN impacta.users u ON u.id = m.sender_id
         LEFT JOIN impacta.media_assets media ON media.id = m.attachment_asset_id AND media.status = 'ready'
        WHERE m.conversation_id = $1 AND m.deleted_at IS NULL
          AND ($2::timestamptz IS NULL OR (m.created_at, m.id) > ($2::timestamptz, $3::uuid))
        ORDER BY m.created_at, m.id LIMIT 300`, [req.params.id, afterCreatedAt, afterId]
    );
    await client.query(
      `UPDATE impacta.conversation_participants SET last_read_at = NOW()
        WHERE conversation_id = $1 AND user_id = $2 AND left_at IS NULL`, [req.params.id, req.user.id]
    );
    await client.query(
      `UPDATE impacta.notifications SET read_at = COALESCE(read_at, NOW())
        WHERE user_id = $2 AND type = 'new_message' AND read_at IS NULL
          AND payload->>'conversationId' = $1`, [req.params.id, req.user.id]
    );
    const messages = result.rows.map((row) => ({
      ...row,
      avatarUrl: row.avatar_media_id ? `/api/media/${row.avatar_media_id}` : null,
      attachment: row.attachment_id ? {
        id: row.attachment_id,
        name: row.attachment_name,
        mimeType: row.attachment_mime_type,
        sizeBytes: Number(row.attachment_size_bytes),
        url: `/api/media/${row.attachment_id}`
      } : null
    }));
    const unreadCounts = await queryInboxUnreadCounts(client, req.user.id);
    return { messages, unreadCounts };
  });
  res.json(inboxData);
}));

router.post('/notifications/:id/read', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Notificação inválida.' });
  await database.withUserTransaction(req.user.id, (client) => client.query(
    'UPDATE impacta.notifications SET read_at = COALESCE(read_at, NOW()) WHERE id = $1 AND user_id = $2',
    [req.params.id, req.user.id]
  ));
  res.status(204).end();
}));

router.post('/media', requireUser, asyncRoute(async (req, res) => {
  if (!process.env.MEDIA_DB_USER || !process.env.MEDIA_DB_PASSWORD) {
    return res.status(503).json({ error: 'O processador seguro de ficheiros ainda não está configurado.' });
  }
  if (req.app.locals.mediaWorkerReady !== true) {
    return res.status(503).json({ error: 'O processador de ficheiros ainda não está disponível. Tenta novamente mais tarde.' });
  }
  if (!req.is('application/octet-stream')) {
    return res.status(415).json({ error: 'Envia o ficheiro como dados binários.' });
  }
  const kind = String(req.query.kind || '').toLowerCase();
  if (!['photo', 'video', 'audio', 'ebook'].includes(kind)) {
    return res.status(400).json({ error: 'Indica um tipo de ficheiro suportado.' });
  }
  const requestedScope = ['private', 'conversation'].includes(req.query.scope)
    ? req.query.scope
    : kind === 'photo' && req.query.scope === 'public' ? 'public' : 'post';
  const configuredMaxBytes = Math.min(1024 * 1024 * 1024, Number(process.env.MEDIA_MAX_UPLOAD_BYTES) || 250 * 1024 * 1024);
  const maxBytes = Math.min(configuredMaxBytes, MAX_UPLOAD_BYTES_BY_KIND[kind] || configuredMaxBytes);
  const maxMb = maxBytes / (1024 * 1024);
  const maxLabel = `${Number.isInteger(maxMb) ? maxMb : maxMb.toFixed(1)} MB`;
  const kindLabel = { photo: 'foto', video: 'vídeo curto', ebook: 'PDF/e-book', audio: 'áudio' }[kind] || 'ficheiro';
  const sizeError = `O ficheiro excede o limite de ${maxLabel} para ${kindLabel}.`;
  const declaredLength = Number(req.headers['content-length'] || 0);
  if (declaredLength > maxBytes) return res.status(413).json({ error: sizeError });

  const mediaRoot = mediaStorageRoot();
  const quarantineDir = path.join(mediaRoot, 'quarantine');
  await fs.promises.mkdir(quarantineDir, { recursive: true });
  const id = crypto.randomUUID();
  const temporaryPath = path.join(quarantineDir, id + '.incoming');
  let totalBytes = 0;
  const limitStream = new Transform({
    transform(chunk, _encoding, callback) {
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        const error = new Error(sizeError);
        error.statusCode = 413;
        callback(error);
        return;
      }
      callback(null, chunk);
    }
  });

  let storedPath = null;
  try {
    await pipeline(req, limitStream, fs.createWriteStream(temporaryPath, { flags: 'wx' }));
    if (!totalBytes) { await fs.promises.unlink(temporaryPath).catch(() => {}); return res.status(400).json({ error: 'O ficheiro está vazio.' }); }

    const headerFile = await fs.promises.open(temporaryPath, 'r');
    const headerBuffer = Buffer.alloc(1024);
    const { bytesRead } = await headerFile.read(headerBuffer, 0, headerBuffer.length, 0);
    await headerFile.close();
    const mimeType = detectMime(headerBuffer.subarray(0, bytesRead), kind);
    if (!mimeType) { await fs.promises.unlink(temporaryPath).catch(() => {}); return res.status(415).json({ error: 'Este formato não é suportado ou o ficheiro está inválido.' }); }

    const rawName = String(req.query.filename || '').replace(/[\u0000-\u001f\u007f]/g, '');
    const filename = path.basename(rawName.replace(/\\/g, '/')).trim().slice(0, 255) || ('ficheiro' + extensionForMime(mimeType));
    const storageKey = 'quarantine/' + id + extensionForMime(mimeType);
    storedPath = path.resolve(mediaRoot, storageKey);
    if (!storedPath.startsWith(mediaRoot + path.sep)) return res.status(400).json({ error: 'Nome de ficheiro inválido.' });
    await fs.promises.rename(temporaryPath, storedPath);
    const sha256 = await hashFile(storedPath);

    let media;
    try {
      media = await database.withUserTransaction(req.user.id, async (client) => {
        const result = await client.query(
          'INSERT INTO impacta.media_assets (uploaded_by, storage_provider, storage_key, original_filename, mime_type, size_bytes, sha256, requested_scope) ' +
          "VALUES ($1, 'local', $2, $3, $4, $5, $6, $7) " +
          'RETURNING id, original_filename, mime_type, size_bytes, status, created_at',
          [req.user.id, storageKey, filename, mimeType, totalBytes, sha256, requestedScope]
        );
        return result.rows[0];
      });
    } catch (error) {
      await fs.promises.unlink(storedPath).catch(() => {});
      throw error;
    }
    return res.status(202).json({
      media: {
        id: media.id, status: media.status, name: media.original_filename,
        mimeType: media.mime_type, sizeBytes: Number(media.size_bytes), createdAt: media.created_at
      }
    });
  } catch (error) {
    await fs.promises.unlink(temporaryPath).catch(() => {});
    if (storedPath) await fs.promises.unlink(storedPath).catch(() => {});
    throw error;
  }
}));

router.get('/media/:id/status', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(404).end();
  const media = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(
      'SELECT id, status, original_filename, mime_type, size_bytes, created_at ' +
      'FROM impacta.media_assets WHERE id = $1 AND uploaded_by = $2',
      [req.params.id, req.user.id]
    );
    return result.rows[0] || null;
  });
  if (!media) return res.status(404).end();
  res.json({
    media: {
      id: media.id, status: media.status, name: media.original_filename,
      mimeType: media.mime_type, sizeBytes: Number(media.size_bytes), createdAt: media.created_at
    }
  });
}));
router.get('/offline-library', requireUser, asyncRoute(async (req, res) => {
  const materials = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(
      `SELECT saved.media_asset_id, saved.post_id, saved.saved_at,
              post.author_id, media.original_filename, media.mime_type, media.size_bytes
         FROM impacta.user_offline_materials AS saved
         LEFT JOIN impacta.posts AS post ON post.id = saved.post_id
         LEFT JOIN impacta.media_assets AS media ON media.id = saved.media_asset_id
        WHERE saved.user_id = $1
        ORDER BY saved.saved_at DESC, saved.media_asset_id`, [req.user.id]
    );
    return result.rows;
  });
  res.setHeader('Cache-Control', 'no-store');
  res.json({ materials: materials.map((row) => ({
    mediaId: row.media_asset_id,
    postId: row.post_id,
    userId: req.user.id,
    savedByUserId: req.user.id,
    authorId: row.author_id,
    title: row.original_filename || 'Material de estudo',
    filename: row.original_filename || 'material.pdf',
    mimeType: row.mime_type,
    size: Number(row.size_bytes),
    savedAt: row.saved_at
  })) });
}));

router.post('/offline-library', requireUser, asyncRoute(async (req, res) => {
  const postId = req.body?.postId;
  const mediaAssetId = req.body?.mediaAssetId;
  if (!validId(postId) || !validId(mediaAssetId)) {
    return res.status(400).json({ error: 'Indica uma publicação e um material válidos.' });
  }

  const material = await database.withUserTransaction(req.user.id, async (client) => {
    const visible = await client.query(
      `SELECT post.id, post.author_id, media.original_filename, media.mime_type, media.size_bytes
         FROM impacta.posts AS post
         JOIN impacta.post_media AS post_media ON post_media.post_id = post.id
         JOIN impacta.media_assets AS media ON media.id = post_media.media_asset_id
        WHERE post.id = $1 AND post_media.media_asset_id = $2
          AND post.status = 'published' AND post.deleted_at IS NULL
          AND media.status = 'ready'
          AND media.mime_type IN ('application/pdf', 'application/epub+zip')
          AND impacta.can_view_post(post.id)
        LIMIT 1`, [postId, mediaAssetId]
    );
    if (!visible.rowCount) return null;

    await client.query(
      `INSERT INTO impacta.user_offline_materials (user_id, post_id, media_asset_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id, media_asset_id)
       DO NOTHING`,
      [req.user.id, postId, mediaAssetId]
    );
    const row = visible.rows[0];
    return {
      mediaId: mediaAssetId,
      postId: row.id,
      userId: req.user.id,
      savedByUserId: req.user.id,
      authorId: row.author_id,
      title: row.original_filename || 'Material de estudo',
      filename: row.original_filename || 'material.pdf',
      mimeType: row.mime_type,
      size: Number(row.size_bytes)
    };
  });
  if (!material) return res.status(404).json({ error: 'Este material já não está disponível para a tua conta.' });
  res.status(200).json({ material });
}));

router.delete('/offline-library/:mediaAssetId', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.mediaAssetId)) return res.status(400).json({ error: 'Material inválido.' });
  await database.withUserTransaction(req.user.id, (client) => client.query(
    `DELETE FROM impacta.user_offline_materials
      WHERE user_id = $1 AND media_asset_id = $2`, [req.user.id, req.params.mediaAssetId]
  ));
  return res.status(204).end();
}));

router.post('/posts/:postId/material-events', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.postId) || !validId(req.body?.mediaAssetId)) {
    return res.status(400).json({ error: 'Material inválido.' });
  }
  const eventType = ['read', 'offline'].includes(req.body?.type) ? req.body.type : null;
  if (!eventType) return res.status(400).json({ error: 'Tipo de atividade inválido.' });
  const result = await database.withUserTransaction(req.user.id, async (client) => {
    const visible = await client.query(
      `SELECT p.id
         FROM impacta.posts p
         JOIN impacta.post_media pm ON pm.post_id = p.id
         JOIN impacta.media_assets media ON media.id = pm.media_asset_id
        WHERE p.id = $1 AND pm.media_asset_id = $2
          AND p.status = 'published' AND p.deleted_at IS NULL
          AND media.status = 'ready'
          AND media.mime_type IN ('application/pdf', 'application/epub+zip')
          AND impacta.can_view_post(p.id)
        LIMIT 1`, [req.params.postId, req.body.mediaAssetId]
    );
    if (!visible.rowCount) return null;
    await client.query(
      `INSERT INTO impacta.post_material_events (post_id, media_asset_id, user_id, event_type)
       VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
      [req.params.postId, req.body.mediaAssetId, req.user.id, eventType]
    );
    const counts = await client.query(
      `SELECT COUNT(*) FILTER (WHERE event_type = 'download')::int AS downloads,
              COUNT(*) FILTER (WHERE event_type = 'read')::int AS readers,
              COUNT(*) FILTER (WHERE event_type = 'offline')::int AS offline_saves
         FROM impacta.post_material_events WHERE post_id = $1 AND media_asset_id = $2`,
      [req.params.postId, req.body.mediaAssetId]
    );
    return counts.rows[0];
  });
  if (!result) return res.status(404).json({ error: 'Este material já não está disponível.' });
  res.json({ material: { downloads: Number(result.downloads), readers: Number(result.readers), offlineSaves: Number(result.offline_saves) } });
}));

router.get('/media/:id/poster', requireUser, asyncRoute(async (req, res, next) => {
  if (!validId(req.params.id)) return res.status(404).end();
  const media = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(
      `SELECT m.id, m.storage_provider, m.mime_type,
              impacta.get_media_storage_key(m.id) AS storage_key
         FROM impacta.media_assets m
         LEFT JOIN LATERAL (
           SELECT p.id AS post_id
             FROM impacta.post_media pm
             JOIN impacta.posts p ON p.id = pm.post_id
            WHERE pm.media_asset_id = m.id
              AND p.status = 'published' AND p.deleted_at IS NULL
              AND impacta.can_view_post(p.id)
            ORDER BY p.published_at DESC NULLS LAST, p.created_at DESC
            LIMIT 1
         ) linked ON TRUE
        WHERE m.id = $1 AND m.status = 'ready'`, [req.params.id]
    );
    return result.rows[0] || null;
  });
  if (!media?.storage_key || !String(media.mime_type || '').startsWith('video/')) return res.status(404).end();
  if (media.storage_provider !== 'local') return res.status(501).end();

  const root = mediaStorageRoot();
  const file = path.resolve(root, media.storage_key);
  const relativeFile = path.relative(root, file);
  if (!relativeFile || relativeFile.startsWith('..') || path.isAbsolute(relativeFile)) return res.status(404).end();
  const posterPath = `${file}.poster.jpg`;
  let sourcePath = file;
  try {
    await fs.promises.access(sourcePath);
  } catch (_) {
    sourcePath = `${file}.original`;
  }
  try {
    await generateVideoPoster(sourcePath, posterPath);
  } catch (_) {
    return res.status(404).end();
  }

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.removeHeader('Pragma');
  res.vary('Cookie');
  res.type('image/jpeg');
  res.setHeader('Content-Disposition', 'inline');
  return res.sendFile(posterPath, (error) => {
    if (error && !res.headersSent) next(error);
    else if (error) res.destroy(error);
  });
}));

router.get('/media/:id', requireUser, asyncRoute(async (req, res, next) => {
  if (!validId(req.params.id)) return res.status(404).end();
  const media = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(
      `SELECT m.id, m.storage_provider, m.mime_type, m.original_filename,
              impacta.get_media_storage_key(m.id) AS storage_key,
              linked.post_id AS material_post_id,
              downloader.display_name AS downloader_name,
              downloader.handle AS downloader_handle
         FROM impacta.media_assets m
         LEFT JOIN LATERAL (
           SELECT p.id AS post_id
             FROM impacta.post_media pm
             JOIN impacta.posts p ON p.id = pm.post_id
            WHERE pm.media_asset_id = m.id
              AND p.status = 'published' AND p.deleted_at IS NULL
              AND impacta.can_view_post(p.id)
            ORDER BY p.published_at DESC NULLS LAST, p.created_at DESC
            LIMIT 1
         ) linked ON TRUE
         LEFT JOIN impacta.users downloader ON downloader.id = $2
        WHERE m.id = $1 AND m.status = 'ready'`, [req.params.id, req.user.id]
    );
    return result.rows[0] || null;
  });
  if (!media?.storage_key) return res.status(404).end();
  if (media.storage_provider !== 'local') return res.status(501).json({ error: 'Este armazenamento ainda não está ligado.' });
  const root = mediaStorageRoot();
  let file = path.resolve(root, media.storage_key);
  const relativeFile = path.relative(root, file);
  if (!relativeFile || relativeFile.startsWith('..') || path.isAbsolute(relativeFile)) return res.status(404).end();

  // A conversão de alguns anexos pode deixar o destino vazio após a gravação
  // da cópia de segurança. Usa a cópia original apenas quando é um ficheiro
  // real e, para PDFs, quando mantém a assinatura PDF esperada.
  const hasUsableContent = async (candidate) => {
    try {
      const stat = await fs.promises.stat(candidate);
      if (!stat.isFile() || stat.size < 1) return false;
      if (media.mime_type !== 'application/pdf') return true;
      const handle = await fs.promises.open(candidate, 'r');
      try {
        const header = Buffer.alloc(5);
        const { bytesRead } = await handle.read(header, 0, header.length, 0);
        return bytesRead === 5 && header.toString('ascii') === '%PDF-';
      } finally {
        await handle.close();
      }
    } catch (_) {
      return false;
    }
  };

  if (!(await hasUsableContent(file))) {
    const backupFile = file + '.original';
    if (!(await hasUsableContent(backupFile))) {
      return res.status(410).json({ error: 'O ficheiro deste material está vazio ou indisponível. Pede ao autor que volte a anexá-lo.' });
    }
    file = backupFile;
  }
  const wantsDownload = req.query.download === '1';
  const wantsOfflineCopy = req.query.offline === '1';
  let prepared = null;
  try {
    if ((wantsDownload || wantsOfflineCopy) && media.mime_type === 'application/pdf') {
      const downloaderName = String(media.downloader_name || 'Membro Impactaao').trim().slice(0, 64);
      const downloaderHandle = String(media.downloader_handle || '').trim().replace(/^@/, '').slice(0, 40);
      const downloaderIdentity = downloaderHandle ? `${downloaderName} (@${downloaderHandle})` : downloaderName;
      const stamp = `BAIXADO POR: ${downloaderIdentity} · IMPACTAAO · ${new Date().toLocaleDateString('pt-AO')}`;
      prepared = await watermarkPdf(file, stamp);
    }

    let downloadCount = null;
    if (wantsDownload && media.material_post_id && ['application/pdf', 'application/epub+zip'].includes(media.mime_type)) {
      downloadCount = await database.withUserTransaction(req.user.id, async (client) => {
        await client.query(
          `INSERT INTO impacta.post_material_events (post_id, media_asset_id, user_id, event_type)
           VALUES ($1, $2, $3, 'download')`, [media.material_post_id, media.id, req.user.id]
        );
        const result = await client.query(
          `SELECT COUNT(*)::int AS downloads
             FROM impacta.post_material_events
            WHERE post_id = $1 AND media_asset_id = $2 AND event_type = 'download'`,
          [media.material_post_id, media.id]
        );
        return Number(result.rows[0]?.downloads || 0);
      });
    }

    const deliveryPath = prepared?.path || file;
    if (wantsOfflineCopy && req.query.format === 'json') {
      const content = await fs.promises.readFile(deliveryPath);
      const mimeType = media.mime_type || 'application/octet-stream';
      const filename = path.basename(media.original_filename || 'material.pdf');
      const sizeBytes = content.length;
      await prepared?.cleanup();
      prepared = null;
      res.setHeader('Cache-Control', 'no-store');
      return res.json({ media: { contentBase64: content.toString('base64'), mimeType, filename, sizeBytes } });
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');    if (downloadCount !== null) res.setHeader('X-Impacta-Downloads', String(downloadCount));
    if (wantsDownload) {
      return res.download(deliveryPath, path.basename(media.original_filename || 'material.pdf'), async (error) => {
        await prepared?.cleanup();
        if (error && !res.headersSent) next(error);
        else if (error) res.destroy(error);
      });
    }

    res.type(media.mime_type);
    res.setHeader('Content-Disposition', 'inline');
    if (media.mime_type.startsWith('video/')) {
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.removeHeader('Pragma');
      res.vary('Cookie');
    }
    return res.sendFile(deliveryPath, async (error) => {
      await prepared?.cleanup();
      if (error && !res.headersSent) next(error);
      else if (error) res.destroy(error);
    });
  } catch (error) {
    await prepared?.cleanup();
    throw error;
  }
}));

router.get('/discovery/trending-topics', requireUser, asyncRoute(async (req, res) => {
  const topics = await database.withUserTransaction(req.user.id, async (client) => {
    const rows = await queryTrendingTopics(client);
    return rows.map((row) => ({
      label: row.label,
      tag: row.label.replace(/^#/, ''),
      posts: Number(row.topic_count || 0),
      source: row.source,
      category: categoriesForTopic(row)[0],
      categories: categoriesForTopic(row),
      subjectAreas: row.subject_areas || []
    }));
  });
  res.json({ topics });
}));

const GAME_TYPE_LIST = Object.freeze(['quiz', 'logic', 'sumbreak', 'zip', 'patches', 'sudoku', 'tango', 'queens']);
const GAME_TYPES = new Set(GAME_TYPE_LIST);

function gameQuestionInput(value) {
  const question = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const readText = (raw, label, minimum, maximum) => {
    if (typeof raw !== 'string') throw Object.assign(new Error(`Indica ${label}.`), { statusCode: 400 });
    const text = raw.trim();
    if (text.length < minimum || text.length > maximum) {
      throw Object.assign(new Error(`${label} deve ter entre ${minimum} e ${maximum} caracteres.`), { statusCode: 400 });
    }
    return text;
  };
  const topic = readText(question.topic, 'uma área ou tema', 2, 80);
  const prompt = readText(question.prompt, 'o enunciado', 8, 500);
  const explanation = readText(question.explanation, 'a explicação da resposta certa', 3, 1200);
  if (!Array.isArray(question.options) || question.options.length !== 4) {
    throw Object.assign(new Error('Cada pergunta precisa de quatro opções de resposta.'), { statusCode: 400 });
  }
  const options = question.options.map((option, index) => readText(option, `a opção ${String.fromCharCode(65 + index)}`, 1, 180));
  if (new Set(options.map((option) => option.toLocaleLowerCase('pt-AO'))).size !== options.length) {
    throw Object.assign(new Error('As quatro opções têm de ser diferentes.'), { statusCode: 400 });
  }
  const correctIndex = Number(question.correctIndex);
  if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex > 3) {
    throw Object.assign(new Error('Escolhe qual das quatro opções é a resposta certa.'), { statusCode: 400 });
  }
  if (typeof question.isActive !== 'boolean') {
    throw Object.assign(new Error('Indica se a pergunta deve ficar ativa.'), { statusCode: 400 });
  }
  return { topic, prompt, options, correctIndex, explanation, isActive: question.isActive };
}

const adminGameQuestionSelect = `id, stable_key AS "stableKey", topic, prompt, options,
  correct_index AS "correctIndex", explanation, is_active AS "isActive",
  created_at AS "createdAt", updated_at AS "updatedAt"`;

router.get('/admin/games/questions', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  const questions = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(
      `SELECT ${adminGameQuestionSelect}
         FROM impacta.game_questions
        ORDER BY is_active DESC, topic, created_at DESC, id`
    );
    return result.rows;
  });
  res.set('Cache-Control', 'private, no-store');
  res.json({ questions, activeCount: questions.filter((question) => question.isActive).length });
}));

router.post('/admin/games/questions', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  let question;
  try { question = gameQuestionInput(req.body); }
  catch (error) { return res.status(error.statusCode || 400).json({ error: error.message }); }
  const savedQuestion = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(
      `INSERT INTO impacta.game_questions
         (topic, prompt, options, correct_index, explanation, is_active, created_by, updated_by)
       VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, $7)
       RETURNING ${adminGameQuestionSelect}`,
      [question.topic, question.prompt, JSON.stringify(question.options), question.correctIndex,
        question.explanation, question.isActive, req.user.id]
    );
    const after = result.rows[0];
    await writeAdminAudit(client, {
      actorUserId: req.user.id, action: 'game_question_created', targetType: 'game_question',
      targetId: after.id, after
    });
    return after;
  });
  res.set('Cache-Control', 'no-store');
  res.status(201).json({ question: savedQuestion });
}));

router.patch('/admin/games/questions/:id', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Pergunta inválida.' });
  let question;
  try { question = gameQuestionInput(req.body); }
  catch (error) { return res.status(error.statusCode || 400).json({ error: error.message }); }
  const updated = await database.withUserTransaction(req.user.id, async (client) => {
    const currentResult = await client.query(
      `SELECT ${adminGameQuestionSelect}
         FROM impacta.game_questions WHERE id = $1 FOR UPDATE`, [req.params.id]
    );
    const current = currentResult.rows[0];
    if (!current) return { error: 'Pergunta não encontrada.', statusCode: 404 };
    if (current.isActive && !question.isActive) {
      await client.query('SELECT pg_advisory_xact_lock(820531::bigint)');
      const activeCount = await client.query(
        'SELECT COUNT(*)::int AS count FROM impacta.game_questions WHERE is_active = TRUE'
      );
      if (Number(activeCount.rows[0]?.count || 0) <= 5) {
        return { error: 'Mantém pelo menos cinco perguntas ativas para o quiz diário.', statusCode: 409 };
      }
    }
    const result = await client.query(
      `UPDATE impacta.game_questions
          SET topic = $2, prompt = $3, options = $4::jsonb, correct_index = $5,
              explanation = $6, is_active = $7, updated_by = $8, updated_at = clock_timestamp()
        WHERE id = $1
        RETURNING ${adminGameQuestionSelect}`,
      [req.params.id, question.topic, question.prompt, JSON.stringify(question.options),
        question.correctIndex, question.explanation, question.isActive, req.user.id]
    );
    await writeAdminAudit(client, {
      actorUserId: req.user.id, action: 'game_question_updated', targetType: 'game_question',
      targetId: result.rows[0].id, before: current, after: result.rows[0]
    });
    return { question: result.rows[0] };
  });
  if (updated.error) return res.status(updated.statusCode).json({ error: updated.error });
  res.set('Cache-Control', 'no-store');
  res.json({ question: updated.question });
}));

function validGameAnswers(value, questionCount, requireAll = false) {
  return Array.isArray(value) && value.length === questionCount && value.every((answer) =>
    (answer === null && !requireAll) || (typeof answer === 'string' && /^[a-d]$/.test(answer))
  );
}

function gameStreak(gameDates, today) {
  const completed = new Set(gameDates.map((row) => String(row.game_date).slice(0, 10)));
  let cursor = completed.has(today) ? today : shiftGameDate(today, -1);
  let streak = 0;
  while (completed.has(cursor)) {
    streak += 1;
    cursor = shiftGameDate(cursor, -1);
  }
  return streak;
}

router.get('/games/daily', requireUser, asyncRoute(async (req, res) => {
  const gameDate = getLuandaDate();
  const payload = await database.withUserTransaction(req.user.id, async (client) => {
    const attemptResult = await client.query(
      `SELECT attempt.game_type, attempt.started_at, attempt.completed_at,
              attempt.question_count, attempt.answers, attempt.score,
              attempt.correct_count, attempt.duration_ms, snapshot.question_snapshot
         FROM impacta.game_attempts attempt
         LEFT JOIN impacta.game_attempt_challenge_snapshots snapshot
           ON snapshot.user_id = attempt.user_id
          AND snapshot.game_date = attempt.game_date
          AND snapshot.game_type = attempt.game_type
        WHERE attempt.user_id = $1 AND attempt.game_date = $2`, [req.user.id, gameDate]
    );
    const historyResult = await client.query(
      `SELECT game_type, game_date FROM impacta.game_attempts
        WHERE user_id = $1 AND completed_at IS NOT NULL
        ORDER BY game_date DESC LIMIT 800`, [req.user.id]
    );
    const preferenceResult = await client.query(
      'SELECT leaderboard_opt_in FROM impacta.game_preferences WHERE user_id = $1', [req.user.id]
    );
    const questionBank = await loadQuestionBank(client);
    const attemptByType = new Map(attemptResult.rows.map((row) => [row.game_type, row]));
    const historyByType = new Map(GAME_TYPE_LIST.map((type) => [type, []]));
    historyResult.rows.forEach((row) => historyByType.get(row.game_type)?.push(row));
    const games = GAME_TYPE_LIST.map((type) => {
      const attempt = attemptByType.get(type);
      let challenge;
      if (type === 'logic') challenge = buildDailyLogic(gameDate);
      else if (PUZZLE_GAME_TYPES.has(type)) challenge = buildPuzzleChallenge(type, gameDate);
      else if (attempt?.question_snapshot) challenge = restoreQuizChallenge(attempt.question_snapshot);
      else if (attempt) challenge = buildLegacyDailyQuiz(gameDate);
      else challenge = buildDailyQuiz(gameDate, questionBank);
      return {
        type: challenge.type, title: challenge.title, subtitle: challenge.subtitle,
        gameDate, questions: challenge.questions.map(publicGameQuestion),
        ...(challenge.puzzle ? { puzzle: challenge.puzzle } : {}),
        attempt: gameAttemptPayload(challenge, attempt),
        streak: gameStreak(historyByType.get(type) || [], gameDate)
      };
    });
    return {
      gameDate, games,
      leaderboardOptIn: Boolean(preferenceResult.rows[0]?.leaderboard_opt_in)
    };
  });
  res.set('Cache-Control', 'private, no-store');
  res.json(payload);
}));

router.get('/games/leaderboard', requireUser, asyncRoute(async (req, res) => {
  const gameType = String(req.query.gameType || 'quiz');
  const period = String(req.query.period || 'today');
  const scope = String(req.query.scope || 'players');
  if (!GAME_TYPES.has(gameType)) return res.status(400).json({ error: 'Escolhe um dos jogos disponíveis.' });
  if (!['today', 'week'].includes(period)) return res.status(400).json({ error: 'Período de classificação inválido.' });
  if (!['players', 'institutions'].includes(scope)) return res.status(400).json({ error: 'Tipo de classificação inválido.' });
  const today = getLuandaDate();
  const fromDate = period === 'week' ? shiftGameDate(today, -6) : today;
  const entries = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(
      'SELECT * FROM impacta.get_public_game_leaderboard($1::text, $2::date, $3::date, $4::text)',
      [gameType, fromDate, today, scope]
    );
    return result.rows.map((row) => scope === 'institutions'
      ? {
          position: Number(row.position), institutionName: row.institution_name,
          acronym: row.institution_acronym || '', verified: Boolean(row.institution_verified),
          score: Number(row.score), playersCount: Number(row.players_count), gamesPlayed: Number(row.games_played)
        }
      : {
          position: Number(row.position), name: row.display_name || 'Membro Impactaao',
          handle: row.handle || '',
          avatarUrl: row.avatar_media_id ? `/api/media/${row.avatar_media_id}` : null,
          verified: Boolean(row.user_verified), score: Number(row.score), gamesPlayed: Number(row.games_played)
        }
    );
  });
  res.set('Cache-Control', 'private, no-store');
  res.json({ gameType, period, scope, entries });
}));

router.get('/games/leaderboard/overall', requireUser, asyncRoute(async (req, res) => {
  const period = String(req.query.period || 'week');
  if (!['today', 'week'].includes(period)) {
    return res.status(400).json({ error: 'Período de classificação inválido.' });
  }
  const today = getLuandaDate();
  const fromDate = period === 'week' ? shiftGameDate(today, -6) : today;
  const entries = await database.withUserTransaction(req.user.id, async (client) => {
    const totals = new Map();
    // Reuse the public, opt-in-aware leaderboard function for every game. The
    // user ID is used only to combine scores inside this request and is never returned.
    for (const gameType of GAME_TYPE_LIST) {
      const result = await client.query(
        'SELECT * FROM impacta.get_public_game_leaderboard($1::text, $2::date, $3::date, $4::text)',
        [gameType, fromDate, today, 'players']
      );
      for (const row of result.rows) {
        const id = String(row.user_id || '');
        if (!id) continue;
        let entry = totals.get(id);
        if (!entry) {
          entry = {
            name: row.display_name || 'Membro Impactaao',
            handle: row.handle || '',
            avatarUrl: row.avatar_media_id ? `/api/media/${row.avatar_media_id}` : null,
            verified: Boolean(row.user_verified), score: 0, gamesPlayed: 0, gameTypesPlayed: 0
          };
          totals.set(id, entry);
        }
        entry.score += Number(row.score) || 0;
        entry.gamesPlayed += Number(row.games_played) || 0;
        entry.gameTypesPlayed += 1;
      }
    }
    return [...totals.values()]
      .sort((a, b) => b.score - a.score || b.gamesPlayed - a.gamesPlayed || a.name.localeCompare(b.name, 'pt-AO'))
      .map((entry, index) => ({ position: index + 1, ...entry }));
  });
  res.set('Cache-Control', 'private, no-store');
  res.json({ period, scope: 'players', entries });
}));

router.get('/games/preferences', requireUser, asyncRoute(async (req, res) => {
  const result = await database.withUserTransaction(req.user.id, (client) => client.query(
    'SELECT leaderboard_opt_in FROM impacta.game_preferences WHERE user_id = $1', [req.user.id]
  ));
  res.set('Cache-Control', 'private, no-store');
  res.json({ leaderboardOptIn: Boolean(result.rows[0]?.leaderboard_opt_in) });
}));

router.put('/games/preferences', requireUser, asyncRoute(async (req, res) => {
  if (typeof req.body?.leaderboardOptIn !== 'boolean') {
    return res.status(400).json({ error: 'Indica se queres participar na classificação pública.' });
  }
  const result = await database.withUserTransaction(req.user.id, (client) => client.query(
    `INSERT INTO impacta.game_preferences (user_id, leaderboard_opt_in)
     VALUES ($1, $2)
     ON CONFLICT (user_id) DO UPDATE SET leaderboard_opt_in = EXCLUDED.leaderboard_opt_in
     RETURNING leaderboard_opt_in`, [req.user.id, req.body.leaderboardOptIn]
  ));
  res.set('Cache-Control', 'private, no-store');
  res.json({ leaderboardOptIn: Boolean(result.rows[0]?.leaderboard_opt_in) });
}));

router.post('/games/:gameType/start', requireUser, asyncRoute(async (req, res) => {
  const gameType = String(req.params.gameType || '');
  if (!GAME_TYPES.has(gameType)) return res.status(404).json({ error: 'Jogo não encontrado.' });
  const gameDate = getLuandaDate();
  const started = await database.withUserTransaction(req.user.id, async (client) => {
    const existing = await client.query(
      `SELECT game_type, started_at, completed_at, question_count, answers,
              score, correct_count, duration_ms
         FROM impacta.game_attempts
        WHERE user_id = $1 AND game_date = $2 AND game_type = $3
        FOR UPDATE`, [req.user.id, gameDate, gameType]
    );
    if (existing.rows[0]) {
      const row = existing.rows[0];
      const challenge = await resolveExistingGameChallenge(client, gameType, gameDate, req.user.id, row);
      return { row, challenge };
    }

    let challenge;
    try {
      challenge = gameType === 'quiz'
        ? buildDailyQuiz(gameDate, await loadQuestionBank(client))
        : gameType === 'logic' ? buildDailyLogic(gameDate) : buildPuzzleChallenge(gameType, gameDate);
    } catch (error) {
      return { error: error.message, statusCode: error.statusCode || 503 };
    }
    const inserted = await client.query(
      `INSERT INTO impacta.game_attempts (user_id, game_date, game_type, question_count)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, game_date, game_type) DO NOTHING
       RETURNING user_id`,
      [req.user.id, gameDate, gameType, Math.max(1, challenge.questions.length)]
    );
    const result = await client.query(
      `SELECT game_type, started_at, completed_at, question_count, answers,
              score, correct_count, duration_ms
         FROM impacta.game_attempts
        WHERE user_id = $1 AND game_date = $2 AND game_type = $3`,
      [req.user.id, gameDate, gameType]
    );
    const row = result.rows[0];
    if (!row) return { error: 'Não foi possível iniciar o desafio. Tenta novamente.', statusCode: 409 };
    if (gameType === 'quiz') {
      const snapshot = await loadQuizSnapshot(client, req.user.id, gameDate);
      if (snapshot) challenge = restoreQuizChallenge(snapshot);
      else if (inserted.rowCount) await saveQuizSnapshot(client, req.user.id, gameDate, challenge);
      else {
        challenge = buildLegacyDailyQuiz(gameDate);
        await saveQuizSnapshot(client, req.user.id, gameDate, challenge);
      }
    }
    return { row, challenge };
  });
  if (started.error) return res.status(started.statusCode).json({ error: started.error });
  res.set('Cache-Control', 'private, no-store');
  res.json({
    gameDate, gameType, questions: started.challenge.questions.map(publicGameQuestion),
    ...(started.challenge.puzzle ? { puzzle: started.challenge.puzzle } : {}),
    attempt: gameAttemptPayload(started.challenge, started.row)
  });
}));

router.patch('/games/:gameType/progress', requireUser, asyncRoute(async (req, res) => {
  const gameType = String(req.params.gameType || '');
  if (!GAME_TYPES.has(gameType)) return res.status(404).json({ error: 'Jogo não encontrado.' });
  const gameDate = getLuandaDate();
  const answers = req.body?.answers;
  const saved = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(
      `SELECT attempt.game_type, attempt.started_at, attempt.completed_at,
              attempt.question_count, attempt.answers, attempt.score,
              attempt.correct_count, attempt.duration_ms, snapshot.question_snapshot
         FROM impacta.game_attempts attempt
         LEFT JOIN impacta.game_attempt_challenge_snapshots snapshot
           ON snapshot.user_id = attempt.user_id AND snapshot.game_date = attempt.game_date
          AND snapshot.game_type = attempt.game_type
        WHERE attempt.user_id = $1 AND attempt.game_date = $2 AND attempt.game_type = $3
        FOR UPDATE OF attempt`, [req.user.id, gameDate, gameType]
    );
    const row = result.rows[0];
    if (!row) return { error: 'Inicia este desafio antes de guardar as respostas.', statusCode: 409 };
    const challenge = await resolveExistingGameChallenge(client, gameType, gameDate, req.user.id, row);
    if (PUZZLE_GAME_TYPES.has(gameType) ? !validPuzzleProgress(gameType, answers) : !validGameAnswers(answers, challenge.questions.length)) {
      return { error: 'As respostas deste desafio são inválidas.', statusCode: 400 };
    }
    const updated = await client.query(
      `UPDATE impacta.game_attempts SET answers = $4::jsonb
        WHERE user_id = $1 AND game_date = $2 AND game_type = $3 AND completed_at IS NULL
        RETURNING game_type`, [req.user.id, gameDate, gameType, JSON.stringify(answers)]
    );
    if (!updated.rowCount) return { error: 'Este desafio já foi concluído.', statusCode: 409 };
    return { saved: true };
  });
  if (saved.error) return res.status(saved.statusCode).json({ error: saved.error });
  res.set('Cache-Control', 'private, no-store');
  res.json({ saved: true });
}));

router.post('/games/:gameType/submit', requireUser, asyncRoute(async (req, res) => {
  const gameType = String(req.params.gameType || '');
  if (!GAME_TYPES.has(gameType)) return res.status(404).json({ error: 'Jogo não encontrado.' });
  const gameDate = getLuandaDate();
  const submittedAnswers = req.body?.answers;
  const attempt = await database.withUserTransaction(req.user.id, async (client) => {
    const existing = await client.query(
      `SELECT attempt.game_type, attempt.started_at, attempt.completed_at,
              attempt.question_count, attempt.answers, attempt.score,
              attempt.correct_count, attempt.duration_ms, snapshot.question_snapshot
         FROM impacta.game_attempts attempt
         LEFT JOIN impacta.game_attempt_challenge_snapshots snapshot
           ON snapshot.user_id = attempt.user_id AND snapshot.game_date = attempt.game_date
          AND snapshot.game_type = attempt.game_type
        WHERE attempt.user_id = $1 AND attempt.game_date = $2 AND attempt.game_type = $3
        FOR UPDATE OF attempt`, [req.user.id, gameDate, gameType]
    );
    const row = existing.rows[0];
    if (!row) return { error: 'Inicia este desafio antes de o terminar.', statusCode: 409 };
    const challenge = await resolveExistingGameChallenge(client, gameType, gameDate, req.user.id, row);
    if (PUZZLE_GAME_TYPES.has(gameType)) {
      if (!validPuzzleProgress(gameType, submittedAnswers) || !completePuzzle(gameType, challenge.puzzle, submittedAnswers)) {
        return { error: 'Ainda falta completar o tabuleiro ou cumprir uma das regras do desafio.', statusCode: 400 };
      }
    } else if (!validGameAnswers(submittedAnswers, challenge.questions.length, true)) {
      return { error: 'Responde a todas as perguntas antes de terminar.', statusCode: 400 };
    }
    if (row.completed_at) return { payload: gameAttemptPayload(challenge, row) };

    const correctCount = PUZZLE_GAME_TYPES.has(gameType) ? 1 : challenge.questions.reduce((total, question, index) =>
      total + (submittedAnswers[index] === question.correctOption ? 1 : 0), 0);
    const score = PUZZLE_GAME_TYPES.has(gameType) ? 1000 : Math.round((correctCount / challenge.questions.length) * 1000);
    const updated = await client.query(
      `UPDATE impacta.game_attempts
          SET answers = $4::jsonb, score = $5, correct_count = $6,
              duration_ms = LEAST(86400000, GREATEST(0,
                  (EXTRACT(EPOCH FROM (clock_timestamp() - started_at)) * 1000)::integer)),
              completed_at = clock_timestamp()
        WHERE user_id = $1 AND game_date = $2 AND game_type = $3 AND completed_at IS NULL
        RETURNING game_type, started_at, completed_at, question_count, answers,
                  score, correct_count, duration_ms`,
      [req.user.id, gameDate, gameType, JSON.stringify(submittedAnswers), score, correctCount]
    );
    return { payload: gameAttemptPayload(challenge, updated.rows[0]) };
  });
  if (attempt.error) return res.status(attempt.statusCode).json({ error: attempt.error });
  res.set('Cache-Control', 'private, no-store');
  res.json({ attempt: attempt.payload });
}));

const JOB_TYPES = new Set(['full_time', 'part_time', 'internship_professional', 'internship_curricular', 'apprenticeship', 'volunteer']);
const JOB_WORK_MODES = new Set(['onsite', 'hybrid', 'remote']);
const JOB_APPLICATION_STATUSES = new Set(['under_review', 'interview', 'offer', 'rejected']);
const JOB_REPORT_REASONS = new Set(['fraud', 'inaccurate', 'discriminatory', 'broken_link', 'other']);

function jobHttpsUrl(value, maxLength = 2048) {
  const raw = cleanText(value, maxLength);
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null;
    return parsed.href;
  } catch (_) {
    return null;
  }
}

function jobApplicationEmail(value) {
  const email = cleanText(value, 254).toLowerCase();
  return email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

function jobRecruiterIsImpactaao(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase() === 'impactaao';
}

function jobSelectColumns() {
  return `j.id, j.employer_name AS "employerName", j.employer_website AS "employerWebsite",
          j.employer_location AS "employerLocation", j.employer_verified AS "employerVerified",
          j.title, j.category, j.job_type AS "jobType", j.work_mode AS "workMode",
          j.city, j.province, j.description, j.requirements, j.compensation,
          j.internship_duration AS "internshipDuration",
          CASE WHEN j.application_method = 'internal' AND lower(btrim(j.employer_name)) = 'impactaao'
            THEN 'internal' ELSE 'external' END AS "applicationMethod",
          j.apply_url AS "applyUrl", j.apply_email AS "applyEmail", j.application_deadline AS "applicationDeadline",
          j.status, j.published_at AS "publishedAt", j.created_at AS "createdAt"`;
}

router.get('/jobs/admin', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  const pagination = adminPagination(req);
  const jobs = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(
      `SELECT COUNT(*) OVER()::int AS "__total", ${jobSelectColumns()},
              (SELECT COUNT(*)::int FROM impacta.job_applications a WHERE a.job_id = j.id AND a.application_method = 'internal') AS "applicationCount",
              (SELECT COUNT(*)::int FROM impacta.job_reports r WHERE r.job_id = j.id AND r.status = 'pending') AS "pendingReportCount"
         FROM impacta.jobs j
        ORDER BY j.created_at DESC, j.id DESC
        LIMIT $1 OFFSET $2`, [pagination.pageSize, pagination.offset]
    );
    return result.rows;
  });
  const page = adminPageResponse(jobs, pagination);
  res.set('Cache-Control', 'private, no-store');
  res.json({ jobs: page.rows, pagination: page.pagination });
}));

router.post('/jobs', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  const body = req.body || {};
  const employerName = cleanText(body.employerName, 180);
  const employerWebsite = body.employerWebsite ? jobHttpsUrl(body.employerWebsite) : null;
  const employerLocation = cleanText(body.employerLocation, 180) || null;
  const title = cleanText(body.title, 180);
  const category = cleanText(body.category, 120);
  const jobType = cleanText(body.jobType, 32);
  const workMode = cleanText(body.workMode, 16);
  const city = cleanText(body.city, 120) || null;
  const province = cleanText(body.province, 120) || null;
  const description = cleanText(body.description, 12000);
  const requirements = cleanText(body.requirements, 8000);
  const compensation = cleanText(body.compensation, 180);
  const internshipDuration = cleanText(body.internshipDuration, 120) || null;
  const applicationMethod = body.applicationMethod === 'internal' ? 'internal' : 'external';
  const applyUrl = applicationMethod === 'external' ? jobHttpsUrl(body.applyUrl) : null;
  const describedApplicationEmail = description.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] || null;
  const applyEmail = applicationMethod === 'external'
    ? jobApplicationEmail(body.applyEmail || describedApplicationEmail)
    : null;
  const deadline = cleanText(body.applicationDeadline, 10);
  if (employerName.length < 2 || title.length < 3 || category.length < 2 || !JOB_TYPES.has(jobType)
      || !JOB_WORK_MODES.has(workMode) || description.length < 30 || compensation.length < 2
      || !/^\d{4}-\d{2}-\d{2}$/.test(deadline) || (body.employerWebsite && !employerWebsite)
      || (body.applicationMethod && !['internal', 'external'].includes(body.applicationMethod))
      || (applicationMethod === 'internal' && !jobRecruiterIsImpactaao(employerName))
      || (applicationMethod === 'external' && ((body.applyUrl && !applyUrl) || (body.applyEmail && !applyEmail) || (!applyUrl && !applyEmail)))
      || (['internship_professional', 'internship_curricular', 'apprenticeship'].includes(jobType) && !internshipDuration)
      || body.employerVerified !== true) {
    return res.status(400).json({ error: 'Confirma os dados da vaga. Só a Impactaao pode receber candidaturas na plataforma; para outras entidades indica um link HTTPS ou email válido.' });
  }

  const job = await database.withUserTransaction(req.user.id, async (client) => {
    const inserted = await client.query(
      `INSERT INTO impacta.jobs
         (created_by, employer_name, employer_website, employer_location, employer_verified, employer_verified_at,
          title, category, job_type, work_mode, city, province, description, requirements, compensation,
          internship_duration, application_method, apply_url, apply_email, application_deadline, status, published_at)
       VALUES ($1, $2, $3, $4, TRUE, NOW(), $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, 'published', NOW())
       RETURNING id, employer_name AS "employerName", employer_website AS "employerWebsite",
                 employer_location AS "employerLocation", employer_verified AS "employerVerified",
                 title, category, job_type AS "jobType", work_mode AS "workMode", city, province,
                 description, requirements, compensation, internship_duration AS "internshipDuration",
                 application_method AS "applicationMethod", apply_url AS "applyUrl", apply_email AS "applyEmail",
                 application_deadline AS "applicationDeadline", status,
                 published_at AS "publishedAt", created_at AS "createdAt"`,
      [req.user.id, employerName, employerWebsite, employerLocation, title, category, jobType, workMode,
        city, province, description, requirements, compensation, internshipDuration, applicationMethod,
        applyUrl, applyEmail, deadline]
    );
    const after = inserted.rows[0];
    await writeAdminAudit(client, {
      actorUserId: req.user.id, action: 'job_created', targetType: 'job',
      targetId: after.id, after
    });
    return after;
  });
  res.status(201).json({ job });
}));

router.patch('/jobs/:jobId', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  if (!validId(req.params.jobId)) return res.status(400).json({ error: 'Vaga inválida.' });
  const status = cleanText(req.body?.status, 12);
  if (!['published', 'paused', 'closed'].includes(status)) {
    return res.status(400).json({ error: 'Escolhe se a vaga fica publicada, pausada ou encerrada.' });
  }
  const job = await database.withUserTransaction(req.user.id, async (client) => {
    const previous = await client.query(
      `SELECT id, status, application_method, employer_name, apply_url, apply_email
         FROM impacta.jobs WHERE id = $1 FOR UPDATE`, [req.params.jobId]
    );
    if (!previous.rowCount) return null;
    const current = previous.rows[0];
    if (status === 'published') {
      const internalAllowed = current.application_method === 'internal' && jobRecruiterIsImpactaao(current.employer_name);
      const externalContactAvailable = Boolean(jobHttpsUrl(current.apply_url) || jobApplicationEmail(current.apply_email));
      if (!internalAllowed && !externalContactAvailable) {
        return { error: 'Antes de reabrir, indica o site HTTPS ou email de candidatura da entidade.', status: 409 };
      }
    }
    const result = await client.query(
      `UPDATE impacta.jobs SET status = $2 WHERE id = $1 RETURNING id, status`, [req.params.jobId, status]
    );
    await writeAdminAudit(client, {
      actorUserId: req.user.id, action: 'job_status_changed', targetType: 'job',
      targetId: result.rows[0].id, before: previous.rows[0], after: result.rows[0]
    });
    return result.rows[0];
  });
  if (job?.error) return res.status(job.status).json({ error: job.error });
  if (!job) return res.status(404).json({ error: 'Vaga não encontrada.' });
  res.json({ job });
}));

router.get('/jobs/admin/applications', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  const pagination = adminPagination(req);
  const jobId = req.query.jobId ? String(req.query.jobId) : '';
  if (jobId && !validId(jobId)) return res.status(400).json({ error: 'Vaga inválida.' });
  const applications = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(
      `SELECT COUNT(*) OVER()::int AS "__total",
              a.id, a.job_id AS "jobId", a.applicant_id AS "applicantId",
              a.application_method AS "applicationMethod", a.candidate_name AS "candidateName",
              a.candidate_email AS "candidateEmail", a.candidate_major AS "candidateMajor",
              a.candidate_institution AS "candidateInstitution", a.cover_letter AS "coverLetter",
              a.resume_media_id AS "resumeMediaId", a.status, a.created_at AS "createdAt",
              j.title AS "jobTitle", j.employer_name AS "employerName"
         FROM impacta.job_applications a
         JOIN impacta.jobs j ON j.id = a.job_id
        WHERE a.application_method = 'internal'
          AND ($1::uuid IS NULL OR a.job_id = $1)
        ORDER BY a.created_at DESC, a.id DESC
        LIMIT $2 OFFSET $3`, [jobId || null, pagination.pageSize, pagination.offset]
    );
    return result.rows;
  });
  const page = adminPageResponse(applications, pagination);
  res.set('Cache-Control', 'private, no-store');
  res.json({ applications: page.rows, pagination: page.pagination });
}));

router.patch('/jobs/applications/:applicationId', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  if (!validId(req.params.applicationId)) return res.status(400).json({ error: 'Candidatura inválida.' });
  const status = cleanText(req.body?.status, 16);
  if (!JOB_APPLICATION_STATUSES.has(status)) return res.status(400).json({ error: 'Escolhe um estado válido.' });
  const application = await database.withUserTransaction(req.user.id, async (client) => {
    const previous = await client.query(
      `SELECT id, status FROM impacta.job_applications
        WHERE id = $1 AND application_method = 'internal' FOR UPDATE`, [req.params.applicationId]
    );
    if (!previous.rowCount) return null;
    const result = await client.query(
      `UPDATE impacta.job_applications SET status = $2 WHERE id = $1 RETURNING id, status`,
      [req.params.applicationId, status]
    );
    await writeAdminAudit(client, {
      actorUserId: req.user.id, action: 'job_application_status_changed', targetType: 'job_application',
      targetId: result.rows[0].id, before: previous.rows[0], after: result.rows[0]
    });
    return result.rows[0];
  });
  if (!application) return res.status(404).json({ error: 'Candidatura interna não encontrada.' });
  res.json({ application });
}));

router.get('/jobs/applications/:applicationId/resume', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  if (!validId(req.params.applicationId)) return res.status(404).end();
  const resume = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(
      'SELECT storage_key, original_filename, mime_type FROM impacta.get_job_application_resume($1)',
      [req.params.applicationId]
    );
    return result.rows[0] || null;
  });
  if (!resume || resume.mime_type !== 'application/pdf') return res.status(404).end();
  const root = mediaStorageRoot();
  const file = path.resolve(root, resume.storage_key);
  const relative = path.relative(root, file);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return res.status(404).end();
  res.set('Cache-Control', 'private, no-store');
  res.download(file, path.basename(resume.original_filename || 'curriculo.pdf'));
}));

router.get('/jobs/admin/reports', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  const pagination = adminPagination(req);
  const reports = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(
      `SELECT COUNT(*) OVER()::int AS "__total",
              r.id, r.job_id AS "jobId", r.reporter_id AS "reporterId", r.reason,
              r.description, r.status, r.created_at AS "createdAt", j.title AS "jobTitle",
              j.employer_name AS "employerName"
         FROM impacta.job_reports r
         JOIN impacta.jobs j ON j.id = r.job_id
        WHERE r.status = 'pending'
        ORDER BY r.created_at DESC LIMIT $1 OFFSET $2`, [pagination.pageSize, pagination.offset]
    );
    return result.rows;
  });
  const page = adminPageResponse(reports, pagination);
  res.set('Cache-Control', 'private, no-store');
  res.json({ reports: page.rows, pagination: page.pagination });
}));

router.patch('/jobs/reports/:reportId', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  if (!validId(req.params.reportId)) return res.status(400).json({ error: 'Denúncia inválida.' });
  const status = cleanText(req.body?.status, 12);
  if (!['resolved', 'dismissed'].includes(status)) return res.status(400).json({ error: 'Escolhe uma decisão válida.' });
  const report = await database.withUserTransaction(req.user.id, async (client) => {
    const previous = await client.query(
      `SELECT id, status FROM impacta.job_reports WHERE id = $1 AND status = 'pending' FOR UPDATE`,
      [req.params.reportId]
    );
    if (!previous.rowCount) return null;
    const result = await client.query(
      `UPDATE impacta.job_reports SET status = $2, reviewed_at = NOW(), reviewed_by = $3
        WHERE id = $1 RETURNING id, status`,
      [req.params.reportId, status, req.user.id]
    );
    await writeAdminAudit(client, {
      actorUserId: req.user.id, action: 'job_report_reviewed', targetType: 'job_report',
      targetId: result.rows[0].id, before: previous.rows[0], after: result.rows[0]
    });
    return result.rows[0];
  });
  if (!report) return res.status(404).json({ error: 'Denúncia pendente não encontrada.' });
  res.json({ report });
}));

router.get('/jobs/my', requireUser, asyncRoute(async (req, res) => {
  const result = await database.withUserTransaction(req.user.id, async (client) => {
    const saved = await client.query(
      `SELECT ${jobSelectColumns()}, TRUE AS "isSaved",
              a.status AS "applicationStatus", a.application_method AS "appliedBy"
         FROM impacta.job_saved s JOIN impacta.jobs j ON j.id = s.job_id
         LEFT JOIN impacta.job_applications a ON a.job_id = j.id AND a.applicant_id = s.user_id AND a.application_method = 'internal'
        WHERE s.user_id = $1 ORDER BY s.saved_at DESC LIMIT 200`, [req.user.id]
    );
    const applications = await client.query(
      `SELECT a.id AS "applicationId", a.status AS "applicationStatus",
              a.application_method AS "applicationMethod", a.created_at AS "appliedAt",
              ${jobSelectColumns()}, (s.job_id IS NOT NULL) AS "isSaved"
         FROM impacta.job_applications a JOIN impacta.jobs j ON j.id = a.job_id
         LEFT JOIN impacta.job_saved s ON s.job_id = j.id AND s.user_id = a.applicant_id
        WHERE a.applicant_id = $1 AND a.application_method = 'internal' ORDER BY a.created_at DESC LIMIT 200`, [req.user.id]
    );
    return { saved: saved.rows, applications: applications.rows };
  });
  res.set('Cache-Control', 'private, no-store');
  res.json(result);
}));

router.get('/jobs', requireUser, asyncRoute(async (req, res) => {
  const q = cleanText(req.query.q, 120).replace(/[\\%_]/g, ' ').trim();
  const jobType = JOB_TYPES.has(String(req.query.type || '')) ? String(req.query.type) : null;
  const workMode = JOB_WORK_MODES.has(String(req.query.mode || '')) ? String(req.query.mode) : null;
  const province = cleanText(req.query.province, 120) || null;
  const requestedLimit = Number.parseInt(req.query.limit, 10);
  const limit = Number.isInteger(requestedLimit) ? Math.min(50, Math.max(1, requestedLimit)) : 24;
  const requestedOffset = Number.parseInt(req.query.offset, 10);
  const offset = Number.isInteger(requestedOffset) ? Math.min(20000, Math.max(0, requestedOffset)) : 0;
  const savedOnly = req.query.saved === 'true';
  const rows = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(
      `SELECT ${jobSelectColumns()}, (s.job_id IS NOT NULL) AS "isSaved",
              a.status AS "applicationStatus", a.application_method AS "appliedBy"
         FROM impacta.jobs j
         LEFT JOIN impacta.job_saved s ON s.job_id = j.id AND s.user_id = $1
         LEFT JOIN impacta.job_applications a ON a.job_id = j.id AND a.applicant_id = $1 AND a.application_method = 'internal'
        WHERE j.status = 'published'
          AND (j.application_deadline IS NULL OR j.application_deadline >= CURRENT_DATE)
          AND ($2::text IS NULL OR j.job_type = $2)
          AND ($3::text IS NULL OR j.work_mode = $3)
          AND ($4::text IS NULL OR j.province = $4)
          AND ($5::text IS NULL OR concat_ws(' ', j.title, j.employer_name, j.category, j.city, j.province, j.description) ILIKE '%' || $5 || '%')
          AND (NOT $6::boolean OR s.job_id IS NOT NULL)
        ORDER BY j.published_at DESC, j.id DESC LIMIT $7 OFFSET $8`,
      [req.user.id, jobType, workMode, province, q || null, savedOnly, limit + 1, offset]
    );
    return result.rows;
  });
  const hasMore = rows.length > limit;
  res.set('Cache-Control', 'private, no-store');
  res.json({ jobs: rows.slice(0, limit), hasMore, nextOffset: offset + Math.min(rows.length, limit) });
}));

router.get('/jobs/:jobId', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.jobId)) return res.status(404).json({ error: 'Vaga não encontrada.' });
  const job = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(
      `SELECT ${jobSelectColumns()}, (s.job_id IS NOT NULL) AS "isSaved",
              a.status AS "applicationStatus", a.application_method AS "appliedBy"
         FROM impacta.jobs j
         LEFT JOIN impacta.job_saved s ON s.job_id = j.id AND s.user_id = $2
         LEFT JOIN impacta.job_applications a ON a.job_id = j.id AND a.applicant_id = $2 AND a.application_method = 'internal'
        WHERE j.id = $1 AND j.status = 'published'
          AND (j.application_deadline IS NULL OR j.application_deadline >= CURRENT_DATE)`,
      [req.params.jobId, req.user.id]
    );
    return result.rows[0] || null;
  });
  if (!job) return res.status(404).json({ error: 'Vaga não encontrada ou já encerrada.' });
  res.set('Cache-Control', 'private, no-store');
  res.json({ job });
}));

router.post('/jobs/:jobId/save', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.jobId)) return res.status(404).json({ error: 'Vaga não encontrada.' });
  const result = await database.withUserTransaction(req.user.id, async (client) => {
    const job = await client.query(
      `SELECT id FROM impacta.jobs WHERE id = $1 AND status = 'published'
        AND (application_deadline IS NULL OR application_deadline >= CURRENT_DATE)`, [req.params.jobId]
    );
    if (!job.rowCount) return false;
    await client.query(
      'INSERT INTO impacta.job_saved (job_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [req.params.jobId, req.user.id]
    );
    return true;
  });
  if (!result) return res.status(404).json({ error: 'Vaga não encontrada.' });
  res.status(204).end();
}));

router.delete('/jobs/:jobId/save', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.jobId)) return res.status(404).end();
  await database.withUserTransaction(req.user.id, (client) => client.query(
    'DELETE FROM impacta.job_saved WHERE job_id = $1 AND user_id = $2', [req.params.jobId, req.user.id]
  ));
  res.status(204).end();
}));

router.post('/jobs/:jobId/applications', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.jobId)) return res.status(404).json({ error: 'Vaga não encontrada.' });
  const coverLetter = cleanText(req.body?.coverLetter, 4000) || null;
  const resumeMediaId = req.body?.resumeMediaId ? String(req.body.resumeMediaId) : null;
  if (resumeMediaId && !validId(resumeMediaId)) return res.status(400).json({ error: 'O CV anexado é inválido.' });
  if (req.body?.shareProfile !== true) return res.status(400).json({ error: 'Confirma que autorizas a partilha do teu perfil e dos dados desta candidatura.' });
  const emailResult = await authDatabase.query(
    'SELECT email FROM impacta.user_credentials WHERE user_id = $1 AND email_verified_at IS NOT NULL LIMIT 1',
    [req.user.id]
  );
  const candidateEmail = emailResult.rows[0]?.email;
  if (!candidateEmail) return res.status(403).json({ error: 'Confirma o email da tua conta antes de te candidatares.' });

  try {
    const application = await database.withUserTransaction(req.user.id, async (client) => {
      const job = await client.query(
        `SELECT id, application_method, employer_name FROM impacta.jobs WHERE id = $1 AND status = 'published'
          AND (application_deadline IS NULL OR application_deadline >= CURRENT_DATE)`,
        [req.params.jobId]
      );
      if (!job.rowCount) return { error: 'Esta vaga já não está disponível.', status: 404 };
      if (job.rows[0].application_method !== 'internal' || !jobRecruiterIsImpactaao(job.rows[0].employer_name)) {
        return { error: 'Esta vaga recebe candidaturas directamente no site ou email da entidade.', status: 409 };
      }
      const profile = await client.query(
        `SELECT u.display_name, u.academic_major, i.name AS institution_name
           FROM impacta.users u LEFT JOIN impacta.institutions i ON i.id = u.institution_id
          WHERE u.id = $1 AND u.status = 'active' AND u.deleted_at IS NULL`, [req.user.id]
      );
      if (!profile.rowCount) return { error: 'Completa e confirma o teu perfil antes de te candidatares.', status: 403 };
      if (resumeMediaId) {
        const resume = await client.query(
          `SELECT id FROM impacta.media_assets
            WHERE id = $1 AND uploaded_by = $2 AND status = 'ready'
              AND access_scope = 'private' AND requested_scope = 'private'
              AND mime_type = 'application/pdf' AND size_bytes <= 5242880`, [resumeMediaId, req.user.id]
        );
        if (!resume.rowCount) return { error: 'O CV ainda não está pronto, não é PDF ou não pertence à tua conta.' , status: 400 };
      }
      const person = profile.rows[0];
      const inserted = await client.query(
        `INSERT INTO impacta.job_applications
           (job_id, applicant_id, application_method, candidate_name, candidate_email,
            candidate_major, candidate_institution, cover_letter, resume_media_id)
         VALUES ($1, $2, 'internal', $3, $4, $5, $6, $7, $8)
         RETURNING id, status, created_at AS "createdAt"`,
        [req.params.jobId, req.user.id, person.display_name, candidateEmail,
          person.academic_major, person.institution_name, coverLetter, resumeMediaId]
      );
      return { application: inserted.rows[0] };
    });
    if (application.error) return res.status(application.status).json({ error: application.error });
    res.status(201).json(application);
  } catch (error) {
    if (error.code === '23505' && error.constraint === 'uq_job_applications_job_applicant') {
      return res.status(409).json({ error: 'Já existe uma candidatura tua para esta vaga.' });
    }
    throw error;
  }
}));

router.post('/jobs/applications/:applicationId/withdraw', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.applicationId)) return res.status(404).json({ error: 'Candidatura não encontrada.' });
  const result = await database.withUserTransaction(req.user.id, async (client) => {
    const updated = await client.query(
      `UPDATE impacta.job_applications SET status = 'withdrawn'
        WHERE id = $1 AND applicant_id = $2 AND status IN ('applied', 'under_review')
        RETURNING id, status`, [req.params.applicationId, req.user.id]
    );
    return updated.rows[0] || null;
  });
  if (!result) return res.status(409).json({ error: 'Esta candidatura já avançou ou foi retirada.' });
  res.json({ application: result });
}));

router.post('/jobs/:jobId/report', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.jobId)) return res.status(404).json({ error: 'Vaga não encontrada.' });
  const reason = cleanText(req.body?.reason, 24);
  const description = cleanText(req.body?.description, 2000) || null;
  if (!JOB_REPORT_REASONS.has(reason)) return res.status(400).json({ error: 'Escolhe um motivo válido para a denúncia.' });
  try {
    const report = await database.withUserTransaction(req.user.id, async (client) => {
      const result = await client.query(
        `INSERT INTO impacta.job_reports (job_id, reporter_id, reason, description)
         SELECT j.id, $2, $3, $4 FROM impacta.jobs j WHERE j.id = $1 AND j.status = 'published'
         RETURNING id, status, created_at AS "createdAt"`,
        [req.params.jobId, req.user.id, reason, description]
      );
      return result.rows[0] || null;
    });
    if (!report) return res.status(404).json({ error: 'Vaga não encontrada.' });
    res.status(201).json({ report });
  } catch (error) {
    if (error.code === '23505' && error.constraint === 'uq_job_reports_reporter_job') {
      return res.status(409).json({ error: 'Já enviaste uma denúncia para esta vaga.' });
    }
    throw error;
  }
}));

router.use((error, _req, res, _next) => {
  if (Number.isInteger(error.statusCode) && error.statusCode >= 400 && error.statusCode < 600) {
    return res.status(error.statusCode).json({ error: error.message });
  }
  const known = new Set(['23503', '23505', '23514', '42501', '22P02']);
  if (error.code === '42P17') {
    console.error('[Impacta API]', error.code, error.message);
    return res.status(503).json({ error: 'As regras de segurança dos anexos precisam de uma atualização. Reinicia a API depois de aplicar as migrações.' });
  }
  if (known.has(error.code)) {
    const status = error.code === '42501' ? 403 : error.code === '22P02' ? 400 : 409;
    return res.status(status).json({ error: status === 403 ? 'Não tens autorização para esta acção.' : 'A acção não foi aceite pela base de dados.' });
  }
  console.error('[Impacta API]', error.code || 'ERROR', error.message);
  return res.status(500).json({ error: 'Não foi possível concluir o pedido.' });
});

async function changeOwnedTextRecord(table, recordId, userId, content, remove = false) {
  return database.withUserTransaction(userId, async (client) => {
    const sql = remove
      ? `UPDATE impacta.${table}
            SET deleted_at = NOW()
          WHERE id = $1 AND author_id = $2 AND deleted_at IS NULL
          RETURNING id`
      : `UPDATE impacta.${table}
            SET content = $3
          WHERE id = $1 AND author_id = $2 AND deleted_at IS NULL
          RETURNING id, content`;
    const values = remove ? [recordId, userId] : [recordId, userId, content];
    const result = await client.query(sql, values);
    return result.rows[0] || null;
  });
}

router.patch('/posts/:postId/manage', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.postId)) return res.status(400).json({ error: 'Publicação inválida.' });
  const content = typeof req.body?.content === 'string' ? req.body.content.trim() : null;
  if (content === null || content.length > 10000) return res.status(400).json({ error: 'O texto deve ter até 10 000 caracteres.' });
  const post = await database.withUserTransaction(req.user.id, async (client) => {
    const current = await client.query(
      `SELECT p.id,
              EXISTS (SELECT 1 FROM impacta.post_media media WHERE media.post_id = p.id) AS has_media
         FROM impacta.posts p
        WHERE p.id = $1 AND p.author_id = $2 AND p.deleted_at IS NULL
        FOR UPDATE`, [req.params.postId, req.user.id]
    );
    if (!current.rowCount) return null;
    if (!content && !current.rows[0].has_media) {
      const error = new Error('A publicação precisa de texto ou de um anexo.');
      error.statusCode = 400;
      throw error;
    }
    const updated = await client.query(
      `UPDATE impacta.posts SET content = NULLIF($3, '')
        WHERE id = $1 AND author_id = $2 AND deleted_at IS NULL
        RETURNING id, content`, [req.params.postId, req.user.id, content]
    );
    const tags = [...new Set(((content || '').match(/#([\p{L}\p{N}_]{1,64})/gu) || []).map((value) => value.slice(1).toLowerCase()))];
    await client.query('DELETE FROM impacta.post_hashtags WHERE post_id = $1', [req.params.postId]);
    for (const tag of tags) {
      const inserted = await client.query(
        'INSERT INTO impacta.hashtags (tag) VALUES ($1) ON CONFLICT (tag) DO NOTHING RETURNING id', [tag]
      );
      const hashtagId = inserted.rows[0]?.id || (await client.query(
        'SELECT id FROM impacta.hashtags WHERE tag = $1', [tag]
      )).rows[0]?.id;
      if (hashtagId) await client.query(
        'INSERT INTO impacta.post_hashtags (post_id, hashtag_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [req.params.postId, hashtagId]
      );
    }
    return { ...updated.rows[0], hashtags: tags.map((tag) => `#${tag}`) };
  });
  if (!post) return res.status(404).json({ error: 'Publicação não encontrada ou não te pertence.' });
  res.json({ post: { ...post, edited: true } });
}));

router.delete('/posts/:postId/manage', requireUser, asyncRoute(async (req, res) => {
  if (!validId(req.params.postId)) return res.status(400).json({ error: 'Publicação inválida.' });
  const post = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(
      `UPDATE impacta.posts SET status = 'deleted'
        WHERE id = $1 AND author_id = $2 AND deleted_at IS NULL
        RETURNING id`, [req.params.postId, req.user.id]
    );
    return result.rows[0] || null;
  });
  if (!post) return res.status(404).json({ error: 'Publicação não encontrada ou não te pertence.' });
  res.json({ deleted: true, id: post.id });
}));

router.patch('/comments/:commentId/manage', requireUser, asyncRoute(async (req, res) => {
  const content = typeof req.body?.content === 'string' ? req.body.content.trim() : null;
  if (content === null || content.length > 1000) return res.status(400).json({ error: 'O comentário deve ter até 1 000 caracteres.' });
  const comment = await changeOwnedTextRecord('comments', req.params.commentId, req.user.id, content);
  if (!comment) return res.status(404).json({ error: 'Comentário não encontrado ou não te pertence.' });
  res.json({ comment: { id: comment.id, content: comment.content, edited: true } });
}));

router.delete('/comments/:commentId/manage', requireUser, asyncRoute(async (req, res) => {
  const comment = await changeOwnedTextRecord('comments', req.params.commentId, req.user.id, '', true);
  if (!comment) return res.status(404).json({ error: 'Comentário não encontrado ou não te pertence.' });
  res.json({ deleted: true, id: comment.id });
}));

router.get('/profile/:userId/identity', requireUser, asyncRoute(async (req, res) => {
  const profileId = req.params.userId === 'me' ? req.user.id : req.params.userId;
  const profile = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(
      `SELECT id, handle, display_name, identity_label
         FROM impacta.users
        WHERE id = $1 AND impacta.can_view_active_profile(id)
        LIMIT 1`,
      [profileId]
    );
    return result.rows[0] || null;
  });
  if (!profile) return res.status(404).json({ error: 'Perfil não encontrado.' });
  const isFounder = String(profile.handle || '').replace(/^@/, '').toLocaleLowerCase('pt') === 'abel.dengue';
  const storedLabel = String(profile.identity_label || '').trim();
  const identityLabel = isFounder
    ? 'Fundador do Impactaao'
    : (/^Fundador do Impacta(?:ao)?$/i.test(storedLabel) ? '' : storedLabel);
  res.json({ userId: profile.id, identityLabel, isFounder });
}));

router.patch('/profile/me/identity', requireUser, asyncRoute(async (req, res) => {
  const identityLabel = typeof req.body?.identityLabel === 'string' ? req.body.identityLabel.trim() : '';
  if (identityLabel.length > 80) return res.status(400).json({ error: 'A identificação pode ter no máximo 80 caracteres.' });
  const profile = await database.withUserTransaction(req.user.id, async (client) => {
    const result = await client.query(
      `UPDATE impacta.users
          SET identity_label = CASE
            WHEN lower(btrim(regexp_replace(handle::text, '^@', ''))) = 'abel.dengue' THEN 'Fundador do Impactaao'
            WHEN lower(btrim($2)) IN ('fundador do impacta', 'fundador do impactaao') THEN NULL
            ELSE NULLIF($2, '')
          END
        WHERE id = $1 AND impacta.can_view_active_profile(id)
        RETURNING identity_label`,
      [req.user.id, identityLabel || null]
    );
    return result.rows[0] || null;
  });
  if (!profile) return res.status(404).json({ error: 'Perfil não encontrado.' });
  res.json({ identityLabel: profile.identity_label });
}));

// Processa pedidos de eliminação depois do período de recuperação de 30 dias.
async function runAccountDeletionSweep(trigger) {
  try {
    const result = await database.query('SELECT impacta.finalize_due_account_deletions_v2() AS finalized_count');
    const finalizedCount = Number(result.rows?.[0]?.finalized_count || 0);
    if (finalizedCount > 0) {
      console.info(`[Impacta API] ${finalizedCount} conta(s) eliminada(s) após o prazo de recuperação.`);
    }
  } catch (error) {
    console.error(
      `[Impacta API] Falha no processador de eliminação agendada (${trigger}):`,
      error.code || error.name || 'ERROR',
      error.message
    );
  }
}

const accountDeletionSweep = setInterval(() => {
  void runAccountDeletionSweep('execução horária');
}, 60 * 60 * 1000);
accountDeletionSweep.unref?.();
void runAccountDeletionSweep('arranque da API');

module.exports = router;


