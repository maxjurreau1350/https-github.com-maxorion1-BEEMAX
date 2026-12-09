import { lazy, Suspense } from "react";
import { Link } from "react-router-dom";
import { useGovernor } from "../layouts/GovernorLayout";
import { useLiveGames, useTeams } from "../hooks/useSports";
import { SportsFormLab } from "../components/sports-form/SportsFormLab";
import { SportsObservations } from "../components/sports-observations/SportsObservations";
import MaxSim from "./MaxSim";
import "./max-sports.css";

const SportsReplay = lazy(() => import("../components/sports-replay/SportsReplay"));

export default function MaxSports() {
  const { role } = useGovernor();
  const games = useLiveGames();
  const teams = useTeams();
  const [playLabOpen, setPlayLabOpen] = useState(false);
  const teamNames = new Map((teams.data?.teams ?? []).map((team) => [team.id, `${team.city} ${team.name}`]));

  return (
    <section className="max-sports" aria-label="MAX-SPORTS workspace">
      <div className="max-sports__backlinks">
        {role === "Governor" && <Link to="/portal/mission-control">← Mission Control</Link>}
        <Link to="/portal/bemax">Ask BEEMAX ↗</Link>
      </div>
      <section className="max-sports__hero" aria-labelledby="max-sports-title">
        <div className="max-sports__hero-copy">
          <span className="max-sports__eyebrow">THE MAX ECOSYSTEM / MAX-SPORTS</span>
          <h1 id="max-sports-title">See the game<br /><em>from a new angle.</em></h1>
          <p>Explore plays and scenarios in your dedicated MAX-SPORTS workspace.</p>
          <div className="max-sports__actions">
            <a href="#sports-play" onClick={() => setPlayLabOpen(true)}>Explore the play <span aria-hidden="true">↗</span></a>
            <a href="#sports-scenarios">Open scenario lab <span aria-hidden="true">↗</span></a>
          </div>
        </div>
        <div className="max-sports__mark" aria-hidden="true"><span>MAX</span><small>SPORTS</small></div>
      </section>
      <p className="max-sports__notice">The play is synthetic. Scenario comparisons use your assumptions and are not live predictions.</p>
      <SportsObservations />
      <SportsFormLab />
      <section className="max-sports__live" aria-labelledby="sports-live-title">
        <div className="max-sports__live-head">
          <div><span className="max-sports__eyebrow">SPORTS DATA / D1 CATALOG</span><h2 id="sports-live-title">Game center</h2></div>
          <span className="max-sports__eyebrow">Schedules and results</span>
        </div>
        {games.error && <p role="alert" className="max-sports__empty">{games.error}</p>}
        {teams.error && <p role="alert" className="max-sports__empty">Team names are unavailable: {teams.error}</p>}
        {games.loading && <p className="max-sports__empty">Loading the sports schedule…</p>}
        {!games.loading && !games.error && (games.data?.games.length ? (
          <div className="max-sports__games">
            {games.data.games.slice(0, 8).map((game) => (
              <article className="max-sports__game" key={game.id}>
                <span>{game.leagueId.replace("league_", "").toUpperCase()} · {game.status}</span>
                <strong>{teamNames.get(game.awayTeamId) ?? game.awayTeamId} at {teamNames.get(game.homeTeamId) ?? game.homeTeamId}</strong>
                <span>{game.awayScore == null || game.homeScore == null ? "Score pending" : `${game.awayScore}–${game.homeScore}`}</span>
                <time dateTime={game.gameDate}>{new Date(game.gameDate).toLocaleString()}</time>
              </article>
            ))}
          </div>
        ) : <p className="max-sports__empty">No games are available in the catalog yet.</p>)}
      </section>
      <div id="sports-play" className="max-sports__section">
        {playLabOpen
          ? <Suspense fallback={<p role="status">Loading play lab…</p>}><SportsReplay /></Suspense>
          : <button type="button" className="primary" onClick={() => setPlayLabOpen(true)}>Load interactive play lab</button>}
      </div>
      <div id="sports-scenarios" className="max-sports__section"><MaxSim embedded /></div>
    </section>
  );
}
