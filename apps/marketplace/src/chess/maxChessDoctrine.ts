import { Chess, type Color, type PieceSymbol, type Square } from "chess.js";

export interface SquarePressure {
  square: Square;
  whitePressure: number;
  blackPressure: number;
  /** Positive means greater weighted White control; negative means greater Black control. */
  netPressure: number;
  isFracturePoint: boolean;
}

export interface DoctrineTelemetry {
  pressureScore: number;
  knightSuffocation: { white: number; black: number };
  /** Enemy attacks on the adjacent squares around each king; higher means more danger to that king. */
  kingRingDanger: { white: number; black: number };
  /** @deprecated Use kingRingDanger. Retained for compatibility with the earlier pressure helper. */
  kingRingTension: { white: number; black: number };
  /** Signed heuristic score for directly opposed pawns, counted once per pair. */
  anchorScore: number;
  fractureSquares: Square[];
  squareMap: SquarePressure[];
}

const FILES = "abcdefgh" as const;
const RANKS = "12345678" as const;
const ALL_SQUARES: Square[] = [...FILES].flatMap((file) =>
  [...RANKS].map((rank) => `${file}${rank}` as Square),
);

const PIECE_PRESSURE_WEIGHT: Record<PieceSymbol, number> = {
  p: 1.4,
  n: 1.1,
  b: 1.1,
  r: 0.9,
  q: 0.7,
  k: 0.5,
};

const KNIGHT_OFFSETS: readonly [number, number][] = [
  [-2, -1], [-2, 1], [-1, -2], [-1, 2],
  [1, -2], [1, 2], [2, -1], [2, 1],
];

function getKingSquare(game: Chess, color: Color): Square | null {
  for (const row of game.board()) {
    for (const piece of row) {
      if (piece?.type === "k" && piece.color === color) return piece.square;
    }
  }
  return null;
}

function getAdjacentSquares(square: Square): Square[] {
  const fileIndex = FILES.indexOf(square[0] as (typeof FILES)[number]);
  const rankIndex = RANKS.indexOf(square[1] as (typeof RANKS)[number]);
  const neighbors: Square[] = [];

  for (let fileDelta = -1; fileDelta <= 1; fileDelta++) {
    for (let rankDelta = -1; rankDelta <= 1; rankDelta++) {
      if (fileDelta === 0 && rankDelta === 0) continue;
      const file = FILES[fileIndex + fileDelta];
      const rank = RANKS[rankIndex + rankDelta];
      if (file && rank) neighbors.push(`${file}${rank}` as Square);
    }
  }
  return neighbors;
}

/** Counts geometrically available knight destinations, not fully legal moves. */
function countKnightEscapeSquares(game: Chess, square: Square, color: Color): number {
  const fileIndex = FILES.indexOf(square[0] as (typeof FILES)[number]);
  const rankIndex = RANKS.indexOf(square[1] as (typeof RANKS)[number]);
  let count = 0;

  for (const [fileDelta, rankDelta] of KNIGHT_OFFSETS) {
    const file = FILES[fileIndex + fileDelta];
    const rank = RANKS[rankIndex + rankDelta];
    if (!file || !rank) continue;
    const occupant = game.get(`${file}${rank}` as Square);
    if (!occupant || occupant.color !== color) count++;
  }
  return count;
}

/**
 * Computes descriptive heuristic telemetry for a FEN position using chess.js
 * 1.x attack maps. The weights and derived metrics are experimental; they are
 * not calibrated engine evaluations, win probabilities, or player assessments.
 * Invalid FEN strings are rejected by chess.js.
 */
