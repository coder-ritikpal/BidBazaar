import { describe, it, expect } from "@jest/globals";
import mongoose from "mongoose";
import orderModel from "../../src/models/order.model.js";
import { expireOverdueOrders } from "../../src/cron/expireOrders.js";
import {
  ORDER_PAYMENT_WINDOW_DAYS,
  ORDER_PAYMENT_WINDOW_MS,
  getOrderPaymentExpiresAt,
} from "../../src/constants/order.constants.js";

describe("Unpaid order 1-week (7-day) expiration", () => {
  it("computes a 7-day payment deadline", () => {
    expect(ORDER_PAYMENT_WINDOW_DAYS).toBe(7);
    expect(ORDER_PAYMENT_WINDOW_MS).toBe(7 * 24 * 60 * 60 * 1000);

    const base = new Date("2026-01-01T00:00:00.000Z").getTime();
    expect(getOrderPaymentExpiresAt(base).toISOString()).toBe("2026-01-08T00:00:00.000Z");
  });

  it("keeps unpaid orders younger than 7 days active and expires orders past 1 week", async () => {
    const now = new Date("2026-01-10T00:00:00.000Z");
    const threeDaysAgo = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000);
    const eightDaysAgo = new Date(now.getTime() - 8 * 24 * 60 * 60 * 1000);
    const fourDaysFromNow = new Date(now.getTime() + 4 * 24 * 60 * 60 * 1000);
    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);

    const sellerId = new mongoose.Types.ObjectId();
    const winnerId = new mongoose.Types.ObjectId();

    // Order within 1-week window (created 3 days ago, expires in 4 days) -> MUST stay pending_payment
    const withinWeek = await orderModel.create({
      auctionId: new mongoose.Types.ObjectId(),
      productId: new mongoose.Types.ObjectId(),
      sellerId,
      winnerId,
      amount: 1000,
      status: "pending_payment",
      paymentExpiresAt: fourDaysFromNow,
    });
    await orderModel.collection.updateOne(
      { _id: withinWeek._id },
      { $set: { createdAt: threeDaysAgo } },
    );

    // Order with paymentExpiresAt already passed -> MUST expire
    const expiredByDeadline = await orderModel.create({
      auctionId: new mongoose.Types.ObjectId(),
      productId: new mongoose.Types.ObjectId(),
      sellerId,
      winnerId,
      amount: 1500,
      status: "pending_payment",
      paymentExpiresAt: oneHourAgo,
    });

    // Legacy order without paymentExpiresAt older than 7 days -> MUST expire
    const legacyExpired = await orderModel.create({
      auctionId: new mongoose.Types.ObjectId(),
      productId: new mongoose.Types.ObjectId(),
      sellerId,
      winnerId,
      amount: 2000,
      status: "pending_payment",
      paymentExpiresAt: null,
    });
    await orderModel.collection.updateOne(
      { _id: legacyExpired._id },
      { $set: { createdAt: eightDaysAgo } },
    );

    // Legacy order without paymentExpiresAt younger than 7 days (3 days ago) -> MUST stay pending_payment
    const legacyWithinWeek = await orderModel.create({
      auctionId: new mongoose.Types.ObjectId(),
      productId: new mongoose.Types.ObjectId(),
      sellerId,
      winnerId,
      amount: 2500,
      status: "pending_payment",
      paymentExpiresAt: null,
    });
    await orderModel.collection.updateOne(
      { _id: legacyWithinWeek._id },
      { $set: { createdAt: threeDaysAgo } },
    );

    const result = await expireOverdueOrders(now);
    expect(result.modifiedCount).toBe(2);

    const [freshWithinWeek, freshExpiredByDeadline, freshLegacyExpired, freshLegacyWithinWeek] =
      await Promise.all([
        orderModel.findById(withinWeek._id),
        orderModel.findById(expiredByDeadline._id),
        orderModel.findById(legacyExpired._id),
        orderModel.findById(legacyWithinWeek._id),
      ]);

    expect(freshWithinWeek.status).toBe("pending_payment");
    expect(freshLegacyWithinWeek.status).toBe("pending_payment");
    expect(freshExpiredByDeadline.status).toBe("cancelled_unpaid");
    expect(freshLegacyExpired.status).toBe("cancelled_unpaid");
  });
});
