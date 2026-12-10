import { Chess, type Color, type PieceSymbol, type Square } from "chess.js";

export interface SquarePressure {
  square: Square;
  whitePressure: number;
  blackPressure: number;
  /** Positive means White has greater weighted control; negative means Black. */
  netPressure: number;
  isFracturePoint: boolean;
}

export interface DoctrineTelemetry {
  pressureScore: number;
  knightSuffocation: { white: number; black: number };
  /** Opposing attack pressure around each king's adjacent squares. */
  kingRingTension: { white: number; black: number };
  /** Signed count of directly blocked opposing pawn pairs. */
  anchorScore: number;
  squareMap: SquarePressure[];
}

const FILES = "abcdefgh" as const;
const RANKS = "12345678" as const;
const FILE_INDEX = new Map([...FILES].map((file, index) => [file, index]));
const RANK_INDEX = new Map([...RANKS].map((rank, index) => [rank, index]));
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
  const fileIndex = FILE_INDEX.get(square[0]);
  const rankIndex = RANK_INDEX.get(square[1]);
  if (fileIndex === undefined || rankIndex === undefined) return [];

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

function countKnightEscapeSquares(game: Chess, square: Square, color: Color): number {
  const fileIndex = FILE_INDEX.get(square[0]);
  const rankIndex = RANK_INDEX.get(square[1]);
  if (fileIndex === undefined || rankIndex === undefined) return 0;

  let count = 0;
  for (const [fileDelta, rankDelta] of KNIGHT_OFFSETS) {
    const file = FILES[fileIndex + fileDelta];
    const rank = RANKS[rankIndex + rankDelta];
    if (!file || !rank) continue;
    const target = game.get(`${file}${rank}` as Square);
    if (!target || target.color !== color) count++;
  }
  return count;
}

/**
 * Computes descriptive, heuristic pressure telemetry for a chess position.
 * These metrics are not engine evaluations, win probabilities, or validated
 * measures of player skill. Invalid FEN strings are rejected by chess.js.
 */
export function evaluateDoctrineTelemetry(fen: string): DoctrineTelemetry {
  const game = new Chess(fen);
  const squareMap: SquarePressure[] = [];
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
  // Tension is enemy control of the squares surrounding each king.
  const whiteKingRingPressure = whiteKing
    ? getAdjacentSquares(whiteKing).reduce((sum, square) => sum + game.attackers(square, "b").length, 0)
    : 0;
  const blackKingRingPressure = blackKing
    ? getAdjacentSquares(blackKing).reduce((sum, square) => sum + game.attackers(square, "w").length, 0)
    : 0;

  let anchorScore = 0;
  for (const square of ALL_SQUARES) {
    const piece = game.get(square);
    if (piece?.type !== "p") continue;
    const rank = Number(square[1]);
    const blockedRank = piece.color === "w" ? rank + 1 : rank - 1;
    if (blockedRank < 1 || blockedRank > 8) continue;
    const blocker = game.get(`${square[0]}${blockedRank}` as Square);
    if (blocker?.type === "p" && blocker.color !== piece.color) {
      anchorScore += piece.color === "w" ? 0.35 : -0.35;
    }
  }

  return {
    pressureScore: Number(pressureScore.toFixed(2)),
    knightSuffocation: { white: knightSuffocationWhite, black: knightSuffocationBlack },
    kingRingTension: { white: whiteKingRingPressure, black: blackKingRingPressure },
    anchorScore: Number(anchorScore.toFixed(2)),
    squareMap,
  };
}
