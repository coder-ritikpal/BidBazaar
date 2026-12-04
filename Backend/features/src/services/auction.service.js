import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import auctionModel from "../models/auction.model.js";
import bidModel from "../models/bid.model.js";
import { publishToQueue } from "../broker/rabbit.js";
import config from "../config/config.js";
import { AUCTION_DURATION_UNITS } from "../constants/auction.constants.js";
import { getCache, setCache, clearCache } from "../cache/redis.js";
import {
  AUCTION_EFFECTIVE_END_TIME_EXPR,
  ensureMinAuctionDuration,
  isValidDurationUnit,
  getAuctionEndTime,
  getAuctionStatus,
  toAuctionResponse,
} from "../utils/auction.utils.js";

const clearAuctionCache = () => clearCache("all_auctions:*");
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const clearAuctionBidState = async (auction) => {
  if (typeof bidModel.deleteMany === "function") {
    await bidModel.deleteMany({ auctionId: auction._id });
  }
  auction.totalBids = 0;
  auction.uniqueBidders = [];
  auction.winnerId = undefined;
  auction.winningBidId = undefined;
  if (auction.startingPrice !== undefined) {
    auction.currentPrice = auction.startingPrice;
  }
  await clearCache(`rate_limit:bid:${auction._id}:*`);
};

/**
 * Triggers automatic order creation in the Cart service for a won auction.
 */
export const triggerAutoCreateOrder = (auction, retries = 5, initialDelay = 2000) => {
  if (!config.CART_SERVICE_URL || !config.INTERNAL_AUTH_TOKEN_SECRET) {
    console.error("Missing config for internal cart service call.");
    return;
  }

  const url = new URL("/api/orders/internal/auto-create", config.CART_SERVICE_URL);

  const attempt = async (currentRetry, delay) => {
    try {
      const internalToken = jwt.sign(
        { service: "features-service" },
        config.INTERNAL_AUTH_TOKEN_SECRET,
        { expiresIn: "5m" },
      );

      const response = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${internalToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ auctionId: auction._id }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`HTTP ${response.status}: ${errorText}`);
      }

      auction.orderCreatedAt = new Date();
      await auction.save();

      console.log(`Order auto-created successfully for auction ${auction._id}`);
    } catch (err) {
      if (currentRetry > 0) {
        console.warn(
          `Failed to auto-create order for auction ${auction._id}. Retrying in ${delay}ms... (${currentRetry} retries left). Error: ${err.message}`,
        );
        const retryTimer = setTimeout(() => attempt(currentRetry - 1, delay * 2), delay);
        retryTimer.unref?.();
      } else {
        console.error(`CRITICAL: Exhausted all retries for auto-creating order for auction ${auction._id}. Error:`, err);
      }
    }
  };

  attempt(retries, initialDelay);
};

/**
 * Transitions auction state (live events, resolving winners, setting deleteAt, and publish events).
 */
