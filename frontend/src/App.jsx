import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Activity, ArrowDown, ArrowUpRight, Bell, Check, ChevronLeft, ChevronRight, CircleHelp, LogOut, Menu, MessageCircle, Mic, RefreshCw, Send, ShieldCheck, Sparkles, Trophy, Volume2, VolumeX, X } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { clearToken, getCurrentUser, getToken, logout } from "./services/auth";
import { apiRequest, apiUrl, friendlyError } from "./services/api";
import { loadOfflineScorecard, saveOfflineScorecard } from "./services/offlineScorecard";
import Login from "./pages/Login";
import Signup from "./pages/Signup";
import Welcome from "./pages/Welcome";
import { getSpeechRecognition, getVoiceErrorMessage, isVoiceSecureContext } from "./services/voice";
import "./App.css";

const buckets = ["0-5", "6-10", "11+"];
const suggestions = ["What is the current score?", "How many wickets have fallen?", "What is the run rate?", "Who is the top scorer?", "What happened on the last ball?"];
const ballText = (ball) => ball.isWicket ? "W" : ball.extraType === "WIDE" ? `${ball.totalRuns} WD` : ball.extraType === "NO_BALL" ? `${ball.totalRuns} NB` : String(ball.totalRuns);
const timeLabel = (date) => date ? new Date(date).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";

