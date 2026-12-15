'use strict';

const crypto = require('node:crypto');

const PUZZLE_GAME_TYPES = new Set(['sumbreak', 'zip', 'patches', 'sudoku', 'tango', 'queens']);
const TITLES = Object.freeze({
  sumbreak: 'Sumbreak', zip: 'Zip', patches: 'Patches',
  sudoku: 'Mini Sudoku', tango: 'Tango', queens: 'Queens'
});
const LAUNCH_DATES = Object.freeze({
  sumbreak: '2026-11-18', zip: '2025-03-18', patches: '2026-03-18',
  sudoku: '2025-08-12', tango: '2024-10-08', queens: '2024-05-01'
});

function dailySeed(gameDate, type) {
  return Number.parseInt(crypto.createHash('sha256').update(`${gameDate}:${type}`).digest('hex').slice(0, 8), 16) >>> 0;
}

function transformIndex(index, size, variant) {
  let row = Math.floor(index / size);
  let column = index % size;
  if (variant >= 4) column = size - 1 - column;
  for (let turn = 0; turn < (variant % 4); turn += 1) [row, column] = [column, size - 1 - row];
  return row * size + column;
}

function transformBoard(values, size, variant) {
  const result = Array(values.length);
  values.forEach((value, index) => { result[transformIndex(index, size, variant)] = value; });
  return result;
}

function buildPuzzleChallenge(type, gameDate) {
  const seed = dailySeed(gameDate, type);
  const dateIndex = Math.floor(Date.parse(`${gameDate}T00:00:00Z`) / 86400000);
  const variant = ((dateIndex % 8) + 8) % 8;
  const base = {
    sumbreak: {
      size: 2,
      initial: transformBoard([1 << (seed % 4), 1 << (seed % 4), 4 << (seed % 4), 2 << (seed % 4)], 2, variant),
      instructions: 'Junta números iguais que se tocam. O número de destino recebe a soma; deixa apenas uma peça.'
    },
    zip: (() => {
      const basePath = [0, 1, 2, 3, 7, 6, 5, 4, 8, 9, 10, 11, 15, 14, 13, 12];
      const path = basePath.map((cell) => transformIndex(cell, 4, variant));
      const checkpointSteps = [0, 4, 8, 12, 15];
      return {
        size: 4, checkpoints: checkpointSteps.map((step, index) => ({ cell: path[step], number: index + 1 })),
        instructions: 'Traça um caminho contínuo do 1 ao 5. Passa pelos números por ordem e visita cada casa uma vez.'
      };
    })(),
    patches: (() => {
      const anchors = [0, 2, 8, 10];
      return {
        size: 4,
        clues: anchors.map((cell, index) => ({ id: index, anchor: transformIndex(cell, 4, variant), area: 4 })),
        instructions: 'Preenche a grelha com peças rectangulares. Cada peça deve cobrir o número de casas indicado e conter uma pista.'
      };
    })(),
    sudoku: (() => {
      const solution = [
        1, 2, 3, 4, 5, 6, 4, 5, 6, 1, 2, 3,
        2, 3, 4, 5, 6, 1, 5, 6, 1, 2, 3, 4,
        3, 4, 5, 6, 1, 2, 6, 1, 2, 3, 4, 5
      ].map((value) => ((value + (seed % 6) - 1) % 6) + 1);
      const fixed = [0, 2, 5, 7, 9, 11, 12, 14, 16, 18, 20, 23, 24, 27, 29, 31, 33, 35];
      const shift = (seed >>> 5) % fixed.length;
      const givens = Array(36).fill(0);
      fixed.forEach((_value, offset) => {
        const index = fixed[(offset + shift) % fixed.length];
        givens[index] = solution[index];
      });
      return {
        size: 6, boxRows: 2, boxColumns: 3, givens,
        instructions: 'Completa o tabuleiro com os números de 1 a 6. Cada linha, coluna e caixa de 2 × 3 deve conter cada número uma vez.'
      };
    })(),
    tango: (() => {
      const rowA = [1, 1, 0, 0, 1, 0];
      const solution = Array.from({ length: 36 }, (_value, index) => rowA[index % 6] ^ (Math.floor(index / 6) % 2));
      const transformedSolution = transformBoard(solution, 6, variant);
      const givens = Array(36).fill(2);
      for (let index = 0; index < 36; index += 1) {
        const target = transformIndex(index, 6, variant);
        if (((index * 17 + (seed >>> 8)) % 5) < 2) givens[target] = transformedSolution[target];
      }
      const links = [[0, 1], [1, 2], [3, 4], [6, 12], [18, 24]].map(([left, right]) => {
        const a = transformIndex(left, 6, variant);
        const b = transformIndex(right, 6, variant);
        return { a, b, relation: transformedSolution[a] === transformedSolution[b] ? 'same' : 'different' };
      });
      return {
        size: 6, givens, links,
        instructions: 'Preenche cada casa com sol ou lua. Cada linha e coluna tem três de cada; não deixes três símbolos iguais seguidos.'
      };
    })(),
    queens: (() => {
      const baseRegions = Array.from({ length: 36 }, (_value, index) => Math.floor(Math.floor(index / 6) / 3) * 3 + Math.floor((index % 6) / 2));
      return {
        size: 6, regions: transformBoard(baseRegions, 6, variant),
        instructions: 'Coloca uma rainha em cada linha, coluna e região colorida. Duas rainhas não podem tocar-se, nem na diagonal.'
      };
    })()
  }[type];
  if (!base) return null;
  const edition = Math.max(1, Math.floor((Date.parse(`${gameDate}T00:00:00Z`) - Date.parse(`${LAUNCH_DATES[type]}T00:00:00Z`)) / 86400000) + 1);
  return {
    type, title: `${TITLES[type]} ${edition}`, subtitle: base.instructions,
    questions: [], puzzle: base
  };
}