export const processAuctionTransitions = async (auction) => {
  if (auction.moderationStatus === "pending" || auction.moderationStatus === "rejected") {
    return auction;
  }

  const endAuctionAtTime = getAuctionEndTime(auction).getTime();
  const currentStatus = getAuctionStatus(auction);
  let shouldSave = false;

  if (currentStatus === "live" && !auction.isLiveEventPublished) {
    auction.isLiveEventPublished = true;
    shouldSave = true;
    publishToQueue("auction_live", {
      sellerId: auction.sellerId?.toString() || null,
      title: auction.title,
      startingPrice: auction.startingPrice,
    }).catch((err) => console.error("Could not publish auction_live to queue", err));
  }

  if (currentStatus === "ended" && !auction.cancelledAt) {
    let winnerResolutionPending = false;
    if (!auction.winnerId) {
      const latestAuction = await auction.constructor
        .findById(auction._id)
        .select("winnerId winningBidId currentPrice totalBids bids")
        .lean();

      if (latestAuction?.winnerId) {
        auction.winnerId = latestAuction.winnerId;
        auction.winningBidId = latestAuction.winningBidId;
        auction.currentPrice = latestAuction.currentPrice;
      } else if (latestAuction?.totalBids > 0 || latestAuction?.bids?.length) {
        winnerResolutionPending = true;
        const bidQuery = {
          auctionId: auction._id,
          amount: latestAuction.currentPrice,
        };
        if (latestAuction.bids?.length) {
          bidQuery._id = { $in: latestAuction.bids };
        }
        const winningBid = await bidModel
          .findOne(bidQuery)
          .sort({ createdAt: -1 });

        if (winningBid) {
          const updateFilter = {
            _id: auction._id,
            $or: [{ winnerId: { $exists: false } }, { winnerId: null }],
            currentPrice: latestAuction.currentPrice,
          };
          if (latestAuction.bids?.length) {
            updateFilter.bids = winningBid._id;
          }
          const atomicallyUpdatedAuction = await auction.constructor.findOneAndUpdate(
            updateFilter,
            {
              $set: {
                winnerId: winningBid.bidderId,
                winningBidId: winningBid._id,
              },
            },
            { new: true },
          );

          if (atomicallyUpdatedAuction) {
            auction.winnerId = atomicallyUpdatedAuction.winnerId;
            auction.winningBidId = atomicallyUpdatedAuction.winningBidId;
            winnerResolutionPending = false;

            triggerAutoCreateOrder(atomicallyUpdatedAuction);

            publishToQueue("auction_won", {
              auctionId: atomicallyUpdatedAuction._id?.toString() || null,
              winnerId: atomicallyUpdatedAuction.winnerId?.toString() || null,
              price: atomicallyUpdatedAuction.currentPrice,
            }).catch((err) => console.error("Could not publish auction_won to queue", err));
          }
        }
      }
    }

    if (!winnerResolutionPending && !auction.deleteAt) {
      auction.deleteAt = new Date(endAuctionAtTime + 48 * 60 * 60 * 1000);
      shouldSave = true;
    }

    if (!winnerResolutionPending && !auction.isEndedEventPublished) {
      auction.isEndedEventPublished = true;
      shouldSave = true;
      publishToQueue("auction_ended", {
        sellerId: auction.sellerId?.toString() || null,
        title: auction.title,
        currentPrice: auction.currentPrice,
        winnerId: auction.winnerId ? auction.winnerId.toString() : null,
      }).catch((err) => console.error("Could not publish auction_ended to queue", err));
    }
  }

  if (shouldSave) {
    await auction.save();
  }

  return auction;
};

/**
 * Creates a new auction linked to a product.
 */
export const createAuction = async (body) => {
  const existingAuction = await auctionModel.findOne({
    productId: body.productId,
    cancelledAt: null,
  });
  if (existingAuction) {
    return {
      isExisting: true,
      auction: await toAuctionResponse(existingAuction),
    };
  }

  if (!isValidDurationUnit(body.auctionDurationUnit)) {
    const error = new Error(`Auction duration unit must be one of: ${AUCTION_DURATION_UNITS.join(", ")}.`);
    error.statusCode = 400;
    throw error;
  }

  ensureMinAuctionDuration(body.auctionDuration, body.auctionDurationUnit);

  const reviewEndsAtDate = new Date(body.reviewEndsAt);
  const startAuctionAtDate = new Date(body.startAuctionAt);
  const now = new Date();

  if (isNaN(reviewEndsAtDate.getTime()) || isNaN(startAuctionAtDate.getTime())) {
    const error = new Error("Invalid date format for reviewEndsAt or startAuctionAt.");
    error.statusCode = 400;
    throw error;
  }

  const moderationStatus =
    body.moderationStatus === "pending" || body.moderationStatus === "rejected"
      ? body.moderationStatus
      : "approved";

  if (moderationStatus === "approved" && reviewEndsAtDate <= now) {
    const error = new Error("Review end time must be in the future.");
    error.statusCode = 400;
    throw error;
  }

  if (startAuctionAtDate < reviewEndsAtDate) {
    const error = new Error("Auction start time must be at or after the review period ends.");
    error.statusCode = 400;
    throw error;
  }

  const auction = await auctionModel.create({
    productId: body.productId,
    sellerId: body.sellerId,
    title: body.title,
    description: body.description,
    category: body.category,
    startingPrice: Number(body.startingPrice),
    currentPrice: Number(body.startingPrice),
    reviewEndsAt: body.reviewEndsAt,
    startAuctionAt: body.startAuctionAt,
    auctionDuration: Number(body.auctionDuration),
    auctionDurationUnit: body.auctionDurationUnit,
    moderationStatus,
    size: body.size,
    sizeUnit: body.sizeUnit,
    weight: body.weight,
    weightUnit: body.weightUnit,
    brand: body.brand,
    condition: body.condition,
    color: body.color,
    material: body.material,
    images: body.images || [],
  });

  if (moderationStatus === "approved") {
    await clearAuctionCache();
  }

  return {
    isExisting: false,
    auction: await toAuctionResponse(auction),
  };
};

