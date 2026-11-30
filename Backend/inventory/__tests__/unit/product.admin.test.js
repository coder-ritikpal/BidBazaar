process.env.INTERNAL_AUTH_TOKEN_SECRET = "test_internal_secret";
import { jest } from "@jest/globals";

const uploadProductImages = jest.fn();
const deleteProductImages = jest.fn();

jest.unstable_mockModule("../../src/services/imagekit.service.js", () => ({
  uploadProductImages,
  deleteProductImages,
}));

import request from "supertest";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { buildProductPayload } from "../helpers/product.helper.js";

let app;
let productModel;

beforeAll(async () => {
  ({ default: app } = await import("../../src/app.js"));
  ({ default: productModel } = await import("../../src/models/product.model.js"));
});

const signToken = (userId, role = "user") =>
  jwt.sign({ id: String(userId), role }, process.env.JWT_SECRET);

describe("Inventory - Admin Product Moderation", () => {
  const adminId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  const adminToken = signToken(adminId, "admin");
  const userToken = signToken(userId, "user");

  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ auction: { _id: new mongoose.Types.ObjectId().toString() } }),
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    delete global.fetch;
  });

  it("blocks regular users from admin product moderation routes", async () => {
    const productId = new mongoose.Types.ObjectId();

    const listRes = await request(app)
      .get("/api/products/admin")
      .set("Authorization", `Bearer ${userToken}`);
    expect(listRes.status).toBe(403);

    const approveRes = await request(app)
      .patch(`/api/products/admin/${productId}/approve`)
      .set("Authorization", `Bearer ${userToken}`);
    expect(approveRes.status).toBe(403);

    const rejectRes = await request(app)
      .patch(`/api/products/admin/${productId}/reject`)
      .set("Authorization", `Bearer ${userToken}`)
      .send({ reason: "Suspicious" });
    expect(rejectRes.status).toBe(403);

    const removeRes = await request(app)
      .delete(`/api/products/admin/${productId}`)
      .set("Authorization", `Bearer ${userToken}`)
      .send({ reason: "Suspicious" });
    expect(removeRes.status).toBe(403);
  });

  it("lists all products with stats, overdue detection, and sellerIds filter", async () => {
    const sellerA = new mongoose.Types.ObjectId();
    const sellerB = new mongoose.Types.ObjectId();
    const eightDaysAgo = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);

    await productModel.create(
      buildProductPayload(sellerA, {
        title: "Old Pending Watch",
        reviewStatus: "under_review",
        submittedAt: eightDaysAgo,
      }),
    );
    await productModel.create(
      buildProductPayload(sellerB, {
        title: "Approved Guitar",
        category: "Music",
        reviewStatus: "approved",
        moderatedAt: new Date(),
      }),
    );
    await productModel.create(
      buildProductPayload(sellerB, {
        title: "Rejected Lamp",
        reviewStatus: "rejected",
        rejectionReason: "Unclear photo",
      }),
    );

    const allRes = await request(app)
      .get("/api/products/admin")
      .set("Authorization", `Bearer ${adminToken}`);

    expect(allRes.status).toBe(200);
    expect(allRes.body.stats).toEqual({
      total: 3,
      under_review: 1,
      approved: 1,
      rejected: 1,
      overdue: 1,
    });
    // Oldest pending item prioritized at top
    expect(allRes.body.products[0].title).toBe("Old Pending Watch");
    expect(allRes.body.products[0].isOverdue).toBe(true);

    const sellerFilterRes = await request(app)
      .get("/api/products/admin")
      .query({ sellerIds: sellerA.toString() })
      .set("Authorization", `Bearer ${adminToken}`);
    expect(sellerFilterRes.status).toBe(200);
    expect(sellerFilterRes.body.products).toHaveLength(1);
    expect(sellerFilterRes.body.products[0].title).toBe("Old Pending Watch");
  });

  it("approves an under_review product and starts Start-Now auctions immediately", async () => {
    const sellerId = new mongoose.Types.ObjectId();
    const auctionId = new mongoose.Types.ObjectId();
    const pastPlaceholder = new Date(Date.now() - 2 * 60 * 60 * 1000);

    const product = await productModel.create(
      buildProductPayload(sellerId, {
        title: "Vintage Coin",
        reviewStatus: "under_review",
        startOption: "now",
        startAuctionAt: pastPlaceholder,
        reviewEndsAt: pastPlaceholder,
        auctionId,
      }),
    );

    const beforeApprove = Date.now();
    const res = await request(app)
      .patch(`/api/products/admin/${product._id}/approve`)
      .set("Authorization", `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.product.reviewStatus).toBe("approved");
    expect(res.body.product.canEdit).toBe(false);
    expect(new Date(res.body.product.startAuctionAt).getTime()).toBeGreaterThanOrEqual(
      beforeApprove - 1000,
    );

    expect(global.fetch).toHaveBeenCalledTimes(1);
    const [calledUrl, calledOptions] = global.fetch.mock.calls[0];
    expect(calledUrl).toContain(`/api/auctions/${auctionId}/moderate`);
    expect(calledOptions.method).toBe("PATCH");
    expect(JSON.parse(calledOptions.body)).toMatchObject({
      moderationStatus: "approved",
    });
  });

  it("requires a reason to reject a pending product and hides it in rejected state", async () => {
    const sellerId = new mongoose.Types.ObjectId();
    const auctionId = new mongoose.Types.ObjectId();

    const product = await productModel.create(
      buildProductPayload(sellerId, {
        reviewStatus: "under_review",
        auctionId,
      }),
    );

    const badRes = await request(app)
      .patch(`/api/products/admin/${product._id}/reject`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "   " });
    expect(badRes.status).toBe(400);

    const res = await request(app)
      .patch(`/api/products/admin/${product._id}/reject`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Photos are blurry" });

    expect(res.status).toBe(200);
    expect(res.body.product.reviewStatus).toBe("rejected");
    expect(res.body.product.rejectionReason).toBe("Photos are blurry");
    expect(res.body.product.canEdit).toBe(true);

    const [, calledOptions] = global.fetch.mock.calls[0];
    expect(JSON.parse(calledOptions.body)).toMatchObject({
      moderationStatus: "rejected",
    });
  });

  it("force-removes an approved listing (cancels auction) or permanently deletes it", async () => {
    const sellerId = new mongoose.Types.ObjectId();
    const auctionId = new mongoose.Types.ObjectId();

    const liveProduct = await productModel.create(
      buildProductPayload(sellerId, {
        reviewStatus: "approved",
        auctionId,
      }),
    );

    const removeRes = await request(app)
      .delete(`/api/products/admin/${liveProduct._id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Counterfeit item", permanent: false });

    expect(removeRes.status).toBe(200);
    expect(removeRes.body.deleted).toBe(false);
    expect(removeRes.body.product.reviewStatus).toBe("rejected");
    expect(removeRes.body.product.rejectionReason).toBe("Counterfeit item");
    expect(removeRes.body.product.auctionId).toBeNull();

    const [, cancelOptions] = global.fetch.mock.calls[0];
    expect(JSON.parse(cancelOptions.body)).toMatchObject({
      moderationStatus: "rejected",
      forceCancel: true,
      reason: "Counterfeit item",
    });

    const permRes = await request(app)
      .delete(`/api/products/admin/${liveProduct._id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Spam", permanent: true });

    expect(permRes.status).toBe(200);
    expect(permRes.body.deleted).toBe(true);
    expect(deleteProductImages).toHaveBeenCalledTimes(1);
    expect(await productModel.findById(liveProduct._id)).toBeNull();
  });
});
