
import "dotenv/config";

import { moderateMessage } from "./src/services/ai/moderation.service.js";

const testMessages = [
    {
        label: "Normal cricket message",
        text: "What a brilliant cover drive! Amazing batting."
    },
    {
        label: "Threatening message",
        text: "I will hurt you and attack you."
    }
];

const runTests = async () => {
    console.log("\nSTARTING AI MODERATION TESTS\n");

    for (const test of testMessages) {
        console.log(`Testing: ${test.label}`);

        try {
            const result = await moderateMessage(test.text);

            console.log("Result:", {
                flagged: result.flagged,
                flaggedCategories: result.flaggedCategories
            });

            console.log(
                result.flagged
                    ? "Message flagged by moderation."
                    : "Message not flagged."
            );

        } catch (error) {
            console.error("Moderation failed:", error.message);
        }

        console.log("--------------------------------");
    }

    console.log("\nMODERATION TESTS COMPLETED");
};

runTests();
