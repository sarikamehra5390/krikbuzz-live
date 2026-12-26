import "dotenv/config";
import { prisma } from "../src/config/prisma.js";

const email = process.argv[2]?.trim().toLowerCase();
if (!email || process.argv[3] !== "--confirm") {
    console.error("Usage: node scripts/bootstrap-admin.js <existing-user-email> --confirm");
    process.exitCode = 2;
} else {
    try {
        const user = await prisma.user.findUnique({ where: { email }, select: { id: true, email: true, role: true } });
        if (!user) throw new Error("No existing account matches that email. Create and verify the account first.");
        const updated = user.role === "ADMIN" ? user : await prisma.user.update({ where: { id: user.id }, data: { role: "ADMIN" }, select: { id: true, email: true, role: true } });
        console.log(`Admin role confirmed for ${updated.email}.`);
    } catch (error) {
        console.error(`Admin bootstrap failed: ${error.message}`);
        process.exitCode = 1;
    } finally { await prisma.$disconnect(); }
}
