import test from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { authenticateUser, authorizedRoles } from "../src/middleware/auth.middleware.js";

const withRequest = (authorization, role) => {
    process.env.JWT_SECRET = "unit-test-only-secret";
    const token = authorization === "valid"
        ? jwt.sign({ sub: "test-user", role }, process.env.JWT_SECRET, { expiresIn: "1m" })
        : authorization;
    const req = { headers: token ? { authorization: `Bearer ${token}` } : {} };
    const res = { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
    return { req, res };
};

test("missing and invalid bearer tokens are rejected", () => {
    for (const token of [undefined, "invalid-token"]) {
        const { req, res } = withRequest(token);
        let continued = false;
        authenticateUser(req, res, () => { continued = true; });
        assert.equal(res.statusCode, 401);
        assert.equal(continued, false);
    }
});

test("FAN is authenticated but cannot access an ADMIN-only action", () => {
    const { req, res } = withRequest("valid", "FAN");
    let nextCount = 0;
    authenticateUser(req, res, () => authorizedRoles("ADMIN")(req, res, () => { nextCount++; }));
    assert.equal(req.user.id, "test-user");
    assert.equal(res.statusCode, 403);
    assert.equal(nextCount, 0);
});

test("ADMIN is allowed through an ADMIN-only action", () => {
    const { req, res } = withRequest("valid", "ADMIN");
    let nextCount = 0;
    authenticateUser(req, res, () => authorizedRoles("ADMIN")(req, res, () => { nextCount++; }));
    assert.equal(res.statusCode, 200);
    assert.equal(nextCount, 1);
});
