import { useState } from "react";
import { Activity, ArrowDown, ArrowRight, Check, CircleAlert, CloudOff, RefreshCw, ShieldCheck } from "lucide-react";
import { apiRequest, friendlyError } from "../services/api";
import { buildOfflineScorecardSnapshot, saveOfflineScorecard } from "../services/offlineScorecard";

const deliveryResult = (ball) => {
  if (ball.isWicket) return "WICKET";
  if (ball.extraType === "WIDE") return `${ball.totalRuns} WD`;
  if (ball.extraType === "NO_BALL") return `${ball.totalRuns} NB`;
  if (ball.extraType) return `${ball.totalRuns} ${ball.extraType.replaceAll("_", " ")}`;
  return String(ball.totalRuns);
};
const deliveryClass = (ball) => ball.isWicket ? "wicket" : [4, 6].includes(Number(ball.runsOffBat)) ? `boundary boundary-${ball.runsOffBat}` : ball.extraType ? "extra" : "";
const timestampLabel = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Save time unavailable" : date.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
};

export default function OfflineScorecard({ snapshot, isOnline, onSnapshotChange, onSignIn, onReturnHome }) {
  const [expanded, setExpanded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshMessage, setRefreshMessage] = useState("");
  const [refreshError, setRefreshError] = useState(false);
  const recent = expanded ? snapshot.deliveries : snapshot.deliveries.slice(0, 12);
  const lastSaved = timestampLabel(snapshot.savedAt);

  const reconnect = async () => {
    if (refreshing) return;
    setRefreshing(true); setRefreshMessage(""); setRefreshError(false);
    try {
      const { matches } = await apiRequest("/api/matches");
      const currentMatch = (Array.isArray(matches) ? matches : []).find((item) => item.id === snapshot.match.id);
      if (!currentMatch) throw new Error("This saved match is no longer available from the server.");
      const data = await apiRequest(`/api/matches/${encodeURIComponent(currentMatch.id)}/balls?since=0`);
      const refreshed = buildOfflineScorecardSnapshot(currentMatch, Array.isArray(data.balls) ? data.balls : []);
      await saveOfflineScorecard(refreshed);
      onSnapshotChange(refreshed);
      setExpanded(false);
      setRefreshMessage("Match data revalidated and saved on this device.");
    } catch (error) {
      setRefreshError(true);
      setRefreshMessage(friendlyError(error));
    } finally { setRefreshing(false); }
  };

  return <div className="offline-page">
    <header className="offline-header">
      <button className="brand offline-brand" type="button" onClick={onReturnHome} aria-label="Krikbuzz Live welcome"><span className="brand-mark"><Activity size={20} /></span><span className="brand-name">KRIKBUZZ <b>LIVE</b></span></button>
      <div className="offline-header-actions"><span className="offline-pill" role="status" aria-live="polite"><CloudOff size={14} />{isOnline ? "SAVED SCORECARD" : "OFFLINE MODE"}</span><button className="button secondary offline-home" onClick={onReturnHome} aria-label="Return to match centre">Match centre <ArrowRight size={15} /></button></div>
    </header>
    <main className="offline-content">
      <section className="offline-hero" aria-labelledby="offline-match-title">
        <div className="offline-hero-top"><div><span className="offline-demo"><i /> DEMO SIMULATION</span><span className="offline-saved"><ShieldCheck size={14} /> SAVED SCORECARD</span></div><span className={`offline-network ${isOnline ? "available" : "disconnected"}`}><i />{isOnline ? "NETWORK AVAILABLE" : "OFFLINE MODE"}</span></div>
        <div className="offline-matchup"><article className="offline-team"><span className="offline-team-code">{snapshot.match.teamA.slice(0, 3).toUpperCase()}</span><div><span>TEAM A</span><h2>{snapshot.match.teamA}</h2></div></article><div className="offline-score"><span className="offline-score-label">INNINGS {snapshot.match.currentInnings}</span><h1 id="offline-match-title">{snapshot.stats.runs}<span>/</span>{snapshot.stats.wickets}</h1><p>{snapshot.stats.overs} overs</p></div><article className="offline-team away"><div><span>TEAM B</span><h2>{snapshot.match.teamB}</h2></div><span className="offline-team-code">{snapshot.match.teamB.slice(0, 3).toUpperCase()}</span></article></div>
        <div className="offline-hero-meta"><span><Check size={14} /> Cached at {lastSaved}</span><span className="offline-demo-note">Generated cricket data · not a real-world fixture</span></div>
      </section>
      <section className="offline-stat-grid" aria-label="Saved innings statistics">
        <article><span>TOTAL RUNS</span><strong>{snapshot.stats.runs}</strong><small>Current innings</small></article>
        <article><span>WICKETS</span><strong>{snapshot.stats.wickets}</strong><small>Fallen</small></article>
        <article><span>LEGAL OVERS</span><strong>{snapshot.stats.overs}</strong><small>Completed deliveries</small></article>
        <article><span>RUN RATE</span><strong>{snapshot.stats.rate}</strong><small>Runs per over</small></article>
      </section>
      <div className="offline-main-grid">
        <section className="offline-panel offline-deliveries" aria-labelledby="offline-deliveries-title"><div className="offline-panel-heading"><div><span className="eyebrow">SAVED BALL-BY-BALL</span><h2 id="offline-deliveries-title">Recent deliveries</h2></div><span className="offline-count">{snapshot.deliveries.length} cached</span></div>
          {recent.length ? <ol className="offline-delivery-list">{recent.map((ball) => <li key={ball.id || `${ball.inningsNumber}-${ball.seq}`}><span className="offline-over">{ball.overNumber}.{ball.deliveryNumber}</span><div className="offline-delivery-copy"><strong>{ball.batter || "Batter unavailable"}</strong><span>to {ball.bowler || "Bowler unavailable"}</span>{ball.commentary && <p>{ball.commentary}</p>}<small>Sequence {ball.seq}{ball.extraType ? ` · ${ball.extraType.replaceAll("_", " ")}` : ""}</small></div><b className={`offline-result ${deliveryClass(ball)}`}>{deliveryResult(ball)}</b></li>)}</ol> : <div className="offline-empty"><Activity size={20} /><strong>No deliveries in this saved innings</strong><span>The cache does not contain ball records yet.</span></div>}
          {snapshot.deliveries.length > 12 && <button className="offline-expand" type="button" onClick={() => setExpanded((value) => !value)}>{expanded ? "Show recent 12" : `Show ${snapshot.deliveries.length - 12} more cached deliveries`} <ArrowDown size={15} className={expanded ? "turned" : ""} /></button>}
        </section>
        <aside className="offline-panel offline-status-panel" aria-labelledby="offline-status-title"><span className="offline-status-icon"><CloudOff size={18} /></span><span className="eyebrow">CONNECTION STATUS</span><h2 id="offline-status-title">{isOnline ? "Saved data, network available" : "You’re viewing saved data"}</h2><p>This scorecard is cached on this device. New deliveries cannot arrive while you’re offline. A connected network does not mean this page is receiving live match updates.</p><div className="offline-save-time"><span>Last successful save</span><strong>{lastSaved}</strong></div>{refreshMessage && <p className={`offline-refresh-message ${refreshError ? "error" : "success"}`} role={refreshError ? "alert" : "status"}>{refreshMessage}</p>}<button className="button primary offline-reconnect" type="button" onClick={reconnect} disabled={refreshing}><RefreshCw size={15} className={refreshing ? "refresh-spin" : ""} />{refreshing ? "Revalidating…" : "Reconnect and refresh"}</button><button className="button secondary offline-sign-in" type="button" onClick={onSignIn}>Sign in to Krikbuzz <ArrowRight size={15} /></button><p className="offline-no-live"><CircleAlert size={14} /> No socket is connected on this saved-scorecard page.</p></aside>
      </div>
    </main>
    <footer className="offline-footer"><span>KRIKBUZZ LIVE</span><span>·</span><span>Saved on this device</span><button type="button" onClick={onReturnHome}>Return to match centre</button></footer>
  </div>;
}
