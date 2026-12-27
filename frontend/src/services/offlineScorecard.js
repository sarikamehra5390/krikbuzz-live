const DATABASE = "krikbuzz-offline";
const STORE = "scorecard";
const KEY = "latest";

export function buildOfflineScorecardSnapshot(match, balls, savedAt = new Date().toISOString()) {
  const currentBalls = balls.filter((ball) => Number(ball.inningsNumber) === Number(match.currentInnings));
  const runs = currentBalls.reduce((sum, ball) => sum + (Number(ball.totalRuns) || 0), 0);
  const wickets = currentBalls.filter((ball) => ball.isWicket).length;
  const legal = currentBalls.filter((ball) => ball.isLegalDelivery).length;
  const overs = `${Math.floor(legal / 6)}.${legal % 6}`;
  const rate = legal ? (runs * 6 / legal).toFixed(2) : "0.00";
  return {
    match: { id: match.id, teamA: match.teamA, teamB: match.teamB, status: match.status, currentInnings: match.currentInnings },
    stats: { runs, wickets, legal, overs, rate },
    deliveries: [...balls].sort((a, b) => Number(b.seq) - Number(a.seq)).slice(0, 60),
    savedAt
  };
}

const openDatabase = () => new Promise((resolve, reject) => {
  if (!("indexedDB" in window)) return reject(new Error("Offline storage is not supported by this browser."));
  const request = indexedDB.open(DATABASE, 1);
  request.onupgradeneeded = () => request.result.createObjectStore(STORE);
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

export async function saveOfflineScorecard(scorecard) {
  const db = await openDatabase();
  try {
    await new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, "readwrite");
      transaction.objectStore(STORE).put(scorecard, KEY);
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
    });
  } finally { db.close(); }
}

export async function loadOfflineScorecard() {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction(STORE, "readonly").objectStore(STORE).get(KEY);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
    });
  } finally { db.close(); }
}
