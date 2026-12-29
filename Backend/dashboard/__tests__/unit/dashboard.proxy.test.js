import { jest } from "@jest/globals";
import request from "supertest";
import jwt from "jsonwebtoken";
import app from "../../src/app.js";

const token = jwt.sign({ id: "507f1f77bcf86cd799439011" }, "test_jwt_secret");

const response = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: jest.fn().mockResolvedValue(body),
});

const renderColdStartResponse = () => ({
  ok: false,
  status: 429,
  clone: () => ({
    text: jest.fn().mockResolvedValue("Too Many Requests"),
    headers: { get: jest.fn().mockReturnValue("text/plain") },
  }),
  headers: { get: jest.fn().mockReturnValue(null) },
});

describe("dashboard proxy routes", () => {
  beforeEach(() => {
    global.fetch = jest.fn();
  });

  afterEach(() => {
    delete global.fetch;
  });

  test("forwards the public auction list to the auctions service", async () => {
    global.fetch.mockResolvedValueOnce(response({ auctions: [] }));

    const res = await request(app).get("/api/dashboard/auctions");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ auctions: [] });
    expect(global.fetch).toHaveBeenCalledWith(
      expect.objectContaining({ href: "http://localhost:3002/api/auctions" }),
      expect.objectContaining({ method: "GET" }),
    );
  });

  test("retries a Render cold-start 429 before returning auctions", async () => {
    global.fetch
      .mockResolvedValueOnce(renderColdStartResponse())
      .mockResolvedValueOnce(response({ auctions: [{ _id: "auction-1" }] }));

    const res = await request(app).get("/api/dashboard/auctions");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ auctions: [{ _id: "auction-1" }] });
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  test("does not retry a JSON 429 from the auctions application", async () => {
    global.fetch.mockResolvedValueOnce({
      ok: false,
      status: 429,
      clone: () => ({
        text: jest.fn().mockResolvedValue(JSON.stringify({ message: "Bid rate limit reached" })),
        headers: { get: jest.fn().mockReturnValue("application/json") },
      }),
      text: jest.fn().mockResolvedValue(JSON.stringify({ message: "Bid rate limit reached" })),
      headers: { get: jest.fn().mockReturnValue("application/json") },
    });

    const res = await request(app).get("/api/dashboard/auctions");

    expect(res.status).toBe(429);
    expect(res.body).toEqual({ message: "Bid rate limit reached" });
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  test("forwards an optional bearer token for a public auction detail request", async () => {
    global.fetch.mockResolvedValueOnce(response({ auction: { _id: "auction-1" } }));

    const res = await request(app)
      .get("/api/dashboard/auctions/auction-1")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ auction: { _id: "auction-1" } });
    expect(global.fetch).toHaveBeenCalledWith(
      expect.objectContaining({ href: "http://localhost:3002/api/auctions/auction-1" }),
      expect.objectContaining({
        headers: expect.objectContaining({
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        }),
      }),
    );
  });

  test("rejects bidding without authentication before calling the auctions service", async () => {
    const res = await request(app)
      .post("/api/dashboard/auctions/auction-1/bid")
      .send({ amount: 100 });

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ message: "Not authorized, no token" });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test("forwards authenticated profile requests to the auth service", async () => {
    global.fetch.mockResolvedValueOnce(response({ user: { id: "user-1" } }));

    const res = await request(app)
      .get("/api/dashboard/profile/me")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ user: { id: "user-1" } });
    expect(global.fetch).toHaveBeenCalledWith(
      expect.objectContaining({ href: "http://localhost:3000/api/auth/me" }),
      expect.objectContaining({
        method: "GET",
        headers: expect.objectContaining({
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        }),
      }),
    );
  });

  test("returns downstream errors from authenticated order requests", async () => {
    global.fetch.mockResolvedValueOnce(response({ message: "Cart unavailable" }, 503));

    const res = await request(app)
      .get("/api/dashboard/orders/my-orders")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(503);
    // toPublicError sanitizes 5xx downstream errors to prevent leakages
    expect(res.body).toEqual({ message: "Internal server error." });
  });

  test("forwards registration data and returns the auth token", async () => {
    global.fetch.mockResolvedValueOnce(
      response({ message: "Registered", user: { id: "user-1" }, token: "auth-token" }),
    );
    const body = { email: "user@test.com", password: "secret" };

    const res = await request(app).post("/api/dashboard/auth/register").send(body);

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      message: "Registered",
      user: { id: "user-1" },
      token: "auth-token",
    });
    expect(global.fetch).toHaveBeenCalledWith(
      expect.objectContaining({ href: "http://localhost:3000/api/auth/register" }),
      expect.objectContaining({ method: "POST", body: JSON.stringify(body) }),
    );
  });

  test("returns auth-service login errors", async () => {
    global.fetch.mockResolvedValueOnce(response({ message: "Invalid credentials" }, 401));

    const res = await request(app)
      .post("/api/dashboard/auth/login")
      .send({ email: "wrong@test.com", password: "bad" });

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ message: "Invalid credentials" });
  });

  test("retries a Render cold-start 429 during login before succeeding", async () => {
    global.fetch
      .mockResolvedValueOnce(renderColdStartResponse())
      .mockResolvedValueOnce(response({ message: "Logged in", user: { id: "user-1" }, token: "tok" }));

    const res = await request(app)
      .post("/api/dashboard/auth/login")
      .send({ email: "user@test.com", password: "secret" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: "Logged in", user: { id: "user-1" }, token: "tok" });
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  test("retries a Render cold-start 429 during registration before succeeding", async () => {
    global.fetch
      .mockResolvedValueOnce(renderColdStartResponse())
      .mockResolvedValueOnce(response({ message: "Registered", user: { id: "user-1" }, token: "tok" }));

    const res = await request(app)
      .post("/api/dashboard/auth/register")
      .send({ email: "user@test.com", password: "secret" });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ message: "Registered", user: { id: "user-1" }, token: "tok" });
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  test("retries a Render cold-start 429 during Google code exchange", async () => {
    global.fetch
      .mockResolvedValueOnce(renderColdStartResponse())
      .mockResolvedValueOnce(response({ user: { id: "user-1" }, token: "google-tok" }));

    const res = await request(app)
      .post("/api/dashboard/auth/google/exchange")
      .send({ code: "oauth-code" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ user: { id: "user-1" }, token: "google-tok" });
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  test("handles non-JSON auth errors cleanly during Google code exchange", async () => {
    global.fetch.mockResolvedValueOnce({
      ok: false,
      status: 502,
      text: jest.fn().mockResolvedValue("Bad Gateway"),
      headers: { get: jest.fn().mockReturnValue("text/html") },
    });

    const res = await request(app)
      .post("/api/dashboard/auth/google/exchange")
      .send({ code: "oauth-code" });

    expect(res.status).toBe(502);
    expect(res.body).toEqual({
      message: "The Auth service returned a non-JSON response (status 502).",
    });
  });

  test("redirects to the auth service for Google login", async () => {
    const res = await request(app).get("/api/dashboard/auth/google");

    expect(res.status).toBe(302);
    expect(res.headers.location).toBe("http://localhost:3000/api/auth/google");
  });

  test("redirects failed Google callbacks to the frontend login page", async () => {
    const res = await request(app).get("/api/dashboard/auth/google/callback");

    expect(res.status).toBe(302);
    expect(res.headers.location).toBe("http://localhost:5173/login?error=google_auth_failed");
  });

  test("forwards payment verification with authentication", async () => {
    global.fetch.mockResolvedValueOnce(response({ verified: true }));

    const res = await request(app)
      .post("/api/dashboard/payments/verify")
      .set("Authorization", `Bearer ${token}`)
      .send({ orderId: "order-1", paymentId: "payment-1" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ verified: true });
    expect(global.fetch).toHaveBeenCalledWith(
      expect.objectContaining({ href: "http://localhost:3005/api/payments/verify" }),
      expect.objectContaining({ method: "POST", headers: expect.objectContaining({ Authorization: `Bearer ${token}` }) }),
    );
  });

  test("forwards payment failure reporting with authentication", async () => {
    global.fetch.mockResolvedValueOnce(response({ message: "Payment failure recorded." }));

    const res = await request(app)
      .post("/api/dashboard/payments/mark-failed")
      .set("Authorization", `Bearer ${token}`)
      .send({ orderId: "order-1", razorpayOrderId: "rzp_1", failureReason: "UPI declined" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: "Payment failure recorded." });
    expect(global.fetch).toHaveBeenCalledWith(
      expect.objectContaining({ href: "http://localhost:3005/api/payments/mark-failed" }),
      expect.objectContaining({ method: "POST", headers: expect.objectContaining({ Authorization: `Bearer ${token}` }) }),
    );
  });

  test("forwards the current user's listed inventory", async () => {
    global.fetch.mockResolvedValueOnce(response({ products: [{ id: "product-1" }] }));

    const res = await request(app)
      .get("/api/dashboard/inventory/listed-items")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ products: [{ id: "product-1" }] });
    expect(global.fetch).toHaveBeenCalledWith(
      expect.objectContaining({ href: "http://localhost:3001/api/products/seller" }),
      expect.any(Object),
    );
  });
});