function parsePuzzleState(answers) {
  if (!Array.isArray(answers) || answers.length !== 1 || typeof answers[0] !== 'string' || answers[0].length > 12000) return null;
  try {
    const state = JSON.parse(answers[0]);
    return state && typeof state === 'object' && !Array.isArray(state) ? state : null;
  } catch (_) {
    return null;
  }
}

function validIntegerArray(value, length, minimum, maximum) {
  return Array.isArray(value) && value.length === length && value.every((item) => Number.isInteger(item) && item >= minimum && item <= maximum);
}

function validPuzzleProgress(type, answers) {
  const state = parsePuzzleState(answers);
  if (!state) return false;
  if (type === 'sumbreak') {
    return Array.isArray(state.moves) && state.moves.length <= 32 && state.moves.every((move) =>
      Array.isArray(move) && move.length === 2 && move.every((cell) => Number.isInteger(cell) && cell >= 0 && cell < 4));
  }
  if (type === 'zip') {
    return Array.isArray(state.path) && state.path.length <= 16 && state.path.every((cell) => Number.isInteger(cell) && cell >= 0 && cell < 16);
  }
  if (type === 'patches') return validIntegerArray(state.assignment, 16, -1, 3);
  if (type === 'sudoku') return validIntegerArray(state.grid, 36, 0, 6);
  if (type === 'tango' || type === 'queens') return validIntegerArray(state.grid, 36, 0, 2);
  return false;
}

function isAdjacent(left, right, size) {
  return Math.abs(Math.floor(left / size) - Math.floor(right / size)) + Math.abs((left % size) - (right % size)) === 1;
}

