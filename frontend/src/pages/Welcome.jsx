import { useEffect, useState } from "react";
import { Activity, ArrowRight, Bell, MessageCircle, Radio, ShieldCheck, Sparkles, Trophy, WifiOff } from "lucide-react";
import { apiRequest, friendlyError } from "../services/api";

const features = [
  { icon: Radio, title: "Ball-by-ball", text: "Follow every recorded delivery and its commentary as the demo match advances." },
  { icon: Trophy, title: "Predictions", text: "Pick an over run range, earn points, and see the leaderboard update." },
  { icon: MessageCircle, title: "Fan zone", text: "Join a moderated conversation with other match watchers." },
  { icon: Sparkles, title: "Ask the match", text: "Get answers grounded in the match data, with optional voice input." },
  { icon: WifiOff, title: "Offline scorecard", text: "Reopen the most recently saved scorecard when your connection drops." },
  { icon: Bell, title: "Wicket alerts", text: "Enable browser notifications for recorded wicket events." }
];

export default function Welcome({ onGetStarted, onSignIn }) {
  const [match, setMatch] = useState(null);
  const [state, setState] = useState("loading");

  useEffect(() => {
    let active = true;
    apiRequest("/api/matches").then((data) => {
      if (!active) return;
      const list = Array.isArray(data.matches) ? data.matches : [];
      setMatch(list.find((item) => item.id === "demo") || null);
      setState("ready");
    }).catch((error) => { if (active) setState(friendlyError(error)); });
    return () => { active = false; };
  }, []);

  return <main className="welcome-page">
    <header className="welcome-nav"><a className="brand" href="/welcome" aria-label="Krikbuzz Live welcome"><span className="brand-mark"><Activity size={20} /></span><span className="brand-name">KRIKBUZZ <b>LIVE</b></span></a><button type="button" className="button secondary" onClick={onSignIn}>Sign in</button></header>
    <section className="welcome-hero">
      <div className="welcome-copy"><span className="eyebrow"><span className="live-dot" /> YOUR CRICKET MATCH CENTRE</span><h1>Every ball.<br /><span>Every moment.</span><br />Every fan.</h1><p>Your cricket match centre. Follow live action, make predictions, celebrate with fans and ask questions about the game.</p><div className="welcome-actions"><button type="button" className="button primary" onClick={onGetStarted}>Get started <ArrowRight size={16} /></button><button type="button" className="button secondary" onClick={onSignIn}>Sign in to your account</button></div><p className="welcome-promise">Experience real-time cricket features through our always-live demo match.</p></div>
      <article className="welcome-score-card" aria-label="Demo match preview">
        <div className="preview-top"><span className="demo-pill"><span /> DEMO SIMULATION</span><span className="preview-source">GENERATED MATCH DATA</span></div>
        {state === "loading" ? <div className="preview-loading" role="status">Loading demo match…</div> : match ? <><h2>{match.teamA} <small>vs</small> {match.teamB}</h2><div className="preview-status">{match.status === "COMPLETED" ? "COMPLETED" : "SIMULATED · ALWAYS LIVE"}</div><p>Scores and deliveries are automatically generated for product demonstration.</p></> : <><h2>Demo match preview</h2><p>{state === "ready" ? "The demo match is temporarily unavailable." : state}</p></>}
        <div className="preview-foot"><ShieldCheck size={15} /> No real-world live scores are currently supported.</div>
      </article>
    </section>
    <section className="welcome-features" aria-labelledby="welcome-features-title"><div className="welcome-section-heading"><span className="eyebrow">BUILT FOR THE WAY YOU FOLLOW</span><h2 id="welcome-features-title">The match, from every angle.</h2><p>One place for the delivery, the decision and the fan conversation.</p></div><div className="welcome-feature-grid">{features.map(({ icon: Icon, title, text }) => <article className="welcome-feature" key={title}><span><Icon size={18} /></span><h3>{title}</h3><p>{text}</p></article>)}</div></section>
    <footer className="welcome-footer">KRIKBUZZ LIVE <span>·</span> Demo cricket data is simulated. Real-world live scores are not currently supported.</footer>
  </main>;
}
