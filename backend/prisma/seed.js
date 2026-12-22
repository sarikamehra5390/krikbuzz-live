
import "dotenv/config";
import { prisma } from "../src/config/prisma.js";

async function main() {
    const demoMatch = await prisma.match.upsert({
        where: {
            id: "demo"
        },
        update: {},
        create: {
            id: "demo",
            teamA: "India",
            teamB: "Australia",
            status: "LIVE",
            currentInnings: 1
        }
    });

    console.log("Demo match created:", demoMatch);
}

main()
    .catch((error) => {
        console.error("Seed failed:", error);
        process.exitCode = 1;
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
