import { useMemo, useState, type FormEvent } from "react";
import { Chess } from "chess.js";
import {
  OPENING_CHAOS_SCAFFOLDS,
  evaluateDoctrineTelemetry,
  type OpeningScaffold,
} from "./maxChessDoctrine";
import { isString, useTabDraft } from "../../../pages/src/hooks/useTabDraft";
import { post, request } from "../api";

interface ValidationLabProps {
  fen: string;
  onApplyFen: (nextFen: string, label?: string) => void;
}

const metrics = [
  { key: "improvement", name: "Piece improvement before commitment", help: "Look for piece improvement before tactical commitment." },
  { key: "constraint", name: "Constraint orientation", help: "Look for moves that restrict opposing options." },
  { key: "recovery", name: "Recovery stability", help: "Review the next five moves after an identified inaccuracy, if evidence is available." },
  { key: "conversion", name: "Opportunistic conversion", help: "Review responses to an identified opponent error, if evidence is available." },
  { key: "risk", name: "Risk profile", help: "Consider sacrifices, speculative attacks and position volatility." },
  { key: "planning", name: "Planning horizon", help: "Look for coordinated sequences and delayed payoffs." },
] as const;
type Metric = typeof metrics[number]["key"];
type Score = { value: string; evidence: string };
type RecordGame = { id: string; number: number; side: "w" | "b"; startFen: string; pgn?: string; moves: { san: string; color: "w" | "b"; number: number }[]; scores: Record<Metric, Score> };
type Comparison = { player: string; opponent: string; context: string; turningPoint: string };
const emptyComparison: Comparison = { player: "", opponent: "", context: "", turningPoint: "" };
const emptyScores = () => Object.fromEntries(metrics.map(({key}) => [key, { value: "", evidence: "" }])) as Record<Metric, Score>;
const limit = 100_000;
const isSide = (value: unknown): value is "" | "w" | "b" => value === "" || value === "w" || value === "b";
const isCounter = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;
function isGames(value: unknown): value is RecordGame[] {
  if (!Array.isArray(value) || value.length > 10) return false;
  return value.every(game => game && typeof game.id === "string" && isCounter(game.number) && (game.side === "w" || game.side === "b") && typeof game.startFen === "string" && (game.pgn === undefined || typeof game.pgn === "string") && Array.isArray(game.moves) && game.moves.every((move: unknown) => !!move && typeof move === "object" && typeof (move as Record<string, unknown>).san === "string" && ((move as Record<string, unknown>).color === "w" || (move as Record<string, unknown>).color === "b") && isCounter((move as Record<string, unknown>).number)) && !!game.scores && metrics.every(({key}) => !!game.scores[key] && typeof game.scores[key].value === "string" && typeof game.scores[key].evidence === "string"));
}
function isComparisons(value: unknown): value is Record<string, Comparison> {
  return !!value && typeof value === "object" && !Array.isArray(value) && Object.values(value).every(item => !!item && typeof item === "object" && Object.keys(emptyComparison).every(key => typeof (item as Record<string, unknown>)[key] === "string"));
}