function App() {
  const navigate = useNavigate();
  const location = useLocation();
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(Boolean(getToken()));
  const [matches, setMatches] = useState([]);
  const [match, setMatch] = useState(null);
  const [summaries, setSummaries] = useState([]);
  const [summaryState, setSummaryState] = useState("idle");
  const [balls, setBalls] = useState([]);
  const [historyMatchId, setHistoryMatchId] = useState("");
  const [matchLoading, setMatchLoading] = useState(true);
  const [matchError, setMatchError] = useState("");
  const [connection, setConnection] = useState("connecting");
  const [leaderboard, setLeaderboard] = useState([]);
  const [leaderboardState, setLeaderboardState] = useState("idle");
  const [predictionBucket, setPredictionBucket] = useState("");
  const [predictionState, setPredictionState] = useState({ loading: false, message: "", error: false });
  const [chat, setChat] = useState([]);
  const [chatState, setChatState] = useState("loading");
  const [chatText, setChatText] = useState("");
  const [chatSending, setChatSending] = useState(false);
  const [chatError, setChatError] = useState("");
  const [question, setQuestion] = useState("");
  const [conversation, setConversation] = useState([]);
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState("");
  const [voiceState, setVoiceState] = useState("idle");
  const [voiceNote, setVoiceNote] = useState("");
  const [voiceInterim, setVoiceInterim] = useState("");
  const [voiceLanguage, setVoiceLanguage] = useState("en-IN");
  const [speakingMessage, setSpeakingMessage] = useState(null);
  const [guideStep, setGuideStep] = useState(null);
  const [offlineSnapshot, setOfflineSnapshot] = useState(null);
  const [offlineLoading, setOfflineLoading] = useState(true);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [installPrompt, setInstallPrompt] = useState(null);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushConfigured, setPushConfigured] = useState(false);
  const [pushSupported] = useState("serviceWorker" in navigator && "PushManager" in window && "Notification" in window);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushNote, setPushNote] = useState("");
  const [pushSubscriptionId, setPushSubscriptionId] = useState(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showAllBalls, setShowAllBalls] = useState(false);
  const lastSeq = useRef(0);
  const socketRef = useRef(null);
  const chatEndRef = useRef(null);
  const askEndRef = useRef(null);
  const chatIds = useRef(new Set());
  const earlyCommentary = useRef(new Map());
  const leaderboardOver = useRef(null);
  const recognitionRef = useRef(null);
  const guideRef = useRef(null);
  const voiceCanceledRef = useRef(false);
  const voiceDraftRef = useRef("");
  const voiceTranscriptRef = useRef("");
  const speechRef = useRef(null);
  const summaryStateRef = useRef("idle");
  const matchId = match?.id;

  useEffect(() => {
    let active = true;
    loadOfflineScorecard().then((data) => { if (active) setOfflineSnapshot(data); }).catch(() => {}).finally(() => { if (active) setOfflineLoading(false); });
    const online = () => setIsOnline(true);
    const offline = () => setIsOnline(false);
    const install = (event) => { event.preventDefault(); setInstallPrompt(event); };
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    window.addEventListener("beforeinstallprompt", install);
    return () => { active = false; window.removeEventListener("online", online); window.removeEventListener("offline", offline); window.removeEventListener("beforeinstallprompt", install); const recognition = recognitionRef.current; if (recognition) { recognition.onstart = null; recognition.onresult = null; recognition.onerror = null; recognition.onend = null; try { recognition.abort(); } catch { /* Recognition may already be stopped. */ } recognitionRef.current = null; } if (speechRef.current && "speechSynthesis" in window) window.speechSynthesis.cancel(); };
  }, []);

  useEffect(() => { if (guideStep !== null) guideRef.current?.focus(); }, [guideStep]);

  useEffect(() => {
    if (!user) return undefined;
    let active = true;
    apiRequest("/api/push/config").then((config) => { if (active) setPushConfigured(Boolean(config.enabled && config.publicKey)); }).catch(() => {});
    if (pushSupported) apiRequest("/api/push/subscriptions", { auth: true }).then(async (data) => {
      if (!active) return;
      const registration = await navigator.serviceWorker.getRegistration();
      if (!registration) return;
      const local = await registration.pushManager.getSubscription();
      const records = Array.isArray(data.subscriptions) ? data.subscriptions : [];
      const current = local && records.find((item) => item.endpoint === local.endpoint);
      setPushEnabled(Boolean(current)); setPushSubscriptionId(current?.id || null);
    }).catch(() => {});
    return () => { active = false; };
  }, [user, pushSupported]);

  useEffect(() => {
    const expire = () => { setUser(null); setProfileOpen(false); };
    window.addEventListener("krikbuzz:session-expired", expire);
    return () => window.removeEventListener("krikbuzz:session-expired", expire);
  }, []);

  useEffect(() => {
    let alive = true;
    if (!getToken()) return () => { alive = false; };
    getCurrentUser().then((current) => { if (alive) setUser(current); }).catch((error) => {
      if (error.status === 401) clearToken();
      if (alive && error.status !== 401) setMatchError(friendlyError(error));
    }).finally(() => { if (alive) setAuthLoading(false); });
    return () => { alive = false; };
  }, []);

  const loadMatches = useCallback(async () => {
    setMatchLoading(true); setMatchError("");
    try {
      const data = await apiRequest("/api/matches");
      const list = Array.isArray(data.matches) ? data.matches : [];
      const requestedMatch = new URLSearchParams(window.location.search).get("match");
      setMatches(list);
      setMatch((current) => list.find((item) => item.id === requestedMatch) || list.find((item) => item.id === current?.id) || list.find((item) => item.status === "LIVE") || list[0] || null);
    } catch (error) { setMatchError(friendlyError(error)); }
    finally { setMatchLoading(false); }
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (user) void loadMatches(); }, [user, loadMatches]);

  useEffect(() => {
    if (!user || !matchId) return undefined;
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSummaryState("loading");
    summaryStateRef.current = "loading";
    const load = () => apiRequest(`/api/matches/${encodeURIComponent(matchId)}/summaries`).then((data) => {
      if (active) { const rows = Array.isArray(data.summaries) ? data.summaries : []; const nextState = rows.some((row) => row.status === "PENDING" || row.status === "PROCESSING") ? "loading" : "ready"; setSummaries(rows); setSummaryState(nextState); summaryStateRef.current = nextState; }
    }).catch((error) => { if (active) { const message = friendlyError(error); setSummaryState(message); summaryStateRef.current = message; } });
    void load();
    const timer = window.setInterval(() => { if (summaryStateRef.current === "loading") void load(); }, 5000);
    return () => { active = false; window.clearInterval(timer); };
  }, [user, matchId, match?.currentInnings]);

  useEffect(() => {
    if (!user || !matchId) return undefined;
    let alive = true;
    lastSeq.current = 0;
    earlyCommentary.current.clear();
    apiRequest(`/api/matches/${encodeURIComponent(matchId)}/balls?since=0`).then((data) => {
      if (!alive) return;
      const initial = (Array.isArray(data.balls) ? data.balls : []).map((ball) => {
        const commentary = earlyCommentary.current.get(Number(ball.seq));
        return commentary ? { ...ball, commentary: commentary.commentary, commentaryStatus: commentary.commentaryStatus } : ball;
      });
      setBalls(initial);
      lastSeq.current = initial.reduce((max, ball) => Math.max(max, Number(ball.seq) || 0), 0);
      setHistoryMatchId(matchId);
    }).catch((error) => { if (alive) { setMatchError(friendlyError(error)); setHistoryMatchId(matchId); } });
    return () => { alive = false; };
  }, [user, matchId]);

  useEffect(() => {
    if (!user || !matchId || historyMatchId !== matchId) return undefined;
    let active = true;
    let timer;
    let attempt = 0;
    let socket;
    const connect = () => {
      if (!active) return;
      setConnection(attempt ? "reconnecting" : "connecting");
      try { socket = new WebSocket(`${apiUrl.replace(/^http/, "ws")}/ws?matchId=${encodeURIComponent(matchId)}&since=${lastSeq.current}`); }
      catch { schedule(); return; }
      socketRef.current = socket;
      socket.onopen = () => { attempt = 0; if (active) setConnection("live"); };
      socket.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.matchId && data.matchId !== matchId) return;
          if (data.type === "ball" && Number.isSafeInteger(Number(data.seq))) {
            const seq = Number(data.seq); lastSeq.current = Math.max(lastSeq.current, seq);
            if (Number.isInteger(Number(data.inningsNumber))) setMatch((previous) => previous && Number(data.inningsNumber) > previous.currentInnings ? { ...previous, currentInnings: Number(data.inningsNumber) } : previous);
            setBalls((prev) => {
              const index = prev.findIndex((item) => Number(item.seq) === seq);
              if (index >= 0) return prev.map((item, i) => i === index ? { ...item, ...data } : item);
              return [...prev, data];
            });
          } else if (data.type === "commentary" && Number.isSafeInteger(Number(data.seq))) {
            earlyCommentary.current.set(Number(data.seq), data);
            setBalls((prev) => {
              const found = prev.some((item) => Number(item.seq) === Number(data.seq));
              return found ? prev.map((item) => Number(item.seq) === Number(data.seq) ? { ...item, commentary: data.commentary, commentaryStatus: data.commentaryStatus } : item) : prev;
            });
          } else if (data.type === "chat" && data.id) {
            setChat((prev) => { if (chatIds.current.has(data.id)) return prev; chatIds.current.add(data.id); return [...prev, data].slice(-150); });
          }
        } catch { /* malformed events are ignored; the stream remains usable */ }
      };
      socket.onerror = () => { if (active) setConnection("reconnecting"); };
      socket.onclose = () => { if (active) schedule(); };
    };
    const schedule = () => { if (!active) return; attempt += 1; setConnection(attempt > 5 ? "offline" : "reconnecting"); timer = window.setTimeout(connect, Math.min(30000, 1000 * (2 ** Math.min(attempt - 1, 5)))); };
    connect();
    return () => { active = false; window.clearTimeout(timer); if (socket) { socket.onclose = null; socket.close(); } if (socketRef.current === socket) socketRef.current = null; };
  }, [user, matchId, historyMatchId]);

  const currentBalls = useMemo(() => match && historyMatchId === matchId ? balls.filter((ball) => Number(ball.inningsNumber) === Number(match.currentInnings)) : [], [balls, match, historyMatchId, matchId]);
  const stats = useMemo(() => {
    const runs = currentBalls.reduce((sum, ball) => sum + (Number(ball.totalRuns) || 0), 0);
    const wickets = currentBalls.filter((ball) => ball.isWicket).length;
    const legal = currentBalls.filter((ball) => ball.isLegalDelivery).length;
    const batters = new Map(); const bowlers = new Map();
    currentBalls.forEach((ball) => { if (ball.batter) batters.set(ball.batter, (batters.get(ball.batter) || 0) + (Number(ball.runsOffBat) || 0)); if (ball.bowler) { const old = bowlers.get(ball.bowler) || { runs: 0, wickets: 0 }; old.runs += Number(ball.totalRuns) || 0; old.wickets += ball.isWicket ? 1 : 0; bowlers.set(ball.bowler, old); } });
    return { runs, wickets, legal, overs: `${Math.floor(legal / 6)}.${legal % 6}`, rate: legal ? (runs * 6 / legal).toFixed(2) : "0.00", batters: [...batters].map(([name, value]) => ({ name, runs: value })).sort((a, b) => b.runs - a.runs), bowlers: [...bowlers].map(([name, value]) => ({ name, ...value })).sort((a, b) => b.wickets - a.wickets || a.runs - b.runs) };
  }, [currentBalls]);
  const latest = [...currentBalls].sort((a, b) => b.seq - a.seq)[0];
  const deliveries = useMemo(() => historyMatchId === matchId ? [...balls].sort((a, b) => b.seq - a.seq) : [], [balls, historyMatchId, matchId]);
  const displayedBalls = showAllBalls ? deliveries : deliveries.slice(0, 12);
  const nextOver = currentBalls.reduce((max, ball) => Math.max(max, Number(ball.overNumber) || 0), 0) + (currentBalls.length ? 1 : 1);

  useEffect(() => {
    if (!user || !match || historyMatchId !== matchId) return;
    const snapshot = { match: { id: match.id, teamA: match.teamA, teamB: match.teamB, status: match.status, currentInnings: match.currentInnings }, stats, deliveries: deliveries.slice(0, 12), savedAt: new Date().toISOString() };
    void saveOfflineScorecard(snapshot).then(() => setOfflineSnapshot(snapshot)).catch(() => {});
  }, [user, match, matchId, historyMatchId, stats, deliveries]);

  const loadLeaderboard = useCallback(async () => {
    if (!matchId) return;
    setLeaderboardState("loading");
    try { const data = await apiRequest(`/api/matches/${encodeURIComponent(matchId)}/leaderboard`); setLeaderboard(Array.isArray(data.leaderboard) ? data.leaderboard : []); setLeaderboardState("ready"); }
    catch (error) { setLeaderboardState(friendlyError(error)); }
  }, [matchId]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (user && matchId) void loadLeaderboard(); }, [user, matchId, loadLeaderboard]);
  useEffect(() => {
    if (!matchId || !currentBalls.length) return;
    const currentOver = Math.max(...currentBalls.map((ball) => Number(ball.overNumber) || 0));
    const previous = leaderboardOver.current;
    if (previous?.matchId === matchId && currentOver > previous.over) void loadLeaderboard();
    leaderboardOver.current = { matchId, over: currentOver };
  }, [currentBalls, matchId, loadLeaderboard]);

  useEffect(() => {
    if (!user || !matchId) return undefined;
    let active = true; chatIds.current.clear();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setChatState("loading");
    apiRequest(`/api/matches/${encodeURIComponent(matchId)}/chat?limit=50`, { auth: true }).then((data) => {
      if (!active) return;
      const items = Array.isArray(data.messages) ? data.messages : [];
      items.forEach((item) => chatIds.current.add(item.id)); setChat(items); setChatState("ready");
    }).catch((error) => { if (active) setChatState(friendlyError(error)); });
    return () => { active = false; };
  }, [user, matchId]);
  useEffect(() => { chatEndRef.current?.scrollIntoView({ block: "end", behavior: "smooth" }); }, [chat]);
  useEffect(() => { askEndRef.current?.scrollIntoView({ block: "end", behavior: "smooth" }); }, [conversation, asking]);

  const onAuthenticated = (nextUser) => {
    setUser(nextUser);
    navigate("/", { replace: true });
    let completed = false;
    try { completed = window.localStorage.getItem(`krikbuzz:onboarding:${nextUser.id}`) === "complete"; } catch { /* Storage may be blocked. */ }
    setGuideStep(completed ? null : 0);
  };
  const onLogout = async () => { try { await logout(); } catch { clearToken(); } setUser(null); setMatch(null); setProfileOpen(false); setGuideStep(null); navigate("/welcome", { replace: true }); };
  const submitPrediction = async (event) => {
    event.preventDefault(); if (!match || !predictionBucket) return;
    setPredictionState({ loading: true, message: "", error: false });
    try { await apiRequest(`/api/matches/${encodeURIComponent(match.id)}/predictions`, { method: "POST", auth: true, body: { innings: match.currentInnings, over: nextOver, bucket: predictionBucket } }); setPredictionState({ loading: false, message: `Prediction saved for over ${nextOver}.`, error: false }); setPredictionBucket(""); }
    catch (error) { setPredictionState({ loading: false, message: friendlyError(error), error: true }); }
  };
  const sendChat = async (event) => {
    event.preventDefault(); const text = chatText.trim(); if (!text || chatSending || !match) return;
    setChatSending(true); setChatError("");
    try { const data = await apiRequest(`/api/matches/${encodeURIComponent(match.id)}/chat`, { method: "POST", auth: true, body: { text } }); const message = data.chatMessage; if (message && !chatIds.current.has(message.id)) { chatIds.current.add(message.id); setChat((prev) => [...prev, message].slice(-150)); } setChatText(""); }
    catch (error) { setChatError(friendlyError(error)); }
    finally { setChatSending(false); }
  };
  const askMatch = async (event) => {
    event.preventDefault(); const text = question.trim(); if (text.length < 3 || !match || asking) return;
    setAsking(true); setAskError("");
    try { const data = await apiRequest(`/api/matches/${encodeURIComponent(match.id)}/ask`, { method: "POST", auth: true, body: { question: text } }); setConversation((prev) => [...prev, { role: "user", text }, { role: "assistant", text: data.answer }]); setQuestion((current) => current === text ? "" : current); }
    catch (error) { setAskError(friendlyError(error)); }
    finally { setAsking(false); }
  };
  const startVoiceInput = () => {
    if (recognitionRef.current || asking) return;
    const Recognition = getSpeechRecognition(window);
    if (!Recognition) { setVoiceState("error"); setVoiceNote("Voice input is unavailable in this browser. You can still type your question."); return; }
    if (!isVoiceSecureContext(window)) { setVoiceState("error"); setVoiceNote("Voice input needs HTTPS, or localhost during development. You can still type your question."); return; }
    try {
      const recognition = new Recognition();
      recognition.lang = voiceLanguage;
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;
      voiceCanceledRef.current = false;
      voiceDraftRef.current = question.trim();
      voiceTranscriptRef.current = "";
      setVoiceInterim("");
      setVoiceState("requesting_permission");
      setVoiceNote("Allow microphone access if your browser asks.");
      recognition.onstart = () => { setVoiceState("listening"); setVoiceNote("Listening. Your transcript stays editable; submit it when ready."); };
      recognition.onresult = (event) => {
        let finalText = "";
        let interimText = "";
        for (let index = 0; index < event.results.length; index += 1) {
          const result = event.results[index];
          const text = result?.[0]?.transcript || "";
          if (result.isFinal) finalText += `${text} `;
          else interimText += `${text} `;
        }
        const transcript = `${voiceDraftRef.current}${voiceDraftRef.current && finalText ? " " : ""}${finalText}${interimText}`.trim().slice(0, 500);
        voiceTranscriptRef.current = transcript;
        setQuestion(transcript);
        setVoiceInterim(interimText.trim());
      };
      recognition.onerror = (event) => {
        setVoiceState(event.error === "aborted" ? "idle" : "error");
        setVoiceNote(event.error === "aborted" && voiceCanceledRef.current ? "Recording cancelled." : getVoiceErrorMessage(event.error));
        setVoiceInterim("");
        if (recognitionRef.current === recognition) recognitionRef.current = null;
      };
      recognition.onend = () => {
        if (recognitionRef.current === recognition) recognitionRef.current = null;
        setVoiceState((current) => current === "requesting_permission" || current === "listening" ? "idle" : current);
        setVoiceInterim("");
        if (!voiceCanceledRef.current && voiceTranscriptRef.current.trim()) setVoiceNote("Transcript ready. Edit it if needed, then submit your question.");
      };
      recognitionRef.current = recognition;
      recognition.start();
    } catch (error) {
      recognitionRef.current = null;
      setVoiceState("error");
      setVoiceNote(error?.name === "NotAllowedError" ? getVoiceErrorMessage("not-allowed") : getVoiceErrorMessage("audio-capture"));
    }
  };
  const stopVoiceInput = () => {
    if (!recognitionRef.current) return;
    setVoiceState("processing");
    setVoiceNote("Finishing your transcript…");
    try { recognitionRef.current.stop(); } catch { recognitionRef.current = null; setVoiceState("idle"); }
  };
  const cancelVoiceInput = () => {
    voiceCanceledRef.current = true;
    setQuestion(voiceDraftRef.current);
    setVoiceInterim("");
    try { recognitionRef.current?.abort(); } catch { /* Browser may have already stopped. */ }
    recognitionRef.current = null;
    setVoiceState("idle");
    setVoiceNote("Recording cancelled.");
  };
  const toggleReadAloud = (key, text) => {
    if (!("speechSynthesis" in window) || !("SpeechSynthesisUtterance" in window)) return;
    if (speakingMessage === key) { window.speechSynthesis.cancel(); speechRef.current = null; setSpeakingMessage(null); return; }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    speechRef.current = utterance;
    utterance.onend = () => { speechRef.current = null; setSpeakingMessage(null); };
    utterance.onerror = () => { speechRef.current = null; setSpeakingMessage(null); };
    setSpeakingMessage(key);
    window.speechSynthesis.speak(utterance);
  };
  const guideSteps = [
    { title: "Explore the match", text: "Your demo scorecard and innings totals update from saved deliveries in real time." },
    { title: "Follow every delivery", text: "Read ball-by-ball results and commentary, then inspect earlier deliveries." },
    { title: "Make an over prediction", text: "Choose a runs range before an over begins. The server checks whether it is still open." },
    { title: "Join the fan zone", text: "Share a thought with other fans. Messages are moderated before they appear." },
    { title: "Ask the match", text: "Ask a match-data question by typing or, in supported browsers, by voice." }
  ];
  const finishGuide = () => {
    try { window.localStorage.setItem(`krikbuzz:onboarding:${user.id}`, "complete"); } catch { /* Storage may be blocked; this session can still continue. */ }
    setGuideStep(null);
  };
  const trapGuideFocus = (event) => {
    if (event.key !== "Tab" || !guideRef.current) return;
    const controls = [...guideRef.current.querySelectorAll("button:not(:disabled)")];
    if (!controls.length) return;
    const first = controls[0]; const last = controls[controls.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  };
  const togglePushNotifications = async () => {
    setPushBusy(true); setPushNote("");
    try {
      if (!pushSupported) throw new Error("Push notifications are not supported by this browser.");
      if (!pushConfigured) throw new Error("Wicket alerts are not configured on this server.");
      const registration = await navigator.serviceWorker.getRegistration() || await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const local = await registration.pushManager.getSubscription();
      if (pushEnabled && local) {
        let recordId = pushSubscriptionId;
        if (!recordId) {
          const saved = await apiRequest("/api/push/subscriptions", { method: "POST", auth: true, body: { ...local.toJSON(), matchId: matchId || null } });
          recordId = saved.subscription.id;
        }
        await apiRequest(`/api/push/subscriptions/${encodeURIComponent(recordId)}`, { method: "DELETE", auth: true });
        await local.unsubscribe(); setPushEnabled(false); setPushSubscriptionId(null); setPushNote("Wicket alerts disabled on this device."); return;
      }
      const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
      if (permission !== "granted") throw new Error("Notification permission was not granted.");
      const config = await apiRequest("/api/push/config");
      const decode = (key) => { const base64 = key.replace(/-/g, "+").replace(/_/g, "/"); return Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")), (char) => char.charCodeAt(0)); };
      const subscription = local || await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decode(config.publicKey) });
      const saved = await apiRequest("/api/push/subscriptions", { method: "POST", auth: true, body: { ...subscription.toJSON(), matchId: matchId || null } });
      setPushEnabled(true); setPushSubscriptionId(saved.subscription.id); setPushNote("Wicket alerts enabled for this device.");
    } catch (error) { setPushNote(friendlyError(error)); }
    finally { setPushBusy(false); }
  };

  if (authLoading) return <div className="auth-wait" role="status"><span className="spinner" /> Restoring your session…</div>;
  if (!user && offlineLoading) return <div className="auth-wait" role="status"><span className="spinner" /> Checking saved scorecard…</div>;
  if (!user && offlineSnapshot) return <main className="auth-shell"><section className="auth-card offline-scorecard"><span className="eyebrow">{offlineSnapshot.match.id === "demo" ? "DEMO SIMULATION · SAVED SCORECARD" : "Saved scorecard · offline"}</span><h1>{offlineSnapshot.match.teamA} vs {offlineSnapshot.match.teamB}</h1><p>Last saved {new Date(offlineSnapshot.savedAt).toLocaleString()}</p><div className="score-result"><strong>{offlineSnapshot.stats.runs}/{offlineSnapshot.stats.wickets}</strong><span>{offlineSnapshot.stats.overs} overs · innings {offlineSnapshot.match.currentInnings}</span></div><ol className="delivery-list">{offlineSnapshot.deliveries.map((ball) => <li key={ball.id || ball.seq}><b>{ball.overNumber}.{ball.deliveryNumber}</b> {ball.batter} · {ballText(ball)}{ball.commentary ? ` — ${ball.commentary}` : ""}</li>)}</ol><p role="status">{isOnline ? "This saved scorecard is available while match data reconnects." : "You are offline. This scorecard may be out of date."}</p><button className="button primary" onClick={() => setOfflineSnapshot(null)}>Sign in</button></section></main>;
  if (!user) {
    if (location.pathname === "/signup") return <Signup onSignup={onAuthenticated} onSwitchToLogin={() => navigate("/login")} />;
    if (location.pathname === "/login") return <Login onLogin={onAuthenticated} onSwitchToSignup={() => navigate("/signup")} />;
    return <Welcome onGetStarted={() => navigate("/signup")} onSignIn={() => navigate("/login")} />;
  }

  const connectionText = { live: "SOCKET LIVE", connecting: "CONNECTING", reconnecting: "RECONNECTING", offline: "OFFLINE" }[connection];
  const nav = [["overview", "Overview"], ["commentary", "Live match"], ["predictions", "Predictions"], ["leaderboard", "Leaderboard"], ["fan-zone", "Fan zone"], ["ask-match", "Ask the match"]];
  return <div className="app-shell">
    {guideStep !== null && <div className="guide-backdrop"><section ref={guideRef} tabIndex={-1} onKeyDown={trapGuideFocus} className="guide-dialog" role="dialog" aria-modal="true" aria-labelledby="guide-title"><div className="guide-kicker"><span>GETTING STARTED</span><span>{guideStep + 1} / {guideSteps.length}</span></div><div className="guide-progress"><span style={{ width: `${((guideStep + 1) / guideSteps.length) * 100}%` }} /></div><span className="guide-step-icon"><Check size={18} /></span><h2 id="guide-title">{guideSteps[guideStep].title}</h2><p>{guideSteps[guideStep].text}</p><div className="guide-actions"><button className="text-button" onClick={finishGuide}>Skip guide</button><div><button className="button secondary" disabled={guideStep === 0} onClick={() => setGuideStep((step) => step - 1)}><ChevronLeft size={15} /> Back</button>{guideStep < guideSteps.length - 1 ? <button className="button primary" onClick={() => setGuideStep((step) => step + 1)}>Next <ChevronRight size={15} /></button> : <button className="button primary" onClick={finishGuide}>Finish <Check size={15} /></button>}</div></div></section></div>}
    <header className="topbar"><a className="brand" href="#overview" aria-label="Krikbuzz Live home"><span className="brand-mark"><Activity size={20} /></span><span className="brand-name">KRikBUZZ <b>LIVE</b></span></a>
      <nav className={`main-nav ${menuOpen ? "is-open" : ""}`} aria-label="Main navigation">{nav.map(([id, label]) => <a key={id} href={`#${id}`} onClick={() => setMenuOpen(false)}>{label}</a>)}</nav>
      <div className="topbar-actions"><span className={`connection ${connection}`}><i />{connectionText}</span>{installPrompt && <button className="text-button" onClick={async () => { await installPrompt.prompt(); setInstallPrompt(null); }}>Install app</button>}<button className="profile-trigger" onClick={() => setProfileOpen((open) => !open)} aria-expanded={profileOpen} aria-label="Open user profile"><span>{user.name?.slice(0, 1)?.toUpperCase() || "F"}</span><span className="profile-name">{user.name}</span></button><button className="icon-button mobile-menu" aria-label={menuOpen ? "Close menu" : "Open menu"} onClick={() => setMenuOpen((open) => !open)}>{menuOpen ? <X size={19} /> : <Menu size={19} />}</button>
      {profileOpen && <div className="profile-popover"><strong>{user.name}</strong><span>{user.email}</span><em>{user.role || "FAN"}</em><button className="text-button" onClick={() => { setGuideStep(0); setProfileOpen(false); }}>Replay getting started</button>{pushSupported ? <><button className="text-button push-toggle" disabled={pushBusy || !pushConfigured} onClick={togglePushNotifications}><Bell size={15} />{pushBusy ? "Updating alerts…" : pushEnabled ? "Disable wicket alerts" : "Enable wicket alerts"}</button><span className="push-note" role="status">{pushNote || (!pushConfigured ? "Wicket alerts are not configured on this server." : pushEnabled ? "Wicket alerts are on for this device." : "Wicket alerts are off for this device.")}</span></> : <span className="push-note">Push notifications are not supported by this browser.</span>}<button className="text-button danger-text" onClick={onLogout}><LogOut size={15} /> Sign out</button></div>}</div>
    </header>
    <main className="dashboard-layout" id="overview">
      <section className="page-heading"><div><div className="eyebrow">Your cricket universe</div><h1>Match centre</h1><p>Follow every delivery, insight and fan moment.</p></div><div className="match-picker-wrap">{matches.length > 1 && <label className="sr-only" htmlFor="match-select">Choose match</label>}<select id="match-select" value={match?.id || ""} onChange={(e) => setMatch(matches.find((m) => m.id === e.target.value) || null)} disabled={!matches.length}>{matches.length ? matches.map((item) => <option key={item.id} value={item.id}>{item.id === "demo" ? "DEMO · " : ""}{item.teamA} vs {item.teamB} · {item.status}</option>) : <option value="">No match available</option>}</select></div></section>
      {matchLoading && !match ? <section className="panel loading-panel" role="status"><span className="spinner" /> Loading match centre…</section> : matchError && !match ? <section className="panel error-panel" role="alert"><strong>Match centre unavailable</strong><p>{matchError}</p><button className="button secondary" onClick={loadMatches}><RefreshCw size={15} /> Try again</button></section> : !match ? <section className="panel empty-panel"><div className="empty-icon"><Activity /></div><h2>No matches available</h2><p>There are no matches in the match centre yet. Check back when a match is added.</p></section> : <>
        <section className="match-card" aria-label="Current match score"><div className="match-card-top"><div><span className="match-label">{match.id === "demo" ? `DEMO SIMULATION · ${match.status === "COMPLETED" ? "COMPLETED" : "GENERATED CRICKET DATA"}` : match.status === "COMPLETED" ? "COMPLETED MATCH" : match.status === "LIVE" ? "LIVE STATUS · DATA SOURCE UNVERIFIED" : "UPCOMING MATCH"}</span><h2>{match.teamA} <small>vs</small> {match.teamB}</h2></div><span className={`status-badge ${match.status === "LIVE" ? "live" : ""}`}><i />{match.status === "COMPLETED" ? "COMPLETED" : match.id === "demo" ? "DEMO" : match.status === "LIVE" ? "LIVE · UNVERIFIED" : "UPCOMING"}</span></div>
          <div className="score-main"><div className="score-team"><span className="team-code">{match.teamA?.slice(0, 3)?.toUpperCase()}</span><strong>{match.teamA}</strong></div><div className="score-result"><strong>{stats.runs}<span>/</span>{stats.wickets}</strong><span>{stats.overs} overs</span></div><div className="score-team align-right"><strong>{match.teamB}</strong><span className="team-code">{match.teamB?.slice(0, 3)?.toUpperCase()}</span></div></div>
          <div className="score-bottom"><span>Innings {match.currentInnings}</span><span>Run rate <b>{stats.rate}</b></span><span>Latest <b>{latest ? `${latest.overNumber}.${latest.deliveryNumber} · ${ballText(latest)}` : "—"}</b></span></div></section>
        <section className="stats-grid" aria-label="Innings statistics"><Stat label="Runs" value={stats.runs} sub="Current innings" /><Stat label="Wickets" value={stats.wickets} sub="Fallen" accent="danger" /><Stat label="Overs" value={stats.overs} sub="Legal deliveries" /><Stat label="Run rate" value={stats.rate} sub="Runs per over" accent="green" /></section>
        <div className="content-grid">
          <section className="panel commentary-panel" id="commentary"><PanelHeader title="Live commentary" subtitle="Ball-by-ball match updates" action={<span className={`connection compact ${connection}`}><i />{connectionText}</span>} />
            {matchLoading && !balls.length ? <div className="inline-loading"><span className="spinner" /> Loading deliveries…</div> : !displayedBalls.length ? <Empty title="No deliveries yet" text="Commentary will appear here as this match progresses." /> : <div className="feed-list" aria-live="polite">{displayedBalls.map((ball) => <article className="feed-item" key={`${ball.inningsNumber}-${ball.seq}`}><div className="feed-over">{ball.overNumber}.{ball.deliveryNumber}</div><div className="feed-content"><div className="feed-result-row"><div><strong className="feed-player">{ball.batter || "Batter unavailable"}</strong><span className="feed-versus"> to {ball.bowler || "Bowler unavailable"}</span></div><span className={`feed-result ${ball.isWicket ? "wicket" : [4, 6].includes(Number(ball.runsOffBat)) ? "boundary" : ""}`}>{ballText(ball)}</span></div><div className="feed-commentary">{ball.commentary || (ball.commentaryStatus === "PENDING" ? <span className="pending"><span className="spinner tiny" /> Commentary pending</span> : ball.commentaryStatus === "FAILED" ? <span className="muted">Commentary unavailable</span> : <span className="muted">No commentary for this delivery</span>)}</div><div className="feed-meta">{ball.isWicket ? <span className="danger-text">Wicket</span> : ball.extraType ? <span>{ball.extraType.replace("_", " ")}{ball.extras ? ` · ${ball.extras} extra` : ""}</span> : <span>{ball.isLegalDelivery ? "Legal delivery" : "Extra delivery"}</span>}{ball.commentaryStatus === "FAILED" && ball.commentary && <span className="fallback-label">Fallback commentary</span>}{ball.commentaryStatus === "GENERATED" && <span className="ai-label">AI commentary</span>}<span>Sequence {ball.seq}</span></div></div></article>)}</div>}
            {deliveries.length > 12 && <button className="show-more" onClick={() => setShowAllBalls((value) => !value)}>{showAllBalls ? <><ArrowUpRight size={15} /> Show recent deliveries</> : <><ArrowDown size={15} /> Inspect previous deliveries ({deliveries.length - 12} more)</>}</button>}
          </section>
          <section className="panel player-panel"><PanelHeader title="Innings leaders" subtitle="Calculated from recorded deliveries" />{stats.batters.length ? <div className="mini-list"><h3>Top batters</h3>{stats.batters.slice(0, 4).map((batter, index) => <div className="batter-row" key={batter.name}><span className="rank-chip">{index + 1}</span><div className="batter-info"><strong>{batter.name}</strong><span>Current innings</span></div><b>{batter.runs}<small> runs</small></b></div>)}</div> : <Empty title="Batting stats unavailable" text="Player totals will appear after deliveries are recorded." />}{stats.bowlers.length > 0 && <div className="mini-list bowlers"><h3>Top bowlers</h3>{stats.bowlers.slice(0, 3).map((bowler) => <div className="batter-row" key={bowler.name}><span className="rank-chip bowler-chip"><Activity size={14} /></span><div className="batter-info"><strong>{bowler.name}</strong><span>{bowler.runs} runs conceded</span></div><b>{bowler.wickets}<small> wkts</small></b></div>)}</div>}</section>
        </div>
        <div className="feature-grid">
          <section className="panel innings-summary"><PanelHeader title="Innings recap" subtitle="Saved summary from recorded deliveries" action={<Sparkles size={17} className="panel-icon" />} />{summaryState === "loading" ? <div className="inline-loading"><span className="spinner" /> Loading recap…</div> : summaries.length ? summaries.slice(0, 1).map((item) => <article key={item.inningsNumber}><div className="summary-innings">Innings {item.inningsNumber} · {item.status === "GENERATED" ? "AI summary" : item.status === "FAILED" ? "Verified fallback" : item.status.toLowerCase()}</div><p>{item.summary}</p>{Array.isArray(item.highlights) && <ul>{item.highlights.slice(0, 3).map((highlight, index) => <li key={`${item.inningsNumber}-${index}`}>{highlight}</li>)}</ul>}</article>) : <Empty title="No completed innings yet" text="A recap will appear after an innings ends." />}</section>
          <section className="panel" id="predictions"><PanelHeader title="Over prediction" subtitle={`Pick the runs in innings ${match.currentInnings}, over ${nextOver}`} action={<Trophy size={17} className="panel-icon" />} /><p className="panel-copy">Choose a runs range before the over starts. Exact picks earn 10 points; adjacent picks earn 3.</p><form onSubmit={submitPrediction}><div className="bucket-row" role="group" aria-label="Predicted runs">{buckets.map((bucket) => <button key={bucket} type="button" className={`bucket ${predictionBucket === bucket ? "selected" : ""}`} aria-pressed={predictionBucket === bucket} onClick={() => { setPredictionBucket(bucket); setPredictionState({ loading: false, message: "", error: false }); }}>{bucket}<small>runs</small></button>)}</div><button className="button primary full" disabled={!predictionBucket || predictionState.loading || match.status !== "LIVE"}>{predictionState.loading ? <><span className="spinner tiny" /> Saving…</> : "Submit prediction"}</button></form>{match.status !== "LIVE" && <p className="inline-note">Predictions are available while the match is live.</p>}{predictionState.message && <p className={predictionState.error ? "form-error" : "form-success"} role="status">{predictionState.message}</p>}</section>
          <section className="panel" id="leaderboard"><PanelHeader title="Leaderboard" subtitle="Match prediction rankings" action={<button className="icon-button small" aria-label="Refresh leaderboard" onClick={loadLeaderboard}><RefreshCw size={15} /></button>} />{leaderboardState === "loading" || leaderboardState === "idle" ? <div className="inline-loading"><span className="spinner" /> Loading leaderboard…</div> : typeof leaderboardState === "string" && leaderboardState !== "ready" ? <div className="inline-error" role="alert">{leaderboardState}<button className="text-button" onClick={loadLeaderboard}>Retry</button></div> : leaderboard.length ? <div className="leaderboard-wrap"><table><thead><tr><th>Rank</th><th>Fan</th><th>Points</th><th className="optional-col">Correct</th></tr></thead><tbody>{leaderboard.slice(0, 10).map((row) => <tr key={row.userId} className={row.userId === user.id ? "current-user" : ""}><td><span className={`rank-num ${row.rank <= 3 ? "medal" : ""}`}>{row.rank}</span></td><td><strong>{row.name}</strong>{row.userId === user.id && <small className="you-tag">YOU</small>}</td><td className="points-cell">{row.totalPoints}</td><td className="optional-col">{row.correctPredictions}/{row.totalPredictions}</td></tr>)}</tbody></table></div> : <Empty title="No rankings yet" text="Fan rankings will appear after predictions are scored." />}</section>
        </div>
        <div className="feature-grid lower-grid">
          <section className="panel chat-panel" id="fan-zone"><PanelHeader title="Fan zone" subtitle="Match chat, moderated for everyone" action={<MessageCircle size={17} className="panel-icon" />} /><div className="chat-stream" aria-label="Fan chat messages" aria-live="polite">{chatState === "loading" ? <div className="inline-loading"><span className="spinner" /> Loading chat…</div> : chatState !== "ready" ? <div className="inline-error" role="alert">{chatState}<button className="text-button" onClick={() => { if (match) { setChatState("loading"); apiRequest(`/api/matches/${encodeURIComponent(match.id)}/chat?limit=50`, { auth: true }).then((data) => { setChat(data.messages || []); setChatState("ready"); }).catch((error) => setChatState(friendlyError(error))); } }}>Retry</button></div> : !chat.length ? <Empty title="Be the first to chat" text="Share a thought about the match with other fans." /> : chat.map((message) => <div className={`chat-message ${message.userId === user.id ? "own" : ""}`} key={message.id}><span className="chat-avatar">{message.userName?.slice(0, 1)?.toUpperCase() || "F"}</span><div><div className="chat-meta"><strong>{message.userName}</strong><time>{timeLabel(message.createdAt)}</time></div><p>{message.text}</p></div></div>)}<div ref={chatEndRef} /></div><form className="chat-form" onSubmit={sendChat}><label className="sr-only" htmlFor="chat-input">Write a fan chat message</label><input id="chat-input" value={chatText} onChange={(event) => { setChatText(event.target.value.slice(0, 500)); setChatError(""); }} maxLength={500} placeholder="Say something about the match…" /><span className="char-count">{chatText.length}/500</span><button className="button primary send-button" disabled={!chatText.trim() || chatSending} aria-label="Send chat message">{chatSending ? <span className="spinner tiny" /> : <Send size={16} />}</button></form>{chatError && <p className="form-error" role="alert">{chatError}</p>}<div className="moderation-note"><ShieldCheck size={14} /> Messages are reviewed before they appear.</div></section>
          <section className="panel ask-panel" id="ask-match"><PanelHeader title="Ask the match" subtitle="Get answers grounded in match data" action={<Sparkles size={17} className="panel-icon" />} /><div className="ask-stream">{!conversation.length && <div className="ask-welcome"><span className="ask-spark"><Sparkles size={18} /></span><strong>Curious about the game?</strong><p>Ask a question and get an answer from the match data.</p><div className="suggestions">{suggestions.map((item) => <button key={item} type="button" onClick={() => setQuestion(item)}>{item}</button>)}</div></div>}{conversation.map((item, index) => <div className={`ask-message ${item.role}`} key={`${item.role}-${index}`}><span>{item.role === "assistant" ? <Sparkles size={14} /> : user.name?.slice(0, 1)?.toUpperCase()}</span><p>{item.text}</p>{item.role === "assistant" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window && <button className="read-aloud" type="button" onClick={() => toggleReadAloud(index, item.text)} aria-label={speakingMessage === index ? "Stop reading answer aloud" : "Read answer aloud"}>{speakingMessage === index ? <VolumeX size={14} /> : <Volume2 size={14} />}</button>}</div>)}{asking && <div className="ask-message assistant"><span><Sparkles size={14} /></span><p className="pending"><span className="spinner tiny" /> Looking at the match…</p></div>}{askError && <p className="form-error" role="alert">{askError}</p>}<div ref={askEndRef} /></div><form className="ask-form" onSubmit={askMatch}><label className="sr-only" htmlFor="ask-input">Ask a question about this match</label><input id="ask-input" value={question} onChange={(event) => setQuestion(event.target.value.slice(0, 500))} maxLength={500} minLength={3} placeholder="Ask about the match…" disabled={asking} /><select className="voice-language" value={voiceLanguage} onChange={(event) => setVoiceLanguage(event.target.value)} aria-label="Voice recognition language"><option value="en-IN">English (India)</option><option value="en-US">English (US)</option><option value="hi-IN">Hindi</option><option value="en-GB">English (UK)</option></select>{voiceState === "listening" || voiceState === "requesting_permission" ? <button className="icon-button voice-button is-listening" type="button" onClick={stopVoiceInput} aria-label="Stop voice recording"><Mic size={16} /></button> : <button className="icon-button voice-button" type="button" onClick={startVoiceInput} aria-label="Start voice recording" disabled={asking || !getSpeechRecognition(window) || !isVoiceSecureContext(window)} title={!getSpeechRecognition(window) ? "Voice input is unavailable in this browser" : !isVoiceSecureContext(window) ? "Voice input needs HTTPS or localhost" : "Speak your question"}><Mic size={16} /></button>}<button className="button primary send-button" disabled={question.trim().length < 3 || asking} aria-label="Ask the match">{asking ? <span className="spinner tiny" /> : <Send size={16} />}</button></form>{voiceState === "listening" && <p className="voice-transcript" aria-live="polite"><span className="voice-dot" /> {voiceInterim ? <><span className="transcript-final">{question.slice(0, Math.max(0, question.length - voiceInterim.length))}</span><em>{voiceInterim}</em></> : "Listening for your question…"}</p>}{(!getSpeechRecognition(window) || !isVoiceSecureContext(window)) && <p className="voice-note" role="status">{!getSpeechRecognition(window) ? "Voice input is unavailable in this browser. You can still type your question." : "Voice input needs HTTPS, or localhost during development."}</p>}{voiceState === "processing" && <p className="voice-note" role="status">Finalizing transcript…</p>}{voiceNote && <p className={`voice-note ${voiceState === "error" ? "voice-error" : ""}`} role="status">{voiceNote}</p>}{(voiceState === "listening" || voiceState === "processing" || voiceState === "error") && <div className="voice-actions">{voiceState !== "error" && <button className="text-button" type="button" onClick={cancelVoiceInput}><X size={14} /> Cancel recording</button>}{voiceState === "error" && <button className="text-button" type="button" onClick={startVoiceInput}><RefreshCw size={14} /> Try again</button>}{voiceState === "error" && <button className="text-button" type="button" onClick={() => { setVoiceState("idle"); setVoiceNote(""); }}>Dismiss</button>}</div>}{conversation.length > 0 && <button className="text-button clear-chat" onClick={() => { setConversation([]); setAskError(""); }}>Clear conversation</button>}</section>
        </div>
        <footer className="dashboard-footer">KRIKBUZZ LIVE <span>·</span> Every ball tells a story.</footer>
      </>}
    </main>
  </div>;
}

function Stat({ label, value, sub, accent }) { return <div className="stat-card"><span className="stat-label">{label}</span><strong className={accent || ""}>{value}</strong><span className="stat-subtitle">{sub}</span></div>; }
function PanelHeader({ title, subtitle, action }) { return <div className="panel-header"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>{action}</div>; }
function Empty({ title, text }) { return <div className="empty-state"><span className="empty-icon"><CircleHelp size={18} /></span><strong>{title}</strong><p>{text}</p></div>; }

export default App;
