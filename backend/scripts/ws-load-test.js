import WebSocket from "ws";

const baseUrl = (process.env.LOAD_TEST_BASE_URL || "http://localhost:5000").replace(/\/$/, "");
const adminToken = process.env.LOAD_TEST_ADMIN_TOKEN;
const matchId = process.env.LOAD_TEST_MATCH_ID || "demo";
const fanCount = 50;
const timeoutMs = 5000;

if (process.env.ALLOW_DATABASE_LOAD_TEST !== "1") {
    throw new Error("Refusing to write test deliveries. Set ALLOW_DATABASE_LOAD_TEST=1 only for a disposable staging database.");
}
if (!adminToken) throw new Error("LOAD_TEST_ADMIN_TOKEN must contain an ADMIN bearer token.");

const api = async (path, options = {}) => {
    const response = await fetch(`${baseUrl}${path}`, {
        ...options,
        headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json", ...(options.headers || {}) }
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(`${options.method || "GET"} ${path} returned ${response.status}: ${body.message || "request failed"}`);
    return body;
};

const waitFor = (promise, label) => Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`Timed out waiting for ${label}`)), timeoutMs))
]);

const matchData = await api(`/api/matches/${encodeURIComponent(matchId)}/balls?since=0`);
const lastSeq = matchData.balls.reduce((max, ball) => Math.max(max, ball.seq), 0);
const wsBase = baseUrl.replace(/^http/, "ws");
const clients = [];

try {
    const ready = [];
    for (let index = 0; index < fanCount; index++) {
        let markReady;
        ready.push(new Promise((resolve) => { markReady = resolve; }));
        const ws = new WebSocket(`${wsBase}/ws?matchId=${encodeURIComponent(matchId)}&since=${lastSeq}`);
        clients.push({ ws, events: [], markReady });
        ws.on("message", (raw) => {
            const event = JSON.parse(raw.toString());
            if (event.type === "ready") markReady();
            if (event.type === "ball") clients[index].events.push({ seq: event.seq, receivedAt: Date.now() });
        });
    }
    await waitFor(Promise.all(ready), "50 replay-ready acknowledgements");

    const response = await api(`/api/matches/${encodeURIComponent(matchId)}/simulate`, { method: "POST" });
    const targetSeq = response.ball.seq;
    const persistedAt = Date.parse(response.ball.createdAt);
    await waitFor(Promise.all(clients.map((client, index) => new Promise((resolve, reject) => {
        const check = () => client.events.some((event) => event.seq === targetSeq) ? resolve() : setTimeout(check, 5);
        if (client.ws.readyState !== WebSocket.OPEN) reject(new Error(`Client ${index} disconnected`)); else check();
    }))), "ball at all 50 clients");

    const latencies = clients.map((client) => client.events.find((event) => event.seq === targetSeq).receivedAt - persistedAt);
    const deliveredSequences = clients.map((client) => client.events.filter((event) => event.seq === targetSeq).length);
    const report = {
        clients: fanCount,
        sequence: targetSeq,
        missing: deliveredSequences.filter((count) => count === 0).length,
        duplicateClients: deliveredSequences.filter((count) => count > 1).length,
        averageLatencyMs: Number((latencies.reduce((sum, value) => sum + value, 0) / latencies.length).toFixed(2)),
        maxLatencyMs: Math.max(...latencies)
    };
    console.log(JSON.stringify(report, null, 2));
    if (report.missing || report.duplicateClients || report.maxLatencyMs > 1000) process.exitCode = 1;

    // Reconnect one fan from its last acknowledged sequence after three new balls.
    const reconnectClient = clients[0];
    const reconnectSince = targetSeq;
    reconnectClient.ws.close();
    await new Promise((resolve) => reconnectClient.ws.once("close", resolve));
    const missed = [];
    for (let i = 0; i < 3; i++) missed.push((await api(`/api/matches/${encodeURIComponent(matchId)}/simulate`, { method: "POST" })).ball.seq);
    const expected = (await api(`/api/matches/${encodeURIComponent(matchId)}/balls?since=${reconnectSince}`)).balls.map((ball) => ball.seq);
    const replaySocket = new WebSocket(`${wsBase}/ws?matchId=${encodeURIComponent(matchId)}&since=${reconnectSince}`);
    const replayed = [];
    await waitFor(new Promise((resolve, reject) => {
        replaySocket.on("message", (raw) => {
            const event = JSON.parse(raw.toString());
            if (event.type === "ball") replayed.push(event.seq);
            if (event.type === "ready") resolve();
        });
        replaySocket.on("error", reject);
    }), "reconnect replay");
    replaySocket.close();
    const actual = replayed.filter((seq) => seq > reconnectSince);
    const ordered = actual.every((seq, index) => index === 0 || seq > actual[index - 1]);
    const covered = expected.every((seq, index) => actual[index] === seq);
    const reconnectReport = { reconnectSince, generated: missed, expected, actual, ordered, covered };
    console.log(JSON.stringify(reconnectReport, null, 2));
    if (!reconnectReport.ordered || !reconnectReport.covered) process.exitCode = 1;
} finally {
    for (const client of clients) if (client.ws.readyState < WebSocket.CLOSING) client.ws.close();
}
