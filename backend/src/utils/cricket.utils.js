export const calculateBallScore = (ball) => {
    const {
        runsOffBat,
        extras,
        extraType,
        isWicket,
    } = ball

const isIllegalDelivery = 
    extraType === "WIDE" ||
    extraType === "NO_BALL"

const totalRuns = runsOffBat + extras

return {
    totalRuns,
    isLegalDelivery: !isIllegalDelivery,
    isWicket
}
}

// calculate current inning score
export const calculateInningsScore = (balls) => {
    let totalRuns = 0 
    let wickets = 0
    let legalBalls = 0

    for(const ball of balls){
        totalRuns += ball.totalRuns

        if(ball.isWicket){
            wickets++
        }

        if(ball.isLegalDelivery){
            legalBalls++
        }
    }
const overs = Math.floor(legalBalls/ 6)
const ballsInOver = legalBalls % 6

const runRate = legalBalls > 0 ? Number(
     (totalRuns / (legalBalls / 6)).toFixed(2))
     : 0

return {
     runs: totalRuns,
     wickets,
     legalBalls,
     overs: `${overs}.${ballsInOver}`,
     runRate
}

}