function completePuzzle(type, puzzle, answers) {
  const state = parsePuzzleState(answers);
  if (!state || !validPuzzleProgress(type, answers)) return false;
  if (type === 'sumbreak') {
    const board = [...puzzle.initial];
    for (const [source, target] of state.moves) {
      if (source === target || !isAdjacent(source, target, 2) || !board[source] || !board[target] || board[source] !== board[target]) return false;
      board[target] += board[source];
      board[source] = 0;
    }
    return board.filter(Boolean).length === 1;
  }
  if (type === 'zip') {
    const path = state.path;
    if (path.length !== 16 || path[0] !== puzzle.checkpoints[0].cell || new Set(path).size !== 16) return false;
    if (!path.slice(1).every((cell, index) => isAdjacent(path[index], cell, 4))) return false;
    let previousStep = -1;
    for (const checkpoint of puzzle.checkpoints) {
      const step = path.indexOf(checkpoint.cell);
      if (step <= previousStep) return false;
      previousStep = step;
    }
    return true;
  }
  if (type === 'patches') {
    const assignment = state.assignment;
    if (assignment.some((region) => region < 0)) return false;
    return puzzle.clues.every((clue) => {
      const cells = assignment.flatMap((region, index) => region === clue.id ? [index] : []);
      if (cells.length !== clue.area || !cells.includes(clue.anchor)) return false;
      const rows = cells.map((cell) => Math.floor(cell / 4));
      const columns = cells.map((cell) => cell % 4);
      const height = Math.max(...rows) - Math.min(...rows) + 1;
      const width = Math.max(...columns) - Math.min(...columns) + 1;
      return height * width === clue.area && cells.length === height * width;
    });
  }
  if (type === 'sudoku') {
    const grid = state.grid;
    if (grid.some((value) => value === 0)) return false;
    for (let row = 0; row < 6; row += 1) {
      if (new Set(grid.slice(row * 6, row * 6 + 6)).size !== 6) return false;
      if (new Set(Array.from({ length: 6 }, (_value, column) => grid[column * 6 + row])).size !== 6) return false;
    }
    for (let row = 0; row < 6; row += 2) for (let column = 0; column < 6; column += 3) {
      const box = [];
      for (let dy = 0; dy < 2; dy += 1) for (let dx = 0; dx < 3; dx += 1) box.push(grid[(row + dy) * 6 + column + dx]);
      if (new Set(box).size !== 6) return false;
    }
    return grid.every((value, index) => !puzzle.givens[index] || puzzle.givens[index] === value);
  }
  if (type === 'tango') {
    const grid = state.grid;
    if (grid.some((value) => value > 1)) return false;
    for (let index = 0; index < 6; index += 1) {
      const row = grid.slice(index * 6, index * 6 + 6);
      const column = Array.from({ length: 6 }, (_value, rowIndex) => grid[rowIndex * 6 + index]);
      if (row.reduce((sum, value) => sum + value, 0) !== 3 || column.reduce((sum, value) => sum + value, 0) !== 3) return false;
      for (let start = 0; start < 4; start += 1) {
        if (row[start] === row[start + 1] && row[start] === row[start + 2]) return false;
        if (column[start] === column[start + 1] && column[start] === column[start + 2]) return false;
      }
    }
    if (grid.some((value, index) => puzzle.givens[index] !== 2 && puzzle.givens[index] !== value)) return false;
    return puzzle.links.every((link) => link.relation === 'same' ? grid[link.a] === grid[link.b] : grid[link.a] !== grid[link.b]);
  }
  if (type === 'queens') {
    const grid = state.grid;
    const queens = grid.flatMap((value, index) => value === 2 ? [index] : []);
    if (queens.length !== 6) return false;
    const rows = queens.map((cell) => Math.floor(cell / 6));
    const columns = queens.map((cell) => cell % 6);
    const regions = queens.map((cell) => puzzle.regions[cell]);
    if (new Set(rows).size !== 6 || new Set(columns).size !== 6 || new Set(regions).size !== 6) return false;
    return queens.every((cell, index) => queens.slice(index + 1).every((other) =>
      Math.abs(Math.floor(cell / 6) - Math.floor(other / 6)) > 1 || Math.abs((cell % 6) - (other % 6)) > 1));
  }
  return false;
}

module.exports = { PUZZLE_GAME_TYPES, buildPuzzleChallenge, validPuzzleProgress, completePuzzle };