export default function ValidationLab({ fen, onApplyFen }: ValidationLabProps) {
  const [pgn, setPgn, pgnFailed] = useTabDraft("marketplace-tab", "chess-review-pgn", "", (value): value is string => isString(value) && value.length <= limit);
  const [side, setSide, sideFailed] = useTabDraft<"" | "w" | "b">("marketplace-tab", "chess-review-side", "", isSide);
  const [games, setGames, gamesFailed] = useTabDraft<RecordGame[]>("marketplace-tab", "chess-review-games", [], isGames);
  const [nextNumber, setNextNumber, numberFailed] = useTabDraft("marketplace-tab", "chess-review-next", 1, isCounter);
  const [comparisons, setComparisons, comparisonsFailed] = useTabDraft<Record<string, Comparison>>("marketplace-tab", "chess-review-comparisons", {}, isComparisons);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [fileKey, setFileKey] = useState(0);
  const [revision, setRevision] = useState<string | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncStatus, setSyncStatus] = useState("");
  const [selectedScaffoldId, setSelectedScaffoldId] = useState<string>(() => OPENING_CHAOS_SCAFFOLDS[0]?.id ?? "");

  const selectedScaffold: OpeningScaffold | undefined = useMemo(
    () => OPENING_CHAOS_SCAFFOLDS.find(scaffold => scaffold.id === selectedScaffoldId) ?? OPENING_CHAOS_SCAFFOLDS[0],
    [selectedScaffoldId],
  );
  const telemetry = useMemo(() => {
    try {
      return evaluateDoctrineTelemetry(fen);
    } catch {
      return null;
    }
  }, [fen]);

  function loadScaffold() {
    if (!selectedScaffold) return;
    try {
      const position = new Chess();
      position.loadPgn(selectedScaffold.pgn);
      onApplyFen(position.fen(), selectedScaffold.name);
    } catch {
      setError("Could not load this opening scaffold.");
    }
  }

  function addGame(event: FormEvent) {
    event.preventDefault();
    if (games.length >= 10) { setError("This review batch holds up to ten games."); return; }
    if (!pgn.trim() || pgn.length > limit) { setError("Enter one PGN containing moves, up to 100,000 characters."); return; }
    if (!side) { setError("Choose the side played by the person under review."); return; }
    try {
      const chess = new Chess();
      chess.loadPgn(pgn);
      const history = chess.history({ verbose: true });
      if (!history.length) { setError("The PGN must contain at least one legal move."); return; }
      const startFen = history[0]!.before;
      const moves = history.map(move => ({ san: move.san, color: move.color, number: Number(move.before.split(" ")[5]) }));
      if (games.some(game => game.startFen === startFen && game.moves.map(move => move.san).join(" ") === moves.map(move => move.san).join(" "))) {
        setError("This game is already in the batch."); return;
      }
      const id = crypto.randomUUID();
      setGames(current => [...current, { id, number: nextNumber, side, startFen, pgn, moves, scores: emptyScores() }]);
      setNextNumber(current => current + 1); setOpen(id); setPgn(""); setSide(""); setFileKey(current => current + 1); setError("");
    } catch { setError("Could not read this PGN. Check the move notation and try again."); }
  }
  function changeScore(id: string, metric: Metric, patch: Partial<Score>) {
    setGames(current => current.map(game => game.id !== id ? game : { ...game, scores: { ...game.scores, [metric]: { ...game.scores[metric], ...patch } } }));
  }
  function changeComparison(id: string, key: keyof Comparison, value: string) {
    setComparisons(current => ({ ...current, [id]: { ...(current[id] ?? emptyComparison), [key]: value } }));
  }
  const missingEvidence = games.some(game => metrics.some(({key}) => game.scores[key].value !== "" && game.scores[key].value !== "na" && !game.scores[key].evidence.trim()));
  function exportReview() {
    const payload = { format: "max-chess-local-review-v1", note: "Manual, provisional annotations; identity headers and comments omitted. Scores are not validated assessments.", games: games.map(({id, number, side, startFen, moves, scores}) => ({id, number, side, startFen, moves, scores})), comparisons };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
    const link = document.createElement("a"); link.href = url; link.download = "max-chess-review.json"; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function exportPgns() {
    const url = URL.createObjectURL(new Blob([games.flatMap(game => game.pgn ? [game.pgn.trim()] : []).join("\n\n")], { type: "application/x-chess-pgn" }));
    const link = document.createElement("a"); link.href = url; link.download = "max-chess-source-games.pgn"; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function sync(action: "save" | "load" | "delete") {
    setSyncBusy(true); setSyncStatus("");
    try {
      if (action === "save") {
        const payload = { format: "max-chess-review-snapshot-v1", games, nextNumber, comparisons };
        const result = await post<{ revision: string }>("/api/chess/review/save", { revision, payload });
        setRevision(result.revision); setSyncStatus("Review saved to your account.");
      } else if (action === "load") {
        const result = await request<{ revision: string | null; payload: unknown }>("/api/chess/review");
        if (!result.revision || !result.payload) { setSyncStatus("No review is saved to this account."); return; }
        const snapshot = result.payload as Record<string, unknown>;
        if (snapshot.format !== "max-chess-review-snapshot-v1" || !isGames(snapshot.games) || !isCounter(snapshot.nextNumber) || !isComparisons(snapshot.comparisons)) throw new Error("The saved review has an unsupported format.");
        if (games.length && !window.confirm("Loading replaces the review currently in this tab. Export it first if you need to keep it. Continue?")) return;
        setGames(snapshot.games); setNextNumber(snapshot.nextNumber); setComparisons(snapshot.comparisons); setOpen(null); setRevision(result.revision); setSyncStatus("Saved review loaded into this tab.");
      } else {
        if (!revision) { setSyncStatus("Load the saved review before deleting it."); return; }
        if (!window.confirm("Delete the saved account review? The current tab's copy will remain until removed.")) return;
        await post("/api/chess/review/delete", { revision }); setRevision(null); setSyncStatus("Saved account review deleted.");
      }
    } catch (cause) { setSyncStatus(cause instanceof Error ? cause.message : "Could not update the saved review."); }
    finally { setSyncBusy(false); }
  }
  return <section className="chess-validation" id="validation" aria-labelledby="validation-title">
    <div className="chess-section-top"><div><span className="chess-kicker">RESEARCH / REVIEW WORKSPACE</span><h2 id="validation-title">Test the hypothesis.</h2><p>Prepare up to ten additional games for a structured, evidence-based review.</p></div></div>
    <section className="validation-doctrine" aria-label="Opening scaffolds and doctrine telemetry">
      <div className="validation-header"><div><span className="chess-small-label">POSITION EXPLORER</span><h3>Opening chaos scaffolds.</h3></div><span className="chess-tag">EXPERIMENTAL</span></div>
      <p>Explore illustrative opening positions and descriptive heuristic telemetry. These metrics are not engine evaluations, win probabilities, or player assessments.</p>
      <label htmlFor="chaos-scaffold-select">Opening scaffold</label>
      <select id="chaos-scaffold-select" value={selectedScaffold?.id ?? ""} onChange={event => setSelectedScaffoldId(event.target.value)}>
        {OPENING_CHAOS_SCAFFOLDS.map(scaffold => <option key={scaffold.id} value={scaffold.id}>{scaffold.name}</option>)}
      </select>
      <button type="button" onClick={loadScaffold} disabled={!selectedScaffold}>Load scaffold position into the board</button>
      {selectedScaffold && <div><p>{selectedScaffold.trapSummary}</p><p><strong>Illustrative line:</strong> {selectedScaffold.pgn}</p><p><strong>Focus squares:</strong> {selectedScaffold.pressurePockets.join(", ")}</p></div>}
      <div aria-live="polite">
        <h4>Doctrine telemetry for current position</h4>
        {telemetry ? <dl>
          <dt>Pressure score</dt><dd>{telemetry.pressureScore}</dd>
          <dt>Knight suffocation (White / Black)</dt><dd>{telemetry.knightSuffocation.white} / {telemetry.knightSuffocation.black}</dd>
          <dt>King-ring danger (White / Black)</dt><dd>{telemetry.kingRingDanger.white} / {telemetry.kingRingDanger.black}</dd>
          <dt>Pawn anchor score</dt><dd>{telemetry.anchorScore}</dd>
          <dt>Fracture squares</dt><dd>{telemetry.fractureSquares.length ? telemetry.fractureSquares.join(", ") : "None detected"}</dd>
        </dl> : <p role="status">Unable to evaluate telemetry for the current FEN.</p>}
      </div>
    </section>
    <div className="validation-layout"><form className="validation-import" onSubmit={addGame}>
      <span className="chess-small-label">01 / ADD A GAME</span><h3>Start with the record.</h3><p>Paste one PGN or choose a PGN file. Select the side played by the person being reviewed.</p>
      <label htmlFor="validation-pgn">PGN text</label><textarea id="validation-pgn" value={pgn} maxLength={limit} onChange={event => setPgn(event.target.value)} placeholder="Paste a complete game record" />
      <label htmlFor="validation-file">Or choose a PGN file</label><input key={fileKey} id="validation-file" type="file" accept=".pgn,text/plain,application/x-chess-pgn" onChange={event => { const file = event.target.files?.[0]; if (file) void file.text().then(setPgn).catch(() => setError("Could not read this file.")); }} />
      <label htmlFor="validation-side">Player under review</label><select id="validation-side" value={side} onChange={event => setSide(event.target.value as "" | "w" | "b")}><option value="">Choose a side</option><option value="w">White</option><option value="b">Black</option></select>
      {error && <p className="validation-error" role="alert">{error}</p>}
      <button className="chess-primary" disabled={games.length >= 10}>Add to review <span>↗</span></button>
      <p className="chess-footnote">Drafts stay in this browser tab for reload recovery. Account storage is optional; nothing is sent to BEEMAX or used for training.</p>
      {(pgnFailed || sideFailed || gamesFailed || numberFailed || comparisonsFailed) && <p role="alert" className="validation-error">Browser storage is unavailable or full. Export your review before reloading.</p>}
    </form>
    <div className="validation-workspace"><div className="validation-header"><div><span className="chess-small-label">02 / REVIEW</span><h3>Decision traces.</h3></div><span className="chess-tag">{games.length} / 10 GAMES</span></div>
      <p>Names, ratings, result headers and comments are hidden in the review view. Moves may reveal the outcome, and the importer knows the source; this alone does not establish an independent blind assessment.</p>
      {!games.length && <div className="validation-empty"><span>♘</span><strong>Your review starts here.</strong><p>Add a game to inspect its moves and record evidence.</p></div>}
      {games.map(game => <article className="validation-game" key={game.id}><div className="validation-game-head"><button type="button" aria-expanded={open === game.id} onClick={() => setOpen(open === game.id ? null : game.id)}>Game {game.number} · {game.side === "w" ? "White" : "Black"}</button></div>
        {open === game.id && <div className="validation-game-body"><span className="chess-small-label">RECORDED MOVES</span><div className="validation-moves">{game.moves.map((move, i) => <span key={i}>{move.color === "w" && <strong>{move.number}. </strong>}{move.san} </span>)}</div>
          <div className="validation-dual"><span className="chess-small-label">DUAL-PERSPECTIVE REVIEW</span><h4>See both sides.</h4><p>Record observed moves and provisional interpretations, with evidence.</p></div>
          <p>Manually score 0–10 or mark not assessable. Record the move numbers supporting each score. These are provisional annotations, not automatic engine evaluations or psychological assessments.</p>
          <div className="validation-metrics">{metrics.map(({key,name,help}) => <div className="validation-metric" key={key}><div><label htmlFor={`${game.id}-${key}`}>{name}</label><small>{help}</small></div><select id={`${game.id}-${key}`} value={game.scores[key].value} onChange={event => changeScore(game.id, key, { value: event.target.value })}><option value="">Not scored</option><option value="na">Not assessable</option>{Array.from({length: 11}, (_, score) => <option key={score} value={String(score)}>{score}</option>)}</select><label htmlFor={`${game.id}-${key}-evidence`}>Evidence (move numbers)</label><input id={`${game.id}-${key}-evidence`} value={game.scores[key].evidence} onChange={event => changeScore(game.id, key, { evidence: event.target.value })} placeholder="e.g. 12, 18–20" /></div>)}</div>
          <div className="validation-comparison">{Object.keys(emptyComparison).map(key => <label key={key}>{key}<input value={comparisons[game.id]?.[key as keyof Comparison] ?? ""} onChange={event => changeComparison(game.id, key as keyof Comparison, event.target.value)} /></label>)}</div>
        </div>}
      </article>)}
      {games.length > 0 && <div className="validation-export"><button type="button" onClick={exportReview} disabled={missingEvidence}>Export review JSON</button>{missingEvidence && <p role="status">Add evidence for each score before exporting.</p>}</div>}
      {games.some(game => game.pgn) && <div className="validation-export"><button type="button" onClick={exportPgns}>Download source PGNs</button>{games.some(game => !game.pgn) && <p>Original PGN is unavailable for one or more games.</p>}</div>}
      <div className="validation-export"><h4>Account review storage</h4><p>Sign in to save this batch, including original PGNs and notes, to your Marketplace account. Loading replaces this tab's current batch.</p><div><button type="button" onClick={() => void sync("save")} disabled={syncBusy}>Save</button><button type="button" onClick={() => void sync("load")} disabled={syncBusy}>Load</button><button type="button" onClick={() => void sync("delete")} disabled={syncBusy}>Delete saved review</button></div>{syncStatus && <p role="status">{syncStatus}</p>}</div>
      <p className="chess-footnote">A ten-game batch can inform a preliminary review; it cannot by itself establish a stable signature. Defined scoring rules, independent assessment and broader validation are required.</p>
    </div></div>
  </section>;
}
