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

  test("forwards admin products request, upgrades stale token, and enriches seller info", async () => {
    global.fetch
      .mockResolvedValueOnce(
        mockResponse({
          user: { id: "507f1f77bcf86cd799439011", role: "admin" },
          token: "fresh_admin_jwt",
        }),
      )
      .mockResolvedValueOnce(
        mockResponse({
          users: [{ id: "seller1", email: "alice@test.com", fullName: { firstName: "Alice", lastName: "S" } }],
        }),
      )
      .mockResolvedValueOnce(
        mockResponse({
          products: [{ _id: "p1", title: "Camera", sellerId: "seller1", reviewStatus: "under_review" }],
          stats: { total: 1, under_review: 1, approved: 0, rejected: 0, overdue: 0 },
          pagination: { page: 1, limit: 15, total: 1, totalPages: 1 },
        }),
      )
      .mockResolvedValueOnce(
        mockResponse({
          users: [{ id: "seller1", email: "alice@test.com", fullName: { firstName: "Alice", lastName: "S" } }],
        }),
      );

    const res = await request(app)
      .get("/api/dashboard/admin/products")
      .query({ status: "under_review", search: "alice" })
      .set("Authorization", `Bearer ${userToken}`);

    expect(res.status).toBe(200);
    expect(res.body.products[0].seller).toEqual({
      id: "seller1",
      email: "alice@test.com",
      fullName: { firstName: "Alice", lastName: "S" },
    });

    const [invUrl, invOptions] = global.fetch.mock.calls[2];
    expect(invUrl.pathname).toBe("/api/products/admin");
    expect(invUrl.searchParams.get("sellerIds")).toBe("seller1");
    expect(invOptions.headers.Authorization).toBe("Bearer fresh_admin_jwt");
  });

  test("forwards approve, reject, and remove product moderation actions", async () => {
    global.fetch
      .mockResolvedValueOnce(
        mockResponse({ user: { id: "507f1f77bcf86cd799439012", role: "admin" } }),
      )
      .mockResolvedValueOnce(
        mockResponse({ message: "Product approved successfully", product: { _id: "p1", reviewStatus: "approved" } }),
      )
      .mockResolvedValueOnce(
        mockResponse({ user: { id: "507f1f77bcf86cd799439012", role: "admin" } }),
      )
      .mockResolvedValueOnce(
        mockResponse({ message: "Product rejected successfully", product: { _id: "p1", reviewStatus: "rejected" } }),
      )
      .mockResolvedValueOnce(
        mockResponse({ user: { id: "507f1f77bcf86cd799439012", role: "admin" } }),
      )
      .mockResolvedValueOnce(
        mockResponse({ message: "Product removed from marketplace", deleted: false }),
      );

    const approveRes = await request(app)
      .patch("/api/dashboard/admin/products/p1/approve")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(approveRes.status).toBe(200);
    expect(global.fetch.mock.calls[1][0].pathname).toBe("/api/products/admin/p1/approve");

    const rejectRes = await request(app)
      .patch("/api/dashboard/admin/products/p1/reject")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Blurry photos" });
    expect(rejectRes.status).toBe(200);
    expect(global.fetch.mock.calls[3][0].pathname).toBe("/api/products/admin/p1/reject");
    expect(JSON.parse(global.fetch.mock.calls[3][1].body)).toEqual({ reason: "Blurry photos" });

    const removeRes = await request(app)
      .delete("/api/dashboard/admin/products/p1")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Counterfeit", permanent: false });
    expect(removeRes.status).toBe(200);
    expect(global.fetch.mock.calls[5][0].pathname).toBe("/api/products/admin/p1");
    expect(global.fetch.mock.calls[5][1].method).toBe("DELETE");
  });

  test("blocks admin accounts from placing bids or adding wishlist items", async () => {
    const bidRes = await request(app)
      .post("/api/dashboard/auctions/a1/bid")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ amount: 500 });
    expect(bidRes.status).toBe(403);
    expect(global.fetch).not.toHaveBeenCalled();

    const wishlistRes = await request(app)
      .post("/api/dashboard/wishlist")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ auctionId: "507f1f77bcf86cd799439011" });
    expect(wishlistRes.status).toBe(403);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
