import { jest } from "@jest/globals";
import mongoose from "mongoose";

const findAuctionMock = jest.fn();
const countAuctionsMock = jest.fn();
const findAuctionByIdMock = jest.fn();
const findBidsMock = jest.fn();
const countBidsMock = jest.fn();
const aggregateBidsMock = jest.fn();
const deleteBidsMock = jest.fn().mockResolvedValue({ deletedCount: 2 });
const clearCacheMock = jest.fn().mockResolvedValue(true);
const publishToQueueMock = jest.fn().mockResolvedValue(true);

jest.unstable_mockModule("../../../src/models/auction.model.js", () => ({
  default: {
    find: findAuctionMock,
    countDocuments: countAuctionsMock,
    findById: findAuctionByIdMock,
  },
}));

jest.unstable_mockModule("../../../src/models/bid.model.js", () => ({
  default: {
    find: findBidsMock,
    countDocuments: countBidsMock,
    aggregate: aggregateBidsMock,
    deleteMany: deleteBidsMock,
  },
}));

jest.unstable_mockModule("../../../src/cache/redis.js", () => ({
  getCache: jest.fn().mockResolvedValue(null),
  setCache: jest.fn().mockResolvedValue(true),
  setNxCache: jest.fn().mockResolvedValue(true),
  clearCache: clearCacheMock,
}));

jest.unstable_mockModule("../../../src/broker/rabbit.js", () => ({
  publishToQueue: publishToQueueMock,
}));

const { adminOnly } = await import("../../../src/middlewares/auth.middleware.js");
const {
  getAdminAuctions,
  getAdminAuctionBids,
  adminCancelAuction,
} = await import("../../../src/controllers/auction.controller.js");

