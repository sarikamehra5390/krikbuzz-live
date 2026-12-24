import { prisma } from "../../config/prisma.js"

export const getMatchLeaderboard = async (matchId) => {

    // 1. Fetch all predictions for this match
    const predictions = await prisma.prediction.findMany({
        where: {
            matchId,
            scoredAt: {
                not: null,
            }
        },

        select: {
            userId: true,
            points: true,
            user: {
                select: {
                    name: true
                }
            }
        }
    })

    // 2. group predictions user - wise
    const leaderboardMap = new Map()

    for(const prediction of predictions){

        const { userId, points, user } = prediction

        if(!leaderboardMap.has(userId)){
            leaderboardMap.set(userId, {
                userId,
                name: user.name,
                totalPoints: 0,
                totalPredictions: 0,
                correctPredictions: 0
            })
        }

        const player = leaderboardMap.get(userId)

        player.totalPoints += points
        player.totalPredictions++

        if(points == 10){
            player.correctPredictions++
        }
    }

    // 3. convert the map into an array
    const leaderboard = Array.from(leaderboardMap.values())
    

    //4. sort by points ( highest first)
    leaderboard.sort((a, b) =>
        b.totalPoints - a.totalPoints ||
        b.correctPredictions - a.correctPredictions 
    )

    //5. Assign ranks
    let previousScore = null
    let previousCorrect = null
    let currentRank = 0

    leaderboard.forEach((player, index) => {
        if(
            player.totalPoints !== previousScore || 
            player.correctPredictions !== previousCorrect
        ){
            currentRank = index + 1
        }

        player.rank = currentRank

        previousScore = player.totalPoints
        previousCorrect = player.correctPredictions
    }) 

    return leaderboard

}