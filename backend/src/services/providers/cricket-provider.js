const requiredText = (value, field) => {
    if (typeof value !== "string" || !value.trim()) throw new TypeError(`${field} is required`);
    return value.trim();
};

// Canonical boundary for a provider event. Persistence and provider-specific
// parsing stay outside this module so current API and database contracts hold.
export const normalizeProviderBallEvent = (event, mapping) => {
    const providerEventId = requiredText(event?.id, "provider event id");
    const matchId = requiredText(mapping?.matchId, "local match id");
    const inningsNumber = Number(event.inningsNumber);
    const overNumber = Number(event.overNumber);
    const deliveryNumber = Number(event.deliveryNumber);
    const totalRuns = Number(event.totalRuns);
    if (![inningsNumber, overNumber, deliveryNumber, totalRuns].every(Number.isInteger)) {
        throw new TypeError("Provider event requires integer innings, over, delivery, and total runs");
    }
    const providerTimestamp = new Date(event.timestamp);
    if (Number.isNaN(providerTimestamp.getTime())) throw new TypeError("Provider timestamp is invalid");
    const playerMap = mapping.players || {};
    return {
        provider: requiredText(event.provider, "provider name"),
        providerEventId,
        dedupeKey: `${requiredText(event.provider, "provider name")}:${providerEventId}`,
        matchId,
        inningsNumber,
        overNumber,
        deliveryNumber,
        batter: requiredText(playerMap[event.batterId] || event.batter, "mapped batter"),
        bowler: requiredText(playerMap[event.bowlerId] || event.bowler, "mapped bowler"),
        runsOffBat: Number.isInteger(Number(event.runsOffBat)) ? Number(event.runsOffBat) : totalRuns,
        extras: Number.isInteger(Number(event.extras)) ? Number(event.extras) : 0,
        totalRuns,
        extraType: event.extraType || null,
        isLegalDelivery: event.isLegalDelivery !== false,
        isWicket: event.isWicket === true,
        dismissedPlayer: event.dismissedPlayerId ? playerMap[event.dismissedPlayerId] || null : null,
        wicketType: event.wicketType || null,
        providerTimestamp
    };
};

export const mapProviderMatch = (providerMatch, mapping) => {
    const providerMatchId = requiredText(providerMatch?.id, "provider match id");
    const localMatchId = requiredText(mapping?.matchId, "local match id");
    const teams = mapping.teams || {};
    const providerTimestamp = new Date(providerMatch.timestamp);
    if (Number.isNaN(providerTimestamp.getTime())) throw new TypeError("Provider match timestamp is invalid");
    return {
        providerMatchId,
        localMatchId,
        teamA: requiredText(teams[providerMatch.teamAId] || providerMatch.teamA, "mapped team A"),
        teamB: requiredText(teams[providerMatch.teamBId] || providerMatch.teamB, "mapped team B"),
        providerStatus: requiredText(providerMatch.status, "provider match status"),
        providerTimestamp
    };
};

export const createCricketProviderAdapter = (provider) => {
    if (!provider || typeof provider.listMatches !== "function" || typeof provider.getMatchEvents !== "function") {
        throw new TypeError("Cricket provider must implement listMatches and getMatchEvents");
    }
    return Object.freeze({
        name: requiredText(provider.name, "provider name"),
        listMatches: (...args) => provider.listMatches(...args),
        getMatchEvents: (...args) => provider.getMatchEvents(...args),
        normalizeEvent: normalizeProviderBallEvent
    });
};

export const withProviderRetry = async (operation, { attempts = 3, delayMs = 250, signal } = {}) => {
    let lastError;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
        if (signal?.aborted) throw signal.reason || new Error("Provider request aborted");
        try { return await operation({ attempt, signal }); }
        catch (error) {
            lastError = error;
            if (attempt + 1 < attempts) await new Promise((resolve) => setTimeout(resolve, delayMs * (attempt + 1)));
        }
    }
    throw lastError;
};
