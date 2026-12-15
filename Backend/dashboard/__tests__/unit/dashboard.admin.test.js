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

  test("forwards admin auctions search/enrichment, unmasked bids, cancel+inventory sync, and retry unresolved", async () => {
    global.fetch
      .mockResolvedValueOnce(
        mockResponse({ user: { id: "507f1f77bcf86cd799439012", role: "admin" } }),
      )
      .mockResolvedValueOnce(
        mockResponse({
          users: [{ id: "seller1", email: "alice@test.com", fullName: { firstName: "Alice", lastName: "S" }, role: "user", isBanned: false }],
        }),
      )
      .mockResolvedValueOnce(
        mockResponse({
          auctions: [{ _id: "a1", title: "Watch", sellerId: "seller1", status: "live" }],
          stats: { total: 1, live: 1, upcoming: 0, ended: 0, cancelled: 0, unresolvedOrders: 0 },
          pagination: { page: 1, limit: 15, total: 1, totalPages: 1 },
        }),
      )
      .mockResolvedValueOnce(
        mockResponse({
          users: [{ id: "seller1", email: "alice@test.com", fullName: { firstName: "Alice", lastName: "S" }, role: "user", isBanned: false }],
        }),
      );

    const listRes = await request(app)
      .get("/api/dashboard/admin/auctions")
      .query({ status: "live", search: "alice" })
      .set("Authorization", `Bearer ${adminToken}`);

    expect(listRes.status).toBe(200);
    expect(listRes.body.auctions[0].seller).toMatchObject({
      id: "seller1",
      email: "alice@test.com",
    });
    expect(global.fetch.mock.calls[2][0].pathname).toBe("/api/auctions/admin");
    expect(global.fetch.mock.calls[2][0].searchParams.get("userIds")).toBe("seller1");

    // Admin unmasked bids enrichment
    global.fetch
      .mockResolvedValueOnce(
        mockResponse({ user: { id: "507f1f77bcf86cd799439012", role: "admin" } }),
      )
      .mockResolvedValueOnce(
        mockResponse({
          auction: { _id: "a1", sellerId: "seller1", title: "Watch" },
          bids: [{ _id: "b1", bidderId: "bidder1", amount: 900 }],
          bidderSummary: [{ bidderId: "bidder1", bidCount: 1, highestAmount: 900 }],
          pagination: { page: 1, limit: 50, total: 1, totalPages: 1 },
        }),
      )
      .mockResolvedValueOnce(
        mockResponse({
          users: [
            { id: "seller1", email: "alice@test.com", fullName: { firstName: "Alice", lastName: "S" }, role: "user", isBanned: false },
            { id: "bidder1", email: "bob@test.com", fullName: { firstName: "Bob", lastName: "B" }, role: "user", isBanned: true },
          ],
        }),
      );

    const bidsRes = await request(app)
      .get("/api/dashboard/admin/auctions/a1/bids")
      .set("Authorization", `Bearer ${adminToken}`);

    expect(bidsRes.status).toBe(200);
    expect(bidsRes.body.bids[0].bidder).toMatchObject({
      id: "bidder1",
      email: "bob@test.com",
      isBanned: true,
    });
    expect(bidsRes.body.bidderSummary[0].bidder.email).toBe("bob@test.com");

    // Admin force-cancel auction + inventory cancel sync
    global.fetch
      .mockResolvedValueOnce(
        mockResponse({ user: { id: "507f1f77bcf86cd799439012", role: "admin" } }),
      )
      .mockResolvedValueOnce(
        mockResponse({ message: "Auction force-cancelled successfully.", auction: { _id: "a1", status: "cancelled" } }),
      )
      .mockResolvedValueOnce(
        mockResponse({ updated: true }),
      );

    const cancelRes = await request(app)
      .patch("/api/dashboard/admin/auctions/a1/cancel")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Shill bidding", allowResubmit: true });

    expect(cancelRes.status).toBe(200);
    expect(global.fetch.mock.calls[8][0].pathname).toBe("/api/auctions/admin/a1/cancel");
    expect(global.fetch.mock.calls[9][0].pathname).toBe("/api/products/admin/by-auction/a1/cancel");
    expect(JSON.parse(global.fetch.mock.calls[9][1].body)).toEqual({
      reason: "Shill bidding",
      allowResubmit: true,
    });

    // Retry unresolved orders
    global.fetch
      .mockResolvedValueOnce(
        mockResponse({ user: { id: "507f1f77bcf86cd799439012", role: "admin" } }),
      )
      .mockResolvedValueOnce(
        mockResponse({ message: "Triggered order creation retry for 2 unresolved auctions.", count: 2 }),
      );

    const retryRes = await request(app)
      .post("/api/dashboard/admin/auctions/retry-unresolved")
      .set("Authorization", `Bearer ${adminToken}`);

    expect(retryRes.status).toBe(200);
    expect(retryRes.body.count).toBe(2);
    expect(global.fetch.mock.calls[11][0].pathname).toBe("/api/auctions/admin/retry-unresolved");
  });

  test("forwards admin orders list with auth + payment enrichment and flags mismatches", async () => {
    global.fetch
      .mockResolvedValueOnce(
        mockResponse({ user: { id: "507f1f77bcf86cd799439012", role: "admin" } }),
      )
      .mockResolvedValueOnce(
        mockResponse({
          users: [
            { id: "buyer1", email: "bob@test.com", fullName: { firstName: "Bob", lastName: "B" }, role: "user", isBanned: false },
          ],
        }),
      )
      .mockResolvedValueOnce(
        mockResponse({
          payments: [],
          stats: { total: 1, created: 0, captured: 1, failed: 0, totalCapturedPaise: 115000 },
          capturedOrderIds: ["ord1"],
        }),
      )
      .mockResolvedValueOnce(
        mockResponse({
          orders: [
            {
              _id: "ord1",
              auctionId: "auc1",
              sellerId: "seller1",
              winnerId: "buyer1",
              amount: 1000,
              status: "pending_payment",
              itemDetails: { title: "Brass Compass" },
            },
          ],
          stats: {
            total: 1,
            pending_payment: 1,
            cancelled_unpaid: 0,
            paid: 0,
            shipped: 0,
            delivered: 0,
            cancelled: 0,
            overdueShipment: 0,
            paymentMismatches: 1,
          },
          pagination: { page: 1, limit: 15, total: 1, totalPages: 1 },
        }),
      )
      .mockResolvedValueOnce(
        mockResponse({
          users: [
            { id: "seller1", email: "alice@test.com", fullName: { firstName: "Alice", lastName: "S" }, role: "user", isBanned: false },
            { id: "buyer1", email: "bob@test.com", fullName: { firstName: "Bob", lastName: "B" }, role: "user", isBanned: false },
          ],
        }),
      )
      .mockResolvedValueOnce(
        mockResponse({
          payments: [
            {
              _id: "pay1",
              orderId: "ord1",
              razorpayOrderId: "rzp_ord_1",
              razorpayPaymentId: "rzp_pay_1",
              amount: 115000,
              status: "captured",
            },
          ],
        }),
      );

    const listRes = await request(app)
      .get("/api/dashboard/admin/orders")
      .query({ search: "bob" })
      .set("Authorization", `Bearer ${adminToken}`);

    expect(listRes.status).toBe(200);
    expect(listRes.body.orders[0]).toMatchObject({
      _id: "ord1",
      hasPaymentMismatch: true,
      seller: { id: "seller1", email: "alice@test.com" },
      winner: { id: "buyer1", email: "bob@test.com" },
      payment: { razorpayOrderId: "rzp_ord_1", status: "captured", amount: 115000 },
    });
    expect(listRes.body.paymentStats.totalCapturedPaise).toBe(115000);
    expect(global.fetch.mock.calls[3][0].pathname).toBe("/api/orders/admin");
    expect(global.fetch.mock.calls[3][0].searchParams.get("userIds")).toBe("buyer1");
    expect(global.fetch.mock.calls[3][0].searchParams.get("capturedOrderIds")).toBe("ord1");
  });

  test("blocks cancelling an order with captured Razorpay payment and forwards unpaid cancel, seller reminder, and reconcile", async () => {
    // 1. Pre-cancel payment check catches captured payment -> 409
    global.fetch
      .mockResolvedValueOnce(
        mockResponse({ user: { id: "507f1f77bcf86cd799439012", role: "admin" } }),
      )
      .mockResolvedValueOnce(
        mockResponse({
          payments: [{ orderId: "ord_paid", status: "captured" }],
        }),
      );

    const blockedCancelRes = await request(app)
      .patch("/api/dashboard/admin/orders/ord_paid/cancel")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Attempt cancel" });
    expect(blockedCancelRes.status).toBe(409);
    expect(blockedCancelRes.body.message).toMatch(/captured/i);

    // 2. Pre-cancel payment check unavailable -> fail-closed 503
    global.fetch
      .mockResolvedValueOnce(
        mockResponse({ user: { id: "507f1f77bcf86cd799439012", role: "admin" } }),
      )
      .mockResolvedValueOnce(
        mockResponse({ message: "Payment down" }, 503),
      );

    const unavailableCancelRes = await request(app)
      .patch("/api/dashboard/admin/orders/ord_unpaid/cancel")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Attempt cancel" });
    expect(unavailableCancelRes.status).toBe(503);

    // 3. Unpaid cancel allowed when no captured payment exists
    global.fetch
      .mockResolvedValueOnce(
        mockResponse({ user: { id: "507f1f77bcf86cd799439012", role: "admin" } }),
      )
      .mockResolvedValueOnce(
        mockResponse({ payments: [] }),
      )
      .mockResolvedValueOnce(
        mockResponse({ message: "Unpaid order cancelled successfully.", order: { _id: "ord_unpaid", status: "cancelled" } }),
      );

    const cancelRes = await request(app)
      .patch("/api/dashboard/admin/orders/ord_unpaid/cancel")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Abandoned cart" });
    expect(cancelRes.status).toBe(200);
    expect(global.fetch.mock.calls[6][0].pathname).toBe("/api/orders/admin/ord_unpaid/cancel");
    expect(global.fetch.mock.calls[6][1].method).toBe("PATCH");

    // 4. Seller shipping reminder
    global.fetch
      .mockResolvedValueOnce(
        mockResponse({ user: { id: "507f1f77bcf86cd799439012", role: "admin" } }),
      )
      .mockResolvedValueOnce(
        mockResponse({ message: "Shipping reminder queued for the seller.", order: { _id: "ord_paid", shipReminderCount: 1 } }),
      );

    const remindRes = await request(app)
      .post("/api/dashboard/admin/orders/ord_paid/remind-seller")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ note: "Ship today" });
    expect(remindRes.status).toBe(200);
    expect(global.fetch.mock.calls[8][0].pathname).toBe("/api/orders/admin/ord_paid/remind-seller");

    // 5. Reconcile captured payment
    global.fetch
      .mockResolvedValueOnce(
        mockResponse({ user: { id: "507f1f77bcf86cd799439012", role: "admin" } }),
      )
      .mockResolvedValueOnce(
        mockResponse({ message: "Payment reconciled and order marked as paid." }),
      );

    const reconcileRes = await request(app)
      .post("/api/dashboard/admin/orders/ord1/reconcile-payment")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(reconcileRes.status).toBe(200);
    expect(global.fetch.mock.calls[10][0].pathname).toBe("/api/payments/admin/ord1/reconcile");
  });
});
