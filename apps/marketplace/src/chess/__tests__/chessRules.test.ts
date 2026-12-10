import { describe, expect, it } from "vitest";
import { Chess, type Square } from "chess.js";

/**
 * Mimics MAX-CHESS click-to-move validation: only legal destinations from the
 * selected square are applied. Promotion defaults to queen, as in the UI.
 */
function tryUiMove(
  game: Chess,
  from: Square,
  to: Square,
  promotion?: "q" | "r" | "b" | "n",
): boolean {
  const legalTargets = game.moves({ square: from, verbose: true });
  const matching = legalTargets.find(
    (move) => move.to === to && (!move.promotion || move.promotion === (promotion ?? "q")),
  );

  if (!matching) return false;

  game.move({
    from,
    to,
    ...(matching.promotion ? { promotion: promotion ?? "q" } : {}),
  });
  return true;
}

describe("MAX-CHESS move validation and special rules", () => {
  describe("baseline legality and check constraints", () => {
    it("allows standard opening moves and rejects illegal moves", () => {
      const game = new Chess();

      expect(tryUiMove(game, "e2", "e4")).toBe(true);
      expect(game.turn()).toBe("b");
      expect(tryUiMove(game, "d2", "d4")).toBe(false);
      expect(tryUiMove(game, "e7", "e4")).toBe(false);
      expect(tryUiMove(game, "g8", "g6")).toBe(false);
    });

    it("rejects moving an absolutely pinned piece off the pin line", () => {
      const game = new Chess("4r1k1/8/8/8/8/8/4N3/4K3 w - - 0 1");

      expect(tryUiMove(game, "e2", "c3")).toBe(false);
      expect(tryUiMove(game, "e2", "g3")).toBe(false);
      expect(tryUiMove(game, "e1", "f1")).toBe(true);
    });

    it("requires the checked side to evade check", () => {
      const fen = "4r1k1/8/8/8/8/2B5/8/4K3 w - - 0 1";
      const nonEvading = new Chess(fen);
      expect(tryUiMove(nonEvading, "c3", "a1")).toBe(false);

      const blocking = new Chess(fen);
      expect(tryUiMove(blocking, "c3", "e5")).toBe(true);
      expect(blocking.inCheck()).toBe(false);
    });
  });

  describe("castling", () => {
    it("allows kingside and queenside castling when paths are clear and safe", () => {
      const game = new Chess("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");

      expect(tryUiMove(game, "e1", "g1")).toBe(true);
      expect(game.get("g1")?.type).toBe("k");
      expect(game.get("f1")?.type).toBe("r");

      expect(tryUiMove(game, "e8", "c8")).toBe(true);
      expect(game.get("c8")?.type).toBe("k");
      expect(game.get("d8")?.type).toBe("r");
    });

    it("rejects castling out of check, through check, or into check", () => {
      const outOfCheck = new Chess("4r1k1/8/8/8/8/8/8/R3K2R w KQ - 0 1");
      expect(tryUiMove(outOfCheck, "e1", "g1")).toBe(false);
      expect(tryUiMove(outOfCheck, "e1", "c1")).toBe(false);

      const throughCheck = new Chess("5rk1/8/8/8/8/8/8/R3K2R w KQ - 0 1");
      expect(tryUiMove(throughCheck, "e1", "g1")).toBe(false);
      expect(tryUiMove(throughCheck, "e1", "c1")).toBe(true);

      const intoCheck = new Chess("6rk/8/8/8/8/8/8/R3K2R w KQ - 0 1");
      expect(tryUiMove(intoCheck, "e1", "g1")).toBe(false);
    });

    it("permanently revokes castling rights after a rook moves and returns", () => {
      const game = new Chess("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");

      expect(tryUiMove(game, "h1", "h2")).toBe(true);
      expect(tryUiMove(game, "a8", "a7")).toBe(true);
      expect(tryUiMove(game, "h2", "h1")).toBe(true);
      expect(tryUiMove(game, "a7", "a8")).toBe(true);
      expect(tryUiMove(game, "e1", "g1")).toBe(false);
    });
  });

  describe("en passant", () => {
    it("allows a valid en-passant capture and removes the captured pawn", () => {
      const game = new Chess("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2");

      expect(tryUiMove(game, "e5", "d6")).toBe(true);
      expect(game.get("d6")?.type).toBe("p");
      expect(game.get("d5")).toBeUndefined();
    });

    it("rejects en passant when it exposes the moving king to check", () => {
      const game = new Chess("4r1k1/8/8/3pP3/8/8/8/4K3 w - d6 0 2");

      expect(tryUiMove(game, "e5", "d6")).toBe(false);
    });
  });

  describe("promotion", () => {
    it("defaults promotion to a queen, matching the MAX-CHESS UI", () => {
      const game = new Chess("4k3/P7/8/8/8/8/8/4K3 w - - 0 1");

      expect(tryUiMove(game, "a7", "a8")).toBe(true);
      expect(game.get("a8")).toEqual({ color: "w", type: "q" });
    });

    it("supports an explicitly selected underpromotion", () => {
      const game = new Chess("4k3/P7/8/8/8/8/8/4K3 w - - 0 1");

      expect(tryUiMove(game, "a7", "a8", "n")).toBe(true);
      expect(game.get("a8")).toEqual({ color: "w", type: "n" });
    });
  });

  describe("draw conditions and game endings", () => {
    it("recognizes threefold repetition", () => {
      const game = new Chess();
      const cycle: [Square, Square][] = [
        ["g1", "f3"], ["g8", "f6"], ["f3", "g1"], ["f6", "g8"],
        ["g1", "f3"], ["g8", "f6"], ["f3", "g1"], ["f6", "g8"],
      ];

      for (const [from, to] of cycle) expect(tryUiMove(game, from, to)).toBe(true);
      expect(game.isThreefoldRepetition()).toBe(true);
      expect(game.isDraw()).toBe(true);
    });

    it("recognizes the 50-move rule from the halfmove clock", () => {
      const game = new Chess("4k3/8/8/8/8/8/8/R3K3 w - - 100 51");

      expect(game.isDraw()).toBe(true);
    });

    it("recognizes insufficient material", () => {
      const game = new Chess("4k3/8/8/8/8/8/8/4K3 w - - 0 1");

      expect(game.isInsufficientMaterial()).toBe(true);
      expect(game.isDraw()).toBe(true);
    });

    it("recognizes stalemate", () => {
      const game = new Chess("7k/5K2/6Q1/8/8/8/8/8 b - - 0 1");

      expect(game.isStalemate()).toBe(true);
      expect(game.isDraw()).toBe(true);
    });

    it("recognizes checkmate", () => {
      const game = new Chess();
      const foolsMate: [Square, Square][] = [
        ["f2", "f3"], ["e7", "e5"], ["g2", "g4"], ["d8", "h4"],
      ];

      for (const [from, to] of foolsMate) expect(tryUiMove(game, from, to)).toBe(true);
      expect(game.isCheckmate()).toBe(true);
      expect(game.isDraw()).toBe(false);
    });
  });

  describe("FEN and PGN round-tripping", () => {
    it("round-trips the current position through FEN", () => {
      const game = new Chess();
      const moves: [Square, Square][] = [
        ["e2", "e4"], ["e7", "e5"], ["g1", "f3"], ["b8", "c6"],
        ["f1", "b5"], ["a7", "a6"],
      ];

      for (const [from, to] of moves) expect(tryUiMove(game, from, to)).toBe(true);
      const restored = new Chess(game.fen());
      expect(restored.fen()).toBe(game.fen());
      expect(restored.history()).toEqual([]);
    });

    it("round-trips move history through PGN", () => {
      const game = new Chess();
      const moves: [Square, Square][] = [
        ["e2", "e4"], ["e7", "e5"], ["g1", "f3"], ["b8", "c6"],
        ["f1", "b5"], ["a7", "a6"],
      ];

      for (const [from, to] of moves) expect(tryUiMove(game, from, to)).toBe(true);
      const restored = new Chess();
      restored.loadPgn(game.pgn());

      expect(restored.fen()).toBe(game.fen());
      expect(restored.history()).toEqual(game.history());
    });
  });
});
