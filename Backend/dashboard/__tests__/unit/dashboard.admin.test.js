import { jest } from "@jest/globals";
import request from "supertest";
import jwt from "jsonwebtoken";
import app from "../../src/app.js";

const userToken = jwt.sign(
  { id: "507f1f77bcf86cd799439011", role: "user" },
  "test_jwt_secret",
);
const adminToken = jwt.sign(
  { id: "507f1f77bcf86cd799439012", role: "admin" },
  "test_jwt_secret",
);

const mockResponse = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: jest.fn().mockResolvedValue(body),
});

describe("dashboard admin BFF routes (auth proxy)", () => {
  beforeEach(() => {
    global.fetch = jest.fn();
  });

  afterEach(() => {
    delete global.fetch;
  });

  test("allows CORS preflight for PATCH admin routes from localhost", async () => {
    const res = await request(app)
      .options("/api/dashboard/admin/users/u1/ban")
      .set("Origin", "http://localhost:5173")
      .set("Access-Control-Request-Method", "PATCH");

    expect(res.status).toBe(204);
    expect(res.headers["access-control-allow-methods"]).toContain("PATCH");
  });

  test("rejects non-admin users with 403 after live Auth check", async () => {
    global.fetch.mockResolvedValueOnce(
      mockResponse({ user: { id: "507f1f77bcf86cd799439011", role: "user" } }),
    );

    const res = await request(app)
      .get("/api/dashboard/admin/users")
      .set("Authorization", `Bearer ${userToken}`);

    expect(res.status).toBe(403);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(global.fetch.mock.calls[0][0].pathname).toBe("/api/auth/me");
  });

  test("rejects demoted admin with 403 even if old JWT says admin", async () => {
    global.fetch.mockResolvedValueOnce(
      mockResponse({ user: { id: "507f1f77bcf86cd799439012", role: "user" } }),
    );

    const res = await request(app)
      .get("/api/dashboard/admin/users")
      .set("Authorization", `Bearer ${adminToken}`);

    expect(res.status).toBe(403);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  test("allows newly promoted user with stale JWT once live Auth confirms admin", async () => {
    global.fetch
      .mockResolvedValueOnce(
        mockResponse({ user: { id: "507f1f77bcf86cd799439011", role: "admin" } }),
      )
      .mockResolvedValueOnce(
        mockResponse({ users: [{ id: "u1", email: "a@test.com" }], pagination: { total: 1 } }),
      );

    const res = await request(app)
      .get("/api/dashboard/admin/users")
      .query({ page: "2", search: "alice", status: "active" })
      .set("Authorization", `Bearer ${userToken}`);

    expect(res.status).toBe(200);
    expect(res.body.users).toHaveLength(1);
    expect(global.fetch).toHaveBeenCalledTimes(2);
    const [calledUrl, calledOptions] = global.fetch.mock.calls[1];
    expect(calledUrl.pathname).toBe("/api/auth/admin/users");
    expect(calledUrl.searchParams.get("page")).toBe("2");
    expect(calledUrl.searchParams.get("search")).toBe("alice");
    expect(calledUrl.searchParams.get("status")).toBe("active");
    expect(calledOptions.method).toBe("GET");
  });

  test("forwards admin ban toggle to auth service", async () => {
    global.fetch
      .mockResolvedValueOnce(
        mockResponse({ user: { id: "507f1f77bcf86cd799439012", role: "admin" } }),
      )
      .mockResolvedValueOnce(
        mockResponse({ message: "User suspended successfully", user: { id: "u1", isBanned: true } }),
      );

    const res = await request(app)
      .patch("/api/dashboard/admin/users/u1/ban")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ isBanned: true, reason: "Spam" });

    expect(res.status).toBe(200);
    const [calledUrl, calledOptions] = global.fetch.mock.calls[1];
    expect(calledUrl.pathname).toBe("/api/auth/admin/users/u1/ban");
    expect(calledOptions.method).toBe("PATCH");
    expect(JSON.parse(calledOptions.body)).toEqual({ isBanned: true, reason: "Spam" });
  });

  test("forwards admin role update to auth service", async () => {
    global.fetch
      .mockResolvedValueOnce(
        mockResponse({ user: { id: "507f1f77bcf86cd799439012", role: "admin" } }),
      )
      .mockResolvedValueOnce(
        mockResponse({ message: "User role updated successfully", user: { id: "u1", role: "admin" } }),
      );

    const res = await request(app)
      .patch("/api/dashboard/admin/users/u1/role")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ role: "admin" });

    expect(res.status).toBe(200);
    const [calledUrl, calledOptions] = global.fetch.mock.calls[1];
    expect(calledUrl.pathname).toBe("/api/auth/admin/users/u1/role");
    expect(calledOptions.method).toBe("PATCH");
    expect(JSON.parse(calledOptions.body)).toEqual({ role: "admin" });
  });
});
