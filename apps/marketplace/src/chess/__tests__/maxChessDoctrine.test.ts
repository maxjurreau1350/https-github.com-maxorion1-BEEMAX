import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import {
  OPENING_CHAOS_SCAFFOLDS,
  evaluateDoctrineTelemetry,
  selectDoctrineMove,
} from "../maxChessDoctrine";

describe("MAX-CHESS Doctrine module (chess.js 1.x)", () => {
  it("loads each opening scaffold and evaluates all 64 squares", () => {
    for (const scaffold of OPENING_CHAOS_SCAFFOLDS) {
      const game = new Chess();
      game.loadPgn(scaffold.pgn);

      expect(game.history().length).toBeGreaterThanOrEqual(4);
      expect(game.history()[0]).toBe(scaffold.targetMove.replace(/^1\. /, ""));
      const telemetry = evaluateDoctrineTelemetry(game.fen());
      expect(telemetry.squareMap).toHaveLength(64);
      expect(telemetry.fractureSquares).toEqual(
        telemetry.squareMap.filter((square) => square.isFracturePoint).map((square) => square.square),
      );
    }
  });

  it("counts enemy control around the attacked king, not the attacking side's own king", () => {
    // Black is to move and in check; the position is valid for this side to move.
    const fen = "6k1/8/8/6Q1/2B5/8/8/4K3 b - - 0 1";
    const telemetry = evaluateDoctrineTelemetry(fen);

    expect(telemetry.kingRingDanger.black).toBeGreaterThan(telemetry.kingRingDanger.white);
    expect(telemetry.kingRingTension).toEqual(telemetry.kingRingDanger);
  });

  it("detects a knight with at most two geometrically available escape squares", () => {
    // Black is in check from the f7 pawn; the h8 knight has only two geometric destinations.
    const fen = "6kn/5P2/6P1/8/8/8/8/4K3 b - - 0 1";
    const telemetry = evaluateDoctrineTelemetry(fen);

    expect(telemetry.knightSuffocation.black).toBe(1);
    expect(telemetry.knightSuffocation.white).toBe(0);
  });

  it("counts a directly opposed pawn anchor once with the trailing side's sign", () => {
    const whiteBlocked = evaluateDoctrineTelemetry("4k3/8/8/2p5/2P5/8/8/4K3 w - - 0 1");
    const blackBlocked = evaluateDoctrineTelemetry("4k3/8/8/2P5/2p5/8/8/4K3 w - - 0 1");

    expect(whiteBlocked.anchorScore).toBe(0.35);
    expect(blackBlocked.anchorScore).toBe(-0.35);
  });

  it("returns a legal deterministic move without mutating the caller's position", () => {
    const game = new Chess();
    game.loadPgn("1. e4 g6 2. d4 Bg7 3. Nc3 c5");
    const fenBefore = game.fen();

    const san = selectDoctrineMove(fenBefore, 2);
    expect(san).not.toBeNull();
    expect(() => game.move(san!)).not.toThrow();
    expect(game.fen()).not.toBe(fenBefore);
    expect(() => selectDoctrineMove(fenBefore, 2)).not.toThrow();
  });

  it("returns null for positions with no legal moves and bounds search depth", () => {
    const checkmate = "7k/6Q1/5K2/8/8/8/8/8 b - - 0 1";

    expect(selectDoctrineMove(checkmate)).toBeNull();
    expect(() => selectDoctrineMove(new Chess().fen(), 4)).toThrow(RangeError);
  });
});