export function evaluateDoctrineTelemetry(fen: string): DoctrineTelemetry {
  const game = new Chess(fen);
  const squareMap: SquarePressure[] = [];
  const fractureSquares: Square[] = [];
  let pressureScore = 0;
  let knightSuffocationWhite = 0;
  let knightSuffocationBlack = 0;

  for (const square of ALL_SQUARES) {
    const whiteAttackers = game.attackers(square, "w");
    const blackAttackers = game.attackers(square, "b");
    const weightedPressure = (attackers: Square[]) => attackers.reduce((sum, from) => {
      const piece = game.get(from);
      return sum + (piece ? PIECE_PRESSURE_WEIGHT[piece.type] : 1);
    }, 0);

    const whitePressure = weightedPressure(whiteAttackers);
    const blackPressure = weightedPressure(blackAttackers);
    const netPressure = Number((whitePressure - blackPressure).toFixed(2));
    const isFracturePoint = whiteAttackers.length >= 2 &&
      blackAttackers.length >= 2 && Math.abs(netPressure) >= 0.8;

    if (isFracturePoint) fractureSquares.push(square);
    pressureScore += netPressure;

    const occupant = game.get(square);
    if (occupant?.type === "n" && countKnightEscapeSquares(game, square, occupant.color) <= 2) {
      if (occupant.color === "w") knightSuffocationWhite++;
      else knightSuffocationBlack++;
    }

    squareMap.push({ square, whitePressure, blackPressure, netPressure, isFracturePoint });
  }

  const whiteKing = getKingSquare(game, "w");
  const blackKing = getKingSquare(game, "b");
  // Danger is enemy control of squares adjacent to the king, not attacks by its own side.
  const whiteKingRingDanger = whiteKing
    ? getAdjacentSquares(whiteKing).reduce((sum, square) => sum + game.attackers(square, "b").length, 0)
    : 0;
  const blackKingRingDanger = blackKing
    ? getAdjacentSquares(blackKing).reduce((sum, square) => sum + game.attackers(square, "w").length, 0)
    : 0;

  // Count each opposed, directly blocked pawn pair once, from the trailing pawn's perspective.
  let anchorScore = 0;
  for (const square of ALL_SQUARES) {
    const piece = game.get(square);
    if (piece?.type !== "p") continue;
    const rank = Number(square[1]);
    const forwardRank = piece.color === "w" ? rank + 1 : rank - 1;
    if (forwardRank < 1 || forwardRank > 8) continue;
    const blocker = game.get(`${square[0]}${forwardRank}` as Square);
    if (blocker?.type === "p" && blocker.color !== piece.color && piece.color === "w") {
      anchorScore += 0.35;
    } else if (blocker?.type === "p" && blocker.color !== piece.color && piece.color === "b") {
      // Black trails a white pawn when the white pawn is one rank ahead.
      // That pair is already counted from White's square, so do not count it twice.
      continue;
    }
  }

  const kingRingDanger = { white: whiteKingRingDanger, black: blackKingRingDanger };
  return {
    pressureScore: Number(pressureScore.toFixed(2)),
    knightSuffocation: { white: knightSuffocationWhite, black: knightSuffocationBlack },
    kingRingDanger,
    kingRingTension: kingRingDanger,
    anchorScore: Number(anchorScore.toFixed(2)),
    fractureSquares,
    squareMap,
  };
}

/**
 * Three illustrative opening lines for exploration, not guaranteed traps or
 * recommended continuations. Each line is parsed by chess.js in the tests.
 */
export interface OpeningScaffold {
  id: "asymmetric-scythe" | "fractured-lattice" | "counter-pocket-web";
  name: string;
  targetMove: "1. e4" | "1. d4" | "1. c4";
  pgn: string;
  pressurePockets: Square[];
  trapSummary: string;
}

