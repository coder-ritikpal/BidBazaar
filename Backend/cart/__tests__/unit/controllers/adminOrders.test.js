import { jest, describe, beforeEach, it, expect } from "@jest/globals";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import request from "supertest";

const mockPublishToQueue = jest.fn().mockResolvedValue(true);

await jest.unstable_mockModule("../../../src/broker/publisher.js", () => ({
  connectProducer: jest.fn(),
  publishToQueue: mockPublishToQueue,
}));

const { default: app } = await import("../../../src/app.js");
const { default: orderModel } = await import("../../../src/models/order.model.js");

const jwtSecret = process.env.JWT_SECRET || "test-jwt-secret";
const internalSecret = process.env.INTERNAL_AUTH_TOKEN_SECRET || "test_secret";

const sellerId = new mongoose.Types.ObjectId();
const buyerId = new mongoose.Types.ObjectId();
const adminId = new mongoose.Types.ObjectId();

const userToken = jwt.sign({ id: String(buyerId), role: "user" }, jwtSecret);
const adminToken = jwt.sign({ id: String(adminId), role: "admin" }, jwtSecret);
const reconcileInternalToken = jwt.sign(
  { id: String(buyerId), service: "payment-service-reconcile" },
  internalSecret,
);

describe("Cart Admin Order Controls", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("rejects non-admin users with 403 across admin endpoints", async () => {
    const orderId = new mongoose.Types.ObjectId();

    const listRes = await request(app)
      .get("/api/orders/admin")
      .set("Authorization", `Bearer ${userToken}`);
    expect(listRes.status).toBe(403);

    const cancelRes = await request(app)
      .patch(`/api/orders/admin/${orderId}/cancel`)
      .set("Authorization", `Bearer ${userToken}`)
      .send({ reason: "Expired" });
    expect(cancelRes.status).toBe(403);

    const remindRes = await request(app)
      .post(`/api/orders/admin/${orderId}/remind-seller`)
      .set("Authorization", `Bearer ${userToken}`)
      .send({ note: "Ship today" });
    expect(remindRes.status).toBe(403);
  });

  it("returns paginated orders, global stats, unpaid strike counts, and overdue/mismatch filters", async () => {
    const oldPaidDate = new Date(Date.now() - 72 * 60 * 60 * 1000);
    const pendingOrder = await orderModel.create({
      auctionId: new mongoose.Types.ObjectId(),
      productId: new mongoose.Types.ObjectId(),
      sellerId,
      winnerId: buyerId,
      amount: 1200,
      status: "pending_payment",
      itemDetails: { title: "Vintage Camera" },
    });

    await orderModel.create({
      auctionId: new mongoose.Types.ObjectId(),
      productId: new mongoose.Types.ObjectId(),
      sellerId,
      winnerId: buyerId,
      amount: 800,
      status: "cancelled_unpaid",
      itemDetails: { title: "Old Lens" },
    });

    const overduePaidOrder = await orderModel.create({
      auctionId: new mongoose.Types.ObjectId(),
      productId: new mongoose.Types.ObjectId(),
      sellerId,
      winnerId: buyerId,
      amount: 3500,
      status: "paid",
      itemDetails: { title: "Delayed Guitar" },
    });
    await orderModel.collection.updateOne(
      { _id: overduePaidOrder._id },
      { $set: { updatedAt: oldPaidDate } },
    );

    const listRes = await request(app)
      .get("/api/orders/admin")
      .query({ capturedOrderIds: String(pendingOrder._id) })
      .set("Authorization", `Bearer ${adminToken}`);

    expect(listRes.status).toBe(200);
    expect(listRes.body.orders).toHaveLength(3);
    expect(listRes.body.stats).toMatchObject({
      total: 3,
      pending_payment: 1,
      cancelled_unpaid: 1,
      paid: 1,
      overdueShipment: 1,
      paymentMismatches: 1,
    });
    expect(listRes.body.orders[0].buyerUnpaidCount).toBe(1);

    const overdueRes = await request(app)
      .get("/api/orders/admin")
      .query({ status: "overdue_shipment" })
      .set("Authorization", `Bearer ${adminToken}`);
    expect(overdueRes.status).toBe(200);
    expect(overdueRes.body.orders).toHaveLength(1);
    expect(overdueRes.body.orders[0].itemDetails.title).toBe("Delayed Guitar");
    expect(overdueRes.body.orders[0].isOverdueShipment).toBe(true);

    const mismatchRes = await request(app)
      .get("/api/orders/admin")
      .query({ status: "payment_mismatch", capturedOrderIds: String(pendingOrder._id) })
      .set("Authorization", `Bearer ${adminToken}`);
    expect(mismatchRes.status).toBe(200);
    expect(mismatchRes.body.orders).toHaveLength(1);
    expect(String(mismatchRes.body.orders[0]._id)).toBe(String(pendingOrder._id));
  });

  it("cancels unpaid orders only and blocks cancelling paid, shipped, or delivered orders", async () => {
    const unpaidOrder = await orderModel.create({
      auctionId: new mongoose.Types.ObjectId(),
      productId: new mongoose.Types.ObjectId(),
      sellerId,
      winnerId: buyerId,
      amount: 1000,
      status: "pending_payment",
      itemDetails: { title: "Unpaid Watch" },
    });

    const paidOrder = await orderModel.create({
      auctionId: new mongoose.Types.ObjectId(),
      productId: new mongoose.Types.ObjectId(),
      sellerId,
      winnerId: buyerId,
      amount: 2500,
      status: "paid",
      itemDetails: { title: "Paid Laptop" },
    });

    const missingReasonRes = await request(app)
      .patch(`/api/orders/admin/${unpaidOrder._id}/cancel`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "   " });
    expect(missingReasonRes.status).toBe(400);

    const cancelUnpaidRes = await request(app)
      .patch(`/api/orders/admin/${unpaidOrder._id}/cancel`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Buyer abandoned checkout" });
    expect(cancelUnpaidRes.status).toBe(200);
    expect(cancelUnpaidRes.body.order.status).toBe("cancelled");
    expect(cancelUnpaidRes.body.order.cancelReason).toBe("Buyer abandoned checkout");

    const cancelPaidRes = await request(app)
      .patch(`/api/orders/admin/${paidOrder._id}/cancel`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Should be blocked" });
    expect(cancelPaidRes.status).toBe(409);
    expect(cancelPaidRes.body.message).toMatch(/Paid, shipped, or delivered orders cannot be cancelled/i);
  });

  it("queues seller shipping reminder emails for paid orders and tracks reminder metadata", async () => {
    const paidOrder = await orderModel.create({
      auctionId: new mongoose.Types.ObjectId(),
      productId: new mongoose.Types.ObjectId(),
      sellerId,
      winnerId: buyerId,
      amount: 4200,
      status: "paid",
      itemDetails: { title: "Collector Coin" },
    });

    const unpaidOrder = await orderModel.create({
      auctionId: new mongoose.Types.ObjectId(),
      productId: new mongoose.Types.ObjectId(),
      sellerId,
      winnerId: buyerId,
      amount: 500,
      status: "pending_payment",
      itemDetails: { title: "Unpaid Book" },
    });

    const unpaidRemindRes = await request(app)
      .post(`/api/orders/admin/${unpaidOrder._id}/remind-seller`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ note: "Ship soon" });
    expect(unpaidRemindRes.status).toBe(400);

    const remindRes = await request(app)
      .post(`/api/orders/admin/${paidOrder._id}/remind-seller`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ note: "Please dispatch within 24h" });
    expect(remindRes.status).toBe(200);
    expect(remindRes.body.order.shipReminderCount).toBe(1);
    expect(remindRes.body.order.lastShipReminderAt).toBeTruthy();

    expect(mockPublishToQueue).toHaveBeenCalledWith(
      "seller_ship_reminder",
      expect.objectContaining({
        orderId: String(paidOrder._id),
        sellerId: String(sellerId),
        itemTitle: "Collector Coin",
        note: "Please dispatch within 24h",
      }),
    );
  });

  it("allows internal payment-service-reconcile to mark unpaid orders as paid", async () => {
    const expiredOrder = await orderModel.create({
      auctionId: new mongoose.Types.ObjectId(),
      productId: new mongoose.Types.ObjectId(),
      sellerId,
      winnerId: buyerId,
      amount: 1999,
      status: "cancelled_unpaid",
      itemDetails: { title: "Reconciled Vase" },
    });

    const reconcileRes = await request(app)
      .post(`/api/orders/${expiredOrder._id}/pay`)
      .set("Authorization", `Bearer ${reconcileInternalToken}`);

    expect(reconcileRes.status).toBe(200);
    expect(reconcileRes.body.order.status).toBe("paid");
  });
});
