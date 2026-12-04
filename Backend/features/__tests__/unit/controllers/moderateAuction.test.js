import { jest } from "@jest/globals";
import mongoose from "mongoose";

const findByIdMock = jest.fn();
const findMock = jest.fn();
const countDocumentsMock = jest.fn();
const clearCacheMock = jest.fn().mockResolvedValue(true);

jest.unstable_mockModule("../../../src/models/auction.model.js", () => ({
  default: {
    findById: findByIdMock,
    find: findMock,
    countDocuments: countDocumentsMock,
  },
}));

const deleteBidsMock = jest.fn().mockResolvedValue({ deletedCount: 0 });

jest.unstable_mockModule("../../../src/models/bid.model.js", () => ({
  default: {
    findOne: jest.fn(),
    find: jest.fn(),
    deleteMany: deleteBidsMock,
  },
}));

jest.unstable_mockModule("../../../src/cache/redis.js", () => ({
  getCache: jest.fn().mockResolvedValue(null),
  setCache: jest.fn().mockResolvedValue(true),
  setNxCache: jest.fn().mockResolvedValue(true),
  clearCache: clearCacheMock,
}));

const {
  moderateAuction,
  getAuctionById,
  auctionBid,
  getAuctionStatus,
} = await import("../../../src/controllers/auction.controller.js");

describe("Features - Auction Moderation & Visibility Gate", () => {
  const auctionId = new mongoose.Types.ObjectId().toHexString();
  const sellerId = new mongoose.Types.ObjectId().toHexString();
  const otherUserId = new mongoose.Types.ObjectId().toHexString();

  let res;

  beforeEach(() => {
    jest.clearAllMocks();
    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };
  });

  it("returns under_review and rejected statuses for pending/rejected auctions", () => {
    expect(getAuctionStatus({ moderationStatus: "pending" })).toBe("under_review");
    expect(getAuctionStatus({ moderationStatus: "rejected" })).toBe("rejected");
    expect(
      getAuctionStatus({ cancelledAt: new Date(), moderationStatus: "rejected" }),
    ).toBe("cancelled");
  });

  it("hides pending/rejected auctions from public viewers while allowing seller or admin", async () => {
    const pendingAuction = {
      _id: auctionId,
      sellerId,
      moderationStatus: "pending",
      startAuctionAt: new Date(Date.now() - 10000),
      auctionDuration: 1,
      auctionDurationUnit: "days",
      toObject() {
        return { ...this };
      },
    };
    findByIdMock.mockResolvedValue(pendingAuction);

    // Public viewer -> 404
    await getAuctionById({ params: { auctionId } }, res);
    expect(res.status).toHaveBeenCalledWith(404);

    // Another regular user -> 404
    res.status.mockClear();
    await getAuctionById({ params: { auctionId }, user: { id: otherUserId, role: "user" } }, res);
    expect(res.status).toHaveBeenCalledWith(404);

    // Seller -> 200
    res.status.mockClear();
    await getAuctionById({ params: { auctionId }, user: { id: sellerId, role: "user" } }, res);
    expect(res.status).toHaveBeenCalledWith(200);

    // Admin -> 200
    res.status.mockClear();
    await getAuctionById({ params: { auctionId }, user: { id: otherUserId, role: "admin" } }, res);
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it("blocks bidding on pending auctions", async () => {
    findByIdMock.mockResolvedValue({
      _id: auctionId,
      sellerId,
      moderationStatus: "pending",
      currentPrice: 500,
      startAuctionAt: new Date(Date.now() - 10000),
      auctionDuration: 1,
      auctionDurationUnit: "days",
    });

    await auctionBid(
      {
        params: { auctionId },
        body: { amount: 600 },
        user: { id: otherUserId },
        app: { get: jest.fn() },
      },
      res,
    );

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining("under_review"),
      }),
    );
  });

  it("approves a pending auction and clears cache", async () => {
    const startAt = new Date();
    const auctionDoc = {
      _id: auctionId,
      sellerId,
      moderationStatus: "pending",
      startAuctionAt: new Date(Date.now() - 60000),
      reviewEndsAt: new Date(Date.now() - 60000),
      auctionDuration: 1,
      auctionDurationUnit: "days",
      cancelledAt: null,
      save: jest.fn().mockResolvedValue(true),
      toObject() {
        return { ...this };
      },
    };
    findByIdMock.mockResolvedValue(auctionDoc);

    await moderateAuction(
      {
        params: { auctionId },
        body: {
          moderationStatus: "approved",
          startAuctionAt: startAt.toISOString(),
          reviewEndsAt: startAt.toISOString(),
        },
        app: { get: jest.fn() },
      },
      res,
    );

    expect(auctionDoc.moderationStatus).toBe("approved");
    expect(auctionDoc.save).toHaveBeenCalled();
    expect(clearCacheMock).toHaveBeenCalledWith("all_auctions:*");
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it("force-cancels a live auction, emits auction_cancelled socket event, and blocks if winnerId exists", async () => {
    const emitMock = jest.fn();
    const ioMock = { to: jest.fn().mockReturnValue({ emit: emitMock }) };

    const liveDoc = {
      _id: auctionId,
      sellerId,
      moderationStatus: "approved",
      startAuctionAt: new Date(Date.now() - 10000),
      auctionDuration: 1,
      auctionDurationUnit: "days",
      cancelledAt: null,
      save: jest.fn().mockResolvedValue(true),
      toObject() {
        return { ...this };
      },
    };
    findByIdMock.mockResolvedValueOnce(liveDoc);

    await moderateAuction(
      {
        params: { auctionId },
        body: { forceCancel: true, reason: "Counterfeit" },
        app: { get: jest.fn().mockReturnValue(ioMock) },
      },
      res,
    );

    expect(liveDoc.cancelledAt).toBeInstanceOf(Date);
    expect(liveDoc.moderationStatus).toBe("rejected");
    expect(deleteBidsMock).toHaveBeenCalledWith({ auctionId });
    expect(ioMock.to).toHaveBeenCalledWith(auctionId);
    expect(emitMock).toHaveBeenCalledWith("auction_cancelled", {
      auctionId,
      reason: "Counterfeit",
    });
    expect(res.status).toHaveBeenCalledWith(200);

    // Winner already exists -> 409 conflict
    res.status.mockClear();
    findByIdMock.mockResolvedValueOnce({
      _id: auctionId,
      winnerId: otherUserId,
    });

    await moderateAuction(
      {
        params: { auctionId },
        body: { forceCancel: true, reason: "Late removal" },
        app: { get: jest.fn() },
      },
      res,
    );

    expect(res.status).toHaveBeenCalledWith(409);
  });
});