export const OPENING_CHAOS_SCAFFOLDS: readonly OpeningScaffold[] = [
  {
    id: "asymmetric-scythe",
    name: "The Asymmetric Scythe",
    targetMove: "1. e4",
    pgn: "1. e4 g6 2. d4 Bg7 3. Nc3 c5",
    pressurePockets: ["d4", "e5", "f4"],
    trapSummary: "An asymmetric central setup with pressure around d4; this line is illustrative, not a forced trap.",
  },
  {
    id: "fractured-lattice",
    name: "The Fractured Lattice",
    targetMove: "1. d4",
    pgn: "1. d4 Nf6 2. c4 g6 3. Nc3 Bg7 4. e4 d6",
    pressurePockets: ["e4", "c4", "e5"],
    trapSummary: "A King's Indian structure that delays ...d5; it does not guarantee a tactical fracture.",
  },
  {
    id: "counter-pocket-web",
    name: "The Counter-Pocket Web",
    targetMove: "1. c4",
    pgn: "1. c4 e5 2. Nc3 Nf6 3. Nf3 Nc6",
    pressurePockets: ["d4", "e5", "b4"],
    trapSummary: "A reversed-Sicilian structure with central tension; the listed pockets are exploratory focus squares.",
  },
];

const MATERIAL: Record<PieceSymbol, number> = {
  p: 100,
  n: 315,
  b: 330,
  r: 500,
  q: 900,
  k: 0,
};

// Experimental positional coefficients; retain as named constants for later calibration.
const DOCTRINE_WEIGHTS = {
  pressure: 14,
  knightSuffocation: 35,
  kingRingDanger: 18,
  pawnAnchor: 25,
} as const;
const MAX_SEARCH_DEPTH = 3;

function scoreNode(node: Chess): number {
  if (node.isCheckmate()) return node.turn() === "w" ? -99_999 : 99_999;
  if (node.isDraw()) return 0;

  let material = 0;
  for (const row of node.board()) {
    for (const piece of row) {
      if (!piece) continue;
      material += piece.color === "w" ? MATERIAL[piece.type] : -MATERIAL[piece.type];
    }
  }

  const telemetry = evaluateDoctrineTelemetry(node.fen());
  return material +
    telemetry.pressureScore * DOCTRINE_WEIGHTS.pressure +
    (telemetry.knightSuffocation.black - telemetry.knightSuffocation.white) * DOCTRINE_WEIGHTS.knightSuffocation +
    (telemetry.kingRingDanger.black - telemetry.kingRingDanger.white) * DOCTRINE_WEIGHTS.kingRingDanger +
    telemetry.anchorScore * DOCTRINE_WEIGHTS.pawnAnchor;
}

function alphaBeta(node: Chess, depth: number, alpha: number, beta: number): number {
  if (depth === 0 || node.isGameOver()) return scoreNode(node);

  const maximizing = node.turn() === "w";
  let value = maximizing ? -Infinity : Infinity;
  for (const san of node.moves()) {
    node.move(san);
    let childValue: number;
    try {
      childValue = alphaBeta(node, depth - 1, alpha, beta);
    } finally {
      node.undo();
    }

    if (maximizing) {
      value = Math.max(value, childValue);
      alpha = Math.max(alpha, value);
    } else {
      value = Math.min(value, childValue);
      beta = Math.min(beta, value);
    }
    if (alpha >= beta) break;
  }
  return value;
}

/**
 * Returns a legal SAN move selected by a shallow minimax heuristic. This is a
 * deterministic demo selector, not a chess engine or strength/win-probability estimate.
 * Search depth is deliberately capped to keep browser execution bounded.
 */
export function selectDoctrineMove(fen: string, depth = 2): string | null {
  if (!Number.isInteger(depth) || depth < 1 || depth > MAX_SEARCH_DEPTH) {
    throw new RangeError(`Search depth must be an integer from 1 to ${MAX_SEARCH_DEPTH}.`);
  }

  const game = new Chess(fen);
  const moves = game.moves();
  if (moves.length === 0) return null;

  const maximizing = game.turn() === "w";
  let bestSan: string | null = null;
  let bestValue = maximizing ? -Infinity : Infinity;
  for (const san of moves) {
    game.move(san);
    let value: number;
    try {
      value = alphaBeta(game, depth - 1, -Infinity, Infinity);
    } finally {
      game.undo();
    }

    if (bestSan === null || (maximizing ? value > bestValue : value < bestValue)) {
      bestValue = value;
      bestSan = san;
    }
  }
  return bestSan;
}