/**
 * Fetches all active auctions, cached in Redis for 15s.
 */
export const getAuctions = async ({ page = 1, limit = 50 } = {}) => {
  const pageNumber = Math.max(1, Number.parseInt(page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 50));
  const cacheKey = `all_auctions:${pageNumber}:${pageSize}`;
  const cachedAuctions = await getCache(cacheKey);
  if (cachedAuctions) {
    return { cached: true, ...cachedAuctions };
  }

  const now = new Date();
  const filter = {
    $and: [
      { cancelledAt: null },
      { moderationStatus: { $nin: ["pending", "rejected"] } },
      {
        $or: [{ deleteAt: null }, { deleteAt: { $gt: now } }],
      },
    ],
  };
  let [auctions, total] = await Promise.all([
    auctionModel.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((pageNumber - 1) * pageSize)
      .limit(pageSize),
    auctionModel.countDocuments(filter),
  ]);

  // If page 1 has fewer than MIN_AUCTIONS (e.g. all auctions ended, even > 3 weeks ago),
  // backfill with the most recently ended auctions so featured/home views never appear empty.
  const MIN_AUCTIONS = 4;
  if (pageNumber === 1 && auctions.length < MIN_AUCTIONS) {
    const existingIdSet = new Set(auctions.map((a) => String(a._id)));
    const needed = MIN_AUCTIONS - auctions.length;
    const fallbackResults = await auctionModel.find({
      cancelledAt: null,
      moderationStatus: { $nin: ["pending", "rejected"] },
      _id: { $nin: Array.from(existingIdSet) },
    })
      .sort({ endAuctionAt: -1, createdAt: -1, _id: -1 })
      .skip(0)
      .limit(needed);

    const uniqueFallbacks = (fallbackResults || []).filter(
      (a) => a && a._id && !existingIdSet.has(String(a._id))
    );

    if (uniqueFallbacks.length > 0) {
      auctions = [...auctions, ...uniqueFallbacks];
      total = Math.max(total, auctions.length);
    }
  }

  const processedAuctions = await Promise.all(auctions.map(toAuctionResponse));
  const result = {
    auctions: processedAuctions,
    pagination: {
      page: pageNumber,
      limit: pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  };
  await setCache(cacheKey, result, 15);

  return { cached: false, ...result };
};

/**
 * Fetches a single auction by ID, resolving any pending transitions on-demand.
 */
export const getAuctionById = async (auctionId, viewingUser = null) => {
  if (!mongoose.Types.ObjectId.isValid(auctionId)) {
    const error = new Error("Invalid auction ID format.");
    error.statusCode = 400;
    throw error;
  }

  let auction = await auctionModel.findById(auctionId);
  if (!auction) {
    const error = new Error("Auction not found");
    error.statusCode = 404;
    throw error;
  }

  if (auction.moderationStatus === "pending" || auction.moderationStatus === "rejected") {
    const viewerId = viewingUser?.id ? String(viewingUser.id) : null;
    const isSeller = Boolean(viewerId && String(auction.sellerId) === viewerId);
    const isAdmin = viewingUser?.role === "admin";
    if (!isSeller && !isAdmin) {
      const error = new Error("Auction not found");
      error.statusCode = 404;
      throw error;
    }
  }

  const currentStatus = getAuctionStatus(auction);
  if (
    currentStatus === "ended" &&
    !auction.cancelledAt &&
    ((!auction.winnerId && ((typeof auction.totalBids === "number" && auction.totalBids > 0) || (Array.isArray(auction.bids) && auction.bids.length > 0))) || !auction.deleteAt)
  ) {
    auction = await processAuctionTransitions(auction);
  }

  return toAuctionResponse(auction);
};

/**
 * Updates an auction's listing details.
 */
export const updateAuction = async (auctionId, body) => {
  const auction = await auctionModel.findById(auctionId);
  if (!auction) {
    const error = new Error("Auction not found");
    error.statusCode = 404;
    throw error;
  }

  const nextDuration = body.auctionDuration ?? auction.auctionDuration;
  const nextUnit = body.auctionDurationUnit ?? auction.auctionDurationUnit;
  if (!isValidDurationUnit(nextUnit)) {
    const error = new Error(`Auction duration unit must be one of: ${AUCTION_DURATION_UNITS.join(", ")}.`);
    error.statusCode = 400;
    throw error;
  }
  ensureMinAuctionDuration(nextDuration, nextUnit);

  const nextReviewEndsAt = new Date(body.reviewEndsAt ?? auction.reviewEndsAt);
  const nextStartAuctionAt = new Date(body.startAuctionAt ?? auction.startAuctionAt);
  const now = new Date();

  if (isNaN(nextReviewEndsAt.getTime()) || isNaN(nextStartAuctionAt.getTime())) {
    const error = new Error("Invalid date format for reviewEndsAt or startAuctionAt.");
    error.statusCode = 400;
    throw error;
  }

  const nextModerationStatus =
    body.moderationStatus === "pending" ||
    body.moderationStatus === "approved" ||
    body.moderationStatus === "rejected"
      ? body.moderationStatus
      : auction.moderationStatus || "approved";

  if (body.reviewEndsAt !== undefined && nextModerationStatus === "approved" && nextReviewEndsAt <= now) {
    const error = new Error("Review end time must be in the future.");
    error.statusCode = 400;
    throw error;
  }

  if (nextStartAuctionAt < nextReviewEndsAt) {
    const error = new Error("Auction start time must be at or after the review period ends.");
    error.statusCode = 400;
    throw error;
  }

  const editableFields = {
    title: body.title,
    description: body.description,
    category: body.category,
    reviewEndsAt: body.reviewEndsAt,
    startAuctionAt: body.startAuctionAt,
    size: body.size,
    sizeUnit: body.sizeUnit,
    weight: body.weight,
    weightUnit: body.weightUnit,
    brand: body.brand,
    condition: body.condition,
    color: body.color,
    material: body.material,
    images: body.images,
  };

  for (const [key, value] of Object.entries(editableFields)) {
    if (value !== undefined) auction[key] = value;
  }

  if (body.moderationStatus !== undefined) {
    auction.moderationStatus = nextModerationStatus;
  }

  if (body.startingPrice !== undefined) {
    auction.startingPrice = Number(body.startingPrice);
    auction.currentPrice = Number(body.startingPrice);
  }

  if (body.auctionDuration !== undefined) {
    auction.auctionDuration = Number(body.auctionDuration);
  }
  if (body.auctionDurationUnit !== undefined) {
    auction.auctionDurationUnit = body.auctionDurationUnit;
  }

  const updatedAuction = await auction.save();
  await clearAuctionCache();
  return toAuctionResponse(updatedAuction);
};

/**
 * Deletes an auction by ID.
 */
export const deleteAuction = async (auctionId) => {
  const auction = await auctionModel.findByIdAndDelete(auctionId);
  if (!auction) {
    const error = new Error("Auction not found");
    error.statusCode = 404;
    throw error;
  }
  await clearAuctionCache();
  return true;
};

/**
 * Updates an auction's moderation state, schedule, or force-cancels it from Inventory Service.
 */
export const moderateAuction = async (auctionId, body = {}, io = null) => {
  if (!mongoose.Types.ObjectId.isValid(auctionId)) {
    const error = new Error("Invalid auction ID format.");
    error.statusCode = 400;
    throw error;
  }

  const auction = await auctionModel.findById(auctionId);
  if (!auction) {
    const error = new Error("Auction not found");
    error.statusCode = 404;
    throw error;
  }

  if (body.forceCancel) {
    if (auction.winnerId) {
      const error = new Error("Cannot remove an auction that has already ended with a winner.");
      error.statusCode = 409;
      throw error;
    }
    auction.cancelledAt = new Date();
    auction.cancelReason = body.reason || "Removed by administrator";
    if (body.adminId) {
      auction.cancelledBy = body.adminId;
    }
    auction.moderationStatus = "rejected";
    await clearAuctionBidState(auction);
  } else {
    if (
      body.moderationStatus === "pending" ||
      body.moderationStatus === "approved" ||
      body.moderationStatus === "rejected"
    ) {
      auction.moderationStatus = body.moderationStatus;
    }
    if (body.startAuctionAt !== undefined) {
      auction.startAuctionAt = new Date(body.startAuctionAt);
    }
    if (body.reviewEndsAt !== undefined) {
      auction.reviewEndsAt = new Date(body.reviewEndsAt);
    }
    if (body.cancelledAt === null) {
      auction.cancelledAt = null;
    }
  }

  await auction.save();
  await clearAuctionCache();

  if (body.forceCancel && io) {
    io.to(String(auction._id)).emit("auction_cancelled", {
      auctionId: String(auction._id),
      reason: body.reason || "Removed by administrator",
    });
  }

  return toAuctionResponse(auction);
};

/**
 * Finalizes an auction that has reached its scheduled end time.
 */
export const endAuction = async (auctionId, sellerId) => {
  if (!sellerId) {
    const error = new Error("Unauthorized. Please log in.");
    error.statusCode = 401;
    throw error;
  }

  if (!mongoose.Types.ObjectId.isValid(auctionId)) {
    const error = new Error("Invalid auction ID format.");
    error.statusCode = 400;
    throw error;
  }

  const auction = await auctionModel.findById(auctionId);
  if (!auction) {
    const error = new Error("Auction not found.");
    error.statusCode = 404;
    throw error;
  }

  if (auction.sellerId.toString() !== sellerId) {
    const error = new Error("You are not authorized to end this auction.");
    error.statusCode = 403;
    throw error;
  }

  const auctionStatus = getAuctionStatus(auction);
  if (auctionStatus !== "ended") {
    const error = new Error(
      auctionStatus === "cancelled"
        ? "A cancelled auction cannot be ended."
        : "An auction cannot be ended before its scheduled end time.",
    );
    error.statusCode = 400;
    throw error;
  }

  await processAuctionTransitions(auction);
  return toAuctionResponse(auction);
};

/**
 * Cancels an auction that has no active bids.
 */
export const cancelAuction = async (auctionId, sellerId) => {
  if (!sellerId) {
    const error = new Error("Unauthorized. Please log in.");
    error.statusCode = 401;
    throw error;
  }

  if (!mongoose.Types.ObjectId.isValid(auctionId)) {
    const error = new Error("Invalid auction ID format.");
    error.statusCode = 400;
    throw error;
  }

  const auction = await auctionModel.findById(auctionId);
  if (!auction) {
    const error = new Error("Auction not found.");
    error.statusCode = 404;
    throw error;
  }

  if (auction.sellerId.toString() !== sellerId) {
    const error = new Error("You are not authorized to cancel this auction.");
    error.statusCode = 403;
    throw error;
  }

  const hasBids =
    (typeof auction.totalBids === "number" && auction.totalBids > 0) ||
    (Array.isArray(auction.bids) && auction.bids.length > 0);
  if (hasBids) {
    const error = new Error("Cannot cancel an auction that has active bids.");
    error.statusCode = 400;
    throw error;
  }

  auction.cancelledAt = new Date();
  await auction.save();
  await clearAuctionCache();
  return toAuctionResponse(auction);
};

/**
 * Fetches all distinct auctions enrolled/bid on by the user.
 */
export const getEnrolledAuctionsByUser = async (userId) => {
  if (!userId) {
    const error = new Error("Unauthorized. Please log in.");
    error.statusCode = 401;
    throw error;
  }

  const auctionIds = await bidModel.distinct("auctionId", { bidderId: userId });
  if (!auctionIds || auctionIds.length === 0) {
    return [];
  }

  const auctions = await auctionModel.find({ _id: { $in: auctionIds } }).sort({ createdAt: -1 });
  return Promise.all(auctions.map(toAuctionResponse));
};

/**
 * Fetches all won auctions for the user.
 */
export const getWonAuctionsByUser = async (userId) => {
  if (!userId) {
    const error = new Error("Unauthorized. Please log in.");
    error.statusCode = 401;
    throw error;
  }

  const auctions = await auctionModel.find({ winnerId: userId }).sort({ createdAt: -1 });
  if (!auctions || auctions.length === 0) {
    return [];
  }

  return Promise.all(auctions.map(toAuctionResponse));
};

/**
 * Retries creating orders for any won auctions missing an orderCreatedAt timestamp.
 */
export const processUnresolvedOrders = async () => {
  const unresolvedAuctions = await auctionModel.find({
    winnerId: { $exists: true, $ne: null },
    orderCreatedAt: null,
  });

  for (const auction of unresolvedAuctions) {
    triggerAutoCreateOrder(auction, 1, 0);
  }
  return unresolvedAuctions.length;
};

const ADMIN_ELIGIBLE_AUCTION_FILTER = {
  $or: [
    { moderationStatus: { $nin: ["pending", "rejected"] } },
    { cancelledAt: { $ne: null } },
  ],
};

const buildAdminStatusFilter = (status, now) => {
  switch (status) {
    case "live":
      return {
        cancelledAt: null,
        moderationStatus: { $nin: ["pending", "rejected"] },
        startAuctionAt: { $lte: now },
        $expr: { $gt: [AUCTION_EFFECTIVE_END_TIME_EXPR, now] },
      };
    case "upcoming":
      return {
        cancelledAt: null,
        moderationStatus: { $nin: ["pending", "rejected"] },
        startAuctionAt: { $gt: now },
      };
    case "ended":
      return {
        cancelledAt: null,
        moderationStatus: { $nin: ["pending", "rejected"] },
        $expr: { $lte: [AUCTION_EFFECTIVE_END_TIME_EXPR, now] },
      };
    case "cancelled":
      return { cancelledAt: { $ne: null } };
    case "unresolved":
      return {
        cancelledAt: null,
        moderationStatus: { $nin: ["pending", "rejected"] },
        winnerId: { $exists: true, $ne: null },
        orderCreatedAt: null,
        $expr: { $lte: [AUCTION_EFFECTIVE_END_TIME_EXPR, now] },
      };
    default:
      return ADMIN_ELIGIBLE_AUCTION_FILTER;
  }
};

/**
 * Fetches paginated auctions with global lifecycle stats, search, and filters for Admin Console.
 */
export const getAdminAuctions = async ({
  page = 1,
  limit = 15,
  search = "",
  status = "",
  category = "",
  userIds = "",
} = {}) => {
  const pageNumber = Math.max(1, Number.parseInt(page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 15));
  const now = new Date();

  const andConditions = [buildAdminStatusFilter(status, now)];

  const trimmedCategory = typeof category === "string" ? category.trim() : "";
  if (trimmedCategory) {
    andConditions.push({ category: trimmedCategory });
  }

  const parsedUserIds = (
    Array.isArray(userIds)
      ? userIds
      : typeof userIds === "string" && userIds.trim()
        ? userIds.split(",")
        : []
  )
    .map((id) => String(id).trim())
    .filter((id) => mongoose.Types.ObjectId.isValid(id))
    .map((id) => new mongoose.Types.ObjectId(id));

  const trimmedSearch = typeof search === "string" ? search.trim() : "";
  if (trimmedSearch || parsedUserIds.length > 0) {
    const searchOr = [];
    if (trimmedSearch) {
      const regex = new RegExp(escapeRegex(trimmedSearch), "i");
      searchOr.push(
        { title: regex },
        { category: regex },
        { brand: regex },
      );
      if (mongoose.Types.ObjectId.isValid(trimmedSearch)) {
        const objectId = new mongoose.Types.ObjectId(trimmedSearch);
        searchOr.push(
          { _id: objectId },
          { productId: objectId },
          { sellerId: objectId },
          { winnerId: objectId },
        );
      }
    }
    if (parsedUserIds.length > 0) {
      searchOr.push(
        { sellerId: { $in: parsedUserIds } },
        { winnerId: { $in: parsedUserIds } },
        { uniqueBidders: { $in: parsedUserIds } },
      );
    }
    andConditions.push({ $or: searchOr });
  }

  const filter = andConditions.length === 1 ? andConditions[0] : { $and: andConditions };
  const sortOrder =
    status === "upcoming"
      ? { startAuctionAt: 1, _id: -1 }
      : { createdAt: -1, _id: -1 };

  const [auctions, total, totalAll, liveCount, upcomingCount, endedCount, cancelledCount, unresolvedCount] =
    await Promise.all([
      auctionModel
        .find(filter)
        .sort(sortOrder)
        .skip((pageNumber - 1) * pageSize)
        .limit(pageSize)
        .lean(),
      auctionModel.countDocuments(filter),
      auctionModel.countDocuments(ADMIN_ELIGIBLE_AUCTION_FILTER),
      auctionModel.countDocuments(buildAdminStatusFilter("live", now)),
      auctionModel.countDocuments(buildAdminStatusFilter("upcoming", now)),
      auctionModel.countDocuments(buildAdminStatusFilter("ended", now)),
      auctionModel.countDocuments(buildAdminStatusFilter("cancelled", now)),
      auctionModel.countDocuments(buildAdminStatusFilter("unresolved", now)),
    ]);

  const processedAuctions = await Promise.all(auctions.map((auction) => toAuctionResponse(auction)));

  return {
    auctions: processedAuctions,
    stats: {
      total: totalAll,
      live: liveCount,
      upcoming: upcomingCount,
      ended: endedCount,
      cancelled: cancelledCount,
      unresolvedOrders: unresolvedCount,
    },
    pagination: {
      page: pageNumber,
      limit: pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  };
};

/**
 * Force-cancels a live or upcoming auction by an administrator, clearing Redis cache
 * and notifying connected viewers via Socket.IO.
 */
export const adminCancelAuction = async ({ auctionId, adminId, reason, io = null }) => {
  if (!mongoose.Types.ObjectId.isValid(auctionId)) {
    const error = new Error("Invalid auction ID format.");
    error.statusCode = 400;
    throw error;
  }

  const trimmedReason = typeof reason === "string" ? reason.trim() : "";
  if (!trimmedReason) {
    const error = new Error("Cancellation reason is required.");
    error.statusCode = 400;
    throw error;
  }

  const auction = await auctionModel.findById(auctionId);
  if (!auction) {
    const error = new Error("Auction not found.");
    error.statusCode = 404;
    throw error;
  }

  const currentStatus = getAuctionStatus(auction);
  if (currentStatus === "cancelled") {
    const error = new Error("Auction is already cancelled.");
    error.statusCode = 400;
    throw error;
  }
  if (currentStatus === "ended") {
    const error = new Error("Ended auctions cannot be cancelled.");
    error.statusCode = 409;
    throw error;
  }

  auction.cancelledAt = new Date();
  auction.cancelReason = trimmedReason;
  auction.cancelledBy = adminId || null;
  await clearAuctionBidState(auction);
  await auction.save();
  await clearAuctionCache();

  if (io) {
    io.to(String(auction._id)).emit("auction_cancelled", {
      auctionId: String(auction._id),
      reason: trimmedReason,
    });
  }

  Promise.resolve(
    publishToQueue("auction_cancelled", {
      auctionId: String(auction._id),
      productId: auction.productId ? String(auction.productId) : null,
      sellerId: auction.sellerId ? String(auction.sellerId) : null,
      reason: trimmedReason,
    }),
  ).catch((err) => console.error("Could not publish auction_cancelled to queue", err));

  return toAuctionResponse(auction);
};

