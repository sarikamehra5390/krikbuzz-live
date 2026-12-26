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

const generateBall = async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
        try { return await api(`/api/matches/${encodeURIComponent(matchId)}/simulate`, { method: "POST" }); }
        catch (error) {
            if (!error.message.includes("returned 409") || attempt === 2) throw error;
            await new Promise((resolve) => setTimeout(resolve, 300));
        }
    }
};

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

    const generationStartedAt = Date.now();
    const response = await generateBall();
    const targetSeq = response.ball.seq;
    await waitFor(Promise.all(clients.map((client, index) => new Promise((resolve, reject) => {
        const check = () => client.events.some((event) => event.seq === targetSeq) ? resolve() : setTimeout(check, 5);
        if (client.ws.readyState !== WebSocket.OPEN) reject(new Error(`Client ${index} disconnected`)); else check();
    }))), "ball at all 50 clients");

    const expectedRows = (await api(`/api/matches/${encodeURIComponent(matchId)}/balls?since=${lastSeq}`)).balls.filter((ball) => ball.seq <= targetSeq);
    const expectedSequences = expectedRows.map((ball) => ball.seq);
    const latencies = clients.map((client) => client.events.find((event) => event.seq === targetSeq).receivedAt - generationStartedAt);
    const deliveredSequences = clients.map((client) => client.events.filter((event) => event.seq === targetSeq).length);
    const perClientSequences = clients.map((client) => client.events.map((event) => event.seq).filter((seq) => seq <= targetSeq));
    const missingSequenceCount = perClientSequences.reduce((count, actual) => count + expectedSequences.filter((seq, index) => actual[index] !== seq).length, 0);
    const duplicateSequenceCount = clients.reduce((count, client) => count + client.events.filter((event, index, events) => events.findIndex((other) => other.seq === event.seq) !== index).length, 0);
    const outOfOrderClients = perClientSequences.filter((seqs) => seqs.some((seq, index) => index > 0 && seq <= seqs[index - 1])).length;
    const report = {
        clients: fanCount,
        sequence: targetSeq,
        totalBalls: expectedSequences.length,
        totalMessages: clients.reduce((sum, client) => sum + client.events.length, 0),
        missing: missingSequenceCount,
        duplicateClients: deliveredSequences.filter((count) => count > 1).length,
        duplicateEvents: duplicateSequenceCount,
        outOfOrderClients,
        slowClientFailures: clients.filter((client) => client.ws.readyState !== WebSocket.OPEN).length,
        averageLatencyMs: Number((latencies.reduce((sum, value) => sum + value, 0) / latencies.length).toFixed(2)),
        maxLatencyMs: Math.max(...latencies)
    };
    console.log(JSON.stringify(report, null, 2));
    if (report.missing || report.duplicateClients || report.duplicateEvents || report.outOfOrderClients || report.slowClientFailures || report.maxLatencyMs > 1000) process.exitCode = 1;

    // Reconnect one fan from its last acknowledged sequence after three new balls.
    const reconnectClient = clients[0];
    const reconnectSince = targetSeq;
    reconnectClient.ws.close();
    await new Promise((resolve) => reconnectClient.ws.once("close", resolve));
    const missed = [];
    for (let i = 0; i < 3; i++) missed.push((await generateBall()).ball.seq);
    const reconnectThrough = Math.max(...missed);
    const expected = (await api(`/api/matches/${encodeURIComponent(matchId)}/balls?since=${reconnectSince}`)).balls.map((ball) => ball.seq).filter((seq) => seq <= reconnectThrough);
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
    const actual = replayed.filter((seq) => seq > reconnectSince && seq <= reconnectThrough);
    const ordered = actual.every((seq, index) => index === 0 || seq > actual[index - 1]);
    const covered = expected.every((seq, index) => actual[index] === seq) && actual.length === expected.length;
    const duplicateCount = actual.length - new Set(actual).size;
    const reconnectReport = { reconnectSince, generated: missed, expected, actual, ordered, covered, duplicateCount };
    console.log(JSON.stringify(reconnectReport, null, 2));
    if (!reconnectReport.ordered || !reconnectReport.covered || reconnectReport.duplicateCount) process.exitCode = 1;
} finally {
    for (const client of clients) if (client.ws.readyState < WebSocket.CLOSING) client.ws.close();
}
