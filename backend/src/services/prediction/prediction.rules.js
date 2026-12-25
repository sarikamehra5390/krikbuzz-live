export const getRunsBucket = (totalRuns) => {
    if (totalRuns <= 5) return "0-5";
    if (totalRuns <= 10) return "6-10";
    return "11+";
};

export const calculatePredictionPoints = (predictedBucket, actualBucket) => {
    if (predictedBucket === actualBucket) return 10;
    const adjacent = {
        "0-5": ["6-10"],
        "6-10": ["0-5", "11+"],
        "11+": ["6-10"]
    };
    return adjacent[predictedBucket]?.includes(actualBucket) ? 3 : 0;
};

export const nextPredictionOver = (latestBall) => latestBall ? latestBall.overNumber + 1 : 1;

export const isOverComplete = (legalBalls) => legalBalls >= 6;

export const buildLeaderboard = (predictions) => {
    const map = new Map();
    for (const { userId, points, user } of predictions) {
        if (!map.has(userId)) map.set(userId, { userId, name: user.name, totalPoints: 0, totalPredictions: 0, correctPredictions: 0 });
        const player = map.get(userId);
        player.totalPoints += points;
        player.totalPredictions++;
        if (points === 10) player.correctPredictions++;
    }
    const leaderboard = [...map.values()].sort((a, b) => b.totalPoints - a.totalPoints || b.correctPredictions - a.correctPredictions);
    let rank = 0;
    let previous;
    leaderboard.forEach((player, index) => {
        if (!previous || player.totalPoints !== previous.totalPoints || player.correctPredictions !== previous.correctPredictions) rank = index + 1;
        player.rank = rank;
        previous = player;
    });
    return leaderboard;
};