describe("Features - Admin Auction Control & Bid Inspector", () => {
  const auctionId = new mongoose.Types.ObjectId().toHexString();
  const sellerId = new mongoose.Types.ObjectId().toHexString();
  const bidder1Id = new mongoose.Types.ObjectId().toHexString();
  const bidder2Id = new mongoose.Types.ObjectId().toHexString();
  const adminId = new mongoose.Types.ObjectId().toHexString();

  let res;

  beforeEach(() => {
    jest.clearAllMocks();
    clearCacheMock.mockResolvedValue(true);
    publishToQueueMock.mockResolvedValue(true);
    deleteBidsMock.mockResolvedValue({ deletedCount: 2 });
    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };
  });

  it("enforces adminOnly middleware", () => {
    const next = jest.fn();
    adminOnly({ user: { id: sellerId, role: "user" } }, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();

    res.status.mockClear();
    adminOnly({ user: { id: adminId, role: "admin" } }, res, next);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("lists admin auctions with global status stats and uniqueBidderCount", async () => {
    const mockLean = jest.fn().mockResolvedValue([
      {
        _id: auctionId,
        sellerId,
        title: "Vintage Camera",
        category: "Electronics",
        startingPrice: 500,
        currentPrice: 900,
        totalBids: 4,
        uniqueBidders: [bidder1Id, bidder2Id],
        startAuctionAt: new Date(Date.now() - 60000),
        auctionDuration: 2,
        auctionDurationUnit: "days",
        moderationStatus: "approved",
        cancelledAt: null,
      },
    ]);
    const mockLimit = jest.fn().mockReturnValue({ lean: mockLean });
    const mockSkip = jest.fn().mockReturnValue({ limit: mockLimit });
    const mockSort = jest.fn().mockReturnValue({ skip: mockSkip });
    findAuctionMock.mockReturnValue({ sort: mockSort });

    countAuctionsMock
      .mockResolvedValueOnce(1) // filtered total
      .mockResolvedValueOnce(10) // totalAll
      .mockResolvedValueOnce(4) // live
      .mockResolvedValueOnce(2) // upcoming
      .mockResolvedValueOnce(3) // ended
      .mockResolvedValueOnce(1) // cancelled
      .mockResolvedValueOnce(1); // unresolvedOrders

    await getAdminAuctions(
      {
        query: {
          page: "1",
          limit: "15",
          status: "live",
          search: "Vintage",
          userIds: `${sellerId},${bidder1Id}`,
        },
      },
      res,
    );

    expect(res.status).toHaveBeenCalledWith(200);
    const body = res.json.mock.calls[0][0];
    expect(body.stats).toEqual({
      total: 10,
      live: 4,
      upcoming: 2,
      ended: 3,
      cancelled: 1,
      unresolvedOrders: 1,
    });
    expect(body.auctions[0]).toMatchObject({
      _id: auctionId,
      title: "Vintage Camera",
      status: "live",
      uniqueBidderCount: 2,
    });
    expect(body.auctions[0].uniqueBidders).toBeUndefined();
  });

  it("returns unmasked bidderIds and per-bidder breakdown for admin bid inspection", async () => {
    const leanAuctionMock = jest.fn().mockResolvedValue({
      _id: auctionId,
      sellerId,
      title: "Rare Watch",
      category: "Jewelry",
      startingPrice: 1000,
      currentPrice: 1600,
      totalBids: 3,
      uniqueBidders: [bidder1Id, bidder2Id],
      startAuctionAt: new Date(Date.now() - 60000),
      auctionDuration: 1,
      auctionDurationUnit: "days",
      moderationStatus: "approved",
    });
    findAuctionByIdMock.mockReturnValue({ lean: leanAuctionMock });

    const leanBidsMock = jest.fn().mockResolvedValue([
      { _id: "b3", auctionId, bidderId: bidder1Id, amount: 1600, createdAt: new Date("2026-12-04T10:05:00Z") },
      { _id: "b2", auctionId, bidderId: bidder2Id, amount: 1300, createdAt: new Date("2026-12-04T10:02:00Z") },
      { _id: "b1", auctionId, bidderId: bidder1Id, amount: 1100, createdAt: new Date("2026-12-04T10:00:00Z") },
    ]);
    const limitMock = jest.fn().mockReturnValue({ lean: leanBidsMock });
    const skipMock = jest.fn().mockReturnValue({ limit: limitMock });
    const sortMock = jest.fn().mockReturnValue({ skip: skipMock });
    findBidsMock.mockReturnValue({ sort: sortMock });
    countBidsMock.mockResolvedValue(3);
    aggregateBidsMock.mockResolvedValue([
      {
        _id: bidder1Id,
        bidCount: 2,
        highestAmount: 1600,
        firstBidAt: new Date("2026-12-04T10:00:00Z"),
        lastBidAt: new Date("2026-12-04T10:05:00Z"),
      },
      {
        _id: bidder2Id,
        bidCount: 1,
        highestAmount: 1300,
        firstBidAt: new Date("2026-12-04T10:02:00Z"),
        lastBidAt: new Date("2026-12-04T10:02:00Z"),
      },
    ]);

    await getAdminAuctionBids(
      { params: { auctionId }, query: { page: "1", limit: "50" } },
      res,
    );

    expect(res.status).toHaveBeenCalledWith(200);
    const body = res.json.mock.calls[0][0];
    expect(body.bids).toHaveLength(3);
    expect(body.bids[0]).toMatchObject({
      _id: "b3",
      bidderId: bidder1Id,
      amount: 1600,
      bidderLabel: expect.stringMatching(/^Bidder [a-f0-9]{7}$/),
    });
    expect(body.bidderSummary).toHaveLength(2);
    expect(body.bidderSummary[0]).toMatchObject({
      bidderId: bidder1Id,
      bidCount: 2,
      highestAmount: 1600,
    });
  });

  it("force-cancels live auctions, clears cache, and emits auction_cancelled over socket", async () => {
    const emitMock = jest.fn();
    const ioMock = { to: jest.fn().mockReturnValue({ emit: emitMock }) };

    // Missing reason -> 400
    await adminCancelAuction(
      { params: { auctionId }, user: { id: adminId }, body: { reason: "   " }, app: { get: () => ioMock } },
      res,
    );
    expect(res.status).toHaveBeenCalledWith(400);

    // Ended auction -> 409
    res.status.mockClear();
    findAuctionByIdMock.mockResolvedValueOnce({
      _id: auctionId,
      sellerId,
      startAuctionAt: new Date(Date.now() - 86400000 * 3),
      auctionDuration: 1,
      auctionDurationUnit: "days",
      moderationStatus: "approved",
      cancelledAt: null,
    });
    await adminCancelAuction(
      { params: { auctionId }, user: { id: adminId }, body: { reason: "Late cancel" }, app: { get: () => ioMock } },
      res,
    );
    expect(res.status).toHaveBeenCalledWith(409);

    // Live auction -> 200
    res.status.mockClear();
    const liveAuctionDoc = {
      _id: auctionId,
      productId: new mongoose.Types.ObjectId().toHexString(),
      sellerId,
      startingPrice: 500,
      currentPrice: 1200,
      totalBids: 2,
      uniqueBidders: [bidder1Id, bidder2Id],
      startAuctionAt: new Date(Date.now() - 10000),
      auctionDuration: 1,
      auctionDurationUnit: "days",
      moderationStatus: "approved",
      cancelledAt: null,
      save: jest.fn().mockResolvedValue(true),
      toObject() {
        return { ...this };
      },
    };
    findAuctionByIdMock.mockResolvedValueOnce(liveAuctionDoc);

    await adminCancelAuction(
      {
        params: { auctionId },
        user: { id: adminId },
        body: { reason: "Detected shill bidding" },
        app: { get: jest.fn().mockReturnValue(ioMock) },
      },
      res,
    );

    expect(res.status).toHaveBeenCalledWith(200);
    expect(deleteBidsMock).toHaveBeenCalledWith({ auctionId });
    expect(liveAuctionDoc.totalBids).toBe(0);
    expect(liveAuctionDoc.uniqueBidders).toEqual([]);
    expect(liveAuctionDoc.currentPrice).toBe(500);
    expect(liveAuctionDoc.cancelledAt).toBeInstanceOf(Date);
    expect(liveAuctionDoc.cancelReason).toBe("Detected shill bidding");
    expect(liveAuctionDoc.cancelledBy).toBe(adminId);
    expect(clearCacheMock).toHaveBeenCalledWith(`rate_limit:bid:${auctionId}:*`);
    expect(clearCacheMock).toHaveBeenCalledWith("all_auctions:*");
    expect(ioMock.to).toHaveBeenCalledWith(auctionId);
    expect(emitMock).toHaveBeenCalledWith("auction_cancelled", {
      auctionId,
      reason: "Detected shill bidding",
    });
  });
});
