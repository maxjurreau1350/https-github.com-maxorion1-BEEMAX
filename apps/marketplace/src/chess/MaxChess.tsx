import { useState } from "react";
import { Chess, type Square } from "chess.js";
import { Link } from "react-router-dom";
import ChessScene from "./ChessScene";
import ValidationLab from "./ValidationLab";
import { isString, useTabDraft } from "../../../pages/src/hooks/useTabDraft";
import "./max-chess.css";

const pieceSymbols: Record<string, string> = {
  wk: "♔", wq: "♕", wr: "♖", wb: "♗", wn: "♘", wp: "♙",
  bk: "♚", bq: "♛", br: "♜", bb: "♝", bn: "♞", bp: "♟",
};

export default function MaxChess() {
  const [savedPgn, setSavedPgn, storageFailed] = useTabDraft(
    "marketplace-tab",
    "chess-game-pgn",
    "",
    isString,
  );
  const [game] = useState(() => {
    const next = new Chess();
    if (savedPgn) {
      try {
        next.loadPgn(savedPgn);
      } catch {
        // Ignore an invalid saved draft and start a fresh game.
      }
    }
    return next;
  });
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState<Square | null>(null);
  const [flipped, setFlipped] = useState(false);
  const [view, setView] = useState<"3d" | "2d">("3d");
  const [message, setMessage] = useState("");

  const legalMoves = selected
    ? game.moves({ square: selected, verbose: true }).map((move) => move.to)
    : [];
  const ranks = flipped ? [1, 2, 3, 4, 5, 6, 7, 8] : [8, 7, 6, 5, 4, 3, 2, 1];
  const files = flipped ? "hgfedcba" : "abcdefgh";
  const history = game.history();
  const status = game.isCheckmate()
    ? `Checkmate — ${game.turn() === "w" ? "Black" : "White"} wins`
    : game.isDraw()
      ? "Draw"
      : `${game.turn() === "w" ? "White" : "Black"} to move${game.isCheck() ? " — check" : ""}`;

  function persistGame() {
    setSavedPgn(game.pgn());
    setRevision((value) => value + 1);
  }

  function applyPositionFen(nextFen: string, label?: string) {
    try {
      game.load(nextFen);
      game.setHeader("SetUp", "1");
      game.setHeader("FEN", nextFen);
      setSelected(null);
      setMessage("");
      persistGame();
      if (label) setMessage(`Loaded ${label}.`);
    } catch {
      setMessage("That position could not be loaded.");
    }
  }

  function chooseSquare(square: Square) {
    setMessage("");
    if (selected && legalMoves.includes(square)) {
      const candidate = game.moves({ square: selected, verbose: true }).find((move) => move.to === square);
      try {
        game.move({ from: selected, to: square, ...(candidate?.promotion ? { promotion: "q" } : {}) });
        persistGame();
      } catch {
        setMessage("That move is not legal.");
      }
      setSelected(null);
      return;
    }

    const piece = game.get(square);
    setSelected(piece?.color === game.turn() ? square : null);
  }

  function resetGame() {
    game.reset();
    setSelected(null);
    setMessage("");
    persistGame();
  }

  function undoMove() {
    if (game.undo()) {
      setSelected(null);
      setMessage("");
      persistGame();
    }
  }

  function exportGame() {
    const url = URL.createObjectURL(new Blob([game.pgn()], { type: "application/x-chess-pgn" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "max-chess-game.pgn";
    link.click();
    URL.revokeObjectURL(url);
  }

  // Keep the revision in the render path after mutating the chess.js game instance.
  void revision;

  return (
    <main className="max-chess">
      <nav className="chess-breadcrumb" aria-label="Breadcrumb">
        <Link to="/">Marketplace</Link><span>/</span><Link to="/games">Games</Link><span>/</span><strong>MAX-CHESS</strong>
      </nav>

      <header className="chess-title-row">
        <div>
          <span className="chess-kicker"><span className="chess-dot" /> WELCOME TO MAX-CHESS</span>
          <h1>See the game <em>differently.</em></h1>
          <p>Play a local game, explore the board, and review your decisions.</p>
        </div>
      </header>

      <section className="chess-play" id="play" aria-label="Chess game">
        <div className="chess-board-area">
          <div className="chess-board-top">
            <div><span className="chess-small-label">THE BOARD / LOCAL PLAY</span><h2>Make your move.</h2></div>
            <div className="chess-view-toggle" role="group" aria-label="Board view">
              <button type="button" aria-pressed={view === "3d"} onClick={() => setView("3d")}>3D</button>
              <button type="button" aria-pressed={view === "2d"} onClick={() => setView("2d")}>2D</button>
            </div>
          </div>

          <div className="chess-board-wrap">
            {view === "3d" ? (
              <ChessScene game={game} selected={selected} moves={legalMoves} flipped={flipped} onSquare={chooseSquare} />
            ) : (
              <div className="chess-2d" role="group" aria-label="Chess board">
                {ranks.flatMap((rank) => [...files].map((file) => {
                  const square = `${file}${rank}` as Square;
                  const piece = game.get(square);
                  const dark = ("abcdefgh".indexOf(file) + rank) % 2 === 0;
                  const highlighted = selected === square || legalMoves.includes(square);
                  return (
                    <button
                      key={square}
                      type="button"
                      aria-label={`${square}${piece ? ` ${piece.color === "w" ? "white" : "black"} ${piece.type}` : " empty"}`}
                      aria-pressed={selected === square}
                      className={`${dark ? "dark" : "light"}${highlighted ? " selected" : ""}`}
                      onClick={() => chooseSquare(square)}
                    >
                      <span>{piece ? pieceSymbols[piece.color + piece.type] : ""}</span>
                    </button>
                  );
                }))}
              </div>
            )}
          </div>

          <div className="chess-board-bottom">
            <span><span className="chess-dot" /> {status}</span>
            <div>
              <button type="button" onClick={() => setFlipped((value) => !value)}>↻ Flip board</button>
              <button type="button" onClick={undoMove} disabled={history.length === 0}>Undo</button>
              <button type="button" onClick={resetGame}>New game</button>
              <button type="button" onClick={exportGame}>Export PGN</button>
            </div>
          </div>
          {message && <p className="chess-error" role="status">{message}</p>}
          {storageFailed && <p className="chess-error" role="alert">Browser storage is unavailable or full. Export the game before reloading.</p>}
        </div>

        <aside className="chess-game-panel">
          <div className="chess-panel-head"><span className="chess-small-label">YOUR GAME</span><span className="chess-live">● LOCAL</span></div>
          <h3>Play the position.</h3>
          <p>Two-player chess on this device. Select a piece, then choose a highlighted destination.</p>
          <div className="chess-move-list" aria-label="Move history">
            {history.length === 0 ? <p>Moves will appear here.</p> : history.map((move, index) => (
              index % 2 === 0
                ? <span key={index}>{Math.floor(index / 2) + 1}. {move}</span>
                : <span key={index}>{move}</span>
            ))}
          </div>
        </aside>
      </section>

      <p className="chess-play-note">Local two-player chess · Standard rules · Pawn promotion defaults to queen · Export a PGN to keep your game</p>
      <ValidationLab fen={game.fen()} onApplyFen={applyPositionFen} />
      <footer className="chess-end">
        <span>MAX<span>CHESS</span></span>
        <p>Which reality will become the future?</p>
        <Link to="/games">← Back to Marketplace</Link>
      </footer>
    </main>
  );
}
