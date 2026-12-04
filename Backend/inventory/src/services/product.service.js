import mongoose from "mongoose";
import productModel from "../models/product.model.js";
import { uploadProductImages, deleteProductImages } from "./imagekit.service.js";
import {
  createAuctionForProduct,
  updateAuctionForProduct,
  deleteAuctionForProduct,
  moderateAuctionForProduct,
} from "./auction.service.js";
import { publishToQueue } from "../broker/rabbit.js";
import config from "../config/config.js";
import { PRODUCT_CATEGORIES } from "../constants/product.constants.js";
import {
  MIN_AUCTION_DURATION_MS,
  OVERDUE_REVIEW_MS,
  toDurationMs,
  toProductResponse,
  resolveReviewTimeline,
} from "../utils/product.utils.js";

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Fetch all products (no automatic timer approval).
 */
export const getProducts = async ({ page = 1, limit = 10 } = {}) => {
  const pageNumber = Math.max(1, Number.parseInt(page, 10) || 1);
  const pageSize = Math.min(100, Math.max(10, Number.parseInt(limit, 10) || 10));

  const [products, total] = await Promise.all([
    productModel
      .find({})
      .sort({ createdAt: -1, _id: -1 })
      .skip((pageNumber - 1) * pageSize)
      .limit(pageSize)
      .lean(),
    productModel.countDocuments({}),
  ]);

  return {
    products: products.map((product) => toProductResponse(product)),
    pagination: {
      page: pageNumber,
      limit: pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  };
};

/**
 * Fetch all products belonging to a specific seller.
 */
export const getSellerProducts = async (sellerId, { page = 1, limit = 10 } = {}) => {
  if (!sellerId) {
    const error = new Error("Unauthorized");
    error.statusCode = 401;
    throw error;
  }

  const pageNumber = Math.max(1, Number.parseInt(page, 10) || 1);
  const pageSize = Math.min(100, Math.max(10, Number.parseInt(limit, 10) || 10));

  const filter = { sellerId };
  const [products, total] = await Promise.all([
    productModel
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((pageNumber - 1) * pageSize)
      .limit(pageSize)
      .lean(),
    productModel.countDocuments(filter),
  ]);

  return {
    products: products.map((product) => toProductResponse(product)),
    pagination: {
      page: pageNumber,
      limit: pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  };
};

/**
 * Fetch a single product by ID for a seller.
 */
export const getProductById = async (productId, sellerId) => {
  if (!sellerId) {
    const error = new Error("Unauthorized");
    error.statusCode = 401;
    throw error;
  }

  const product = await productModel.findOne({
    _id: productId,
    sellerId,
  });

  if (!product) {
    const error = new Error("Product not found");
    error.statusCode = 404;
    throw error;
  }

  return toProductResponse(product);
};

/**
 * Create a new product listing and initiate its associated auction.
 */
export const createProduct = async ({ sellerId, body, files }) => {
  if (!sellerId) {
    const error = new Error("Unauthorized");
    error.statusCode = 401;
    throw error;
  }

  // Validate start time for 'later' option
  if (body.startOption === "later") {
    if (!body.startAuctionAt) {
      const error = new Error("Start time is required when scheduling for later.");
      error.statusCode = 400;
      throw error;
    }
    if (new Date(body.startAuctionAt).getTime() <= Date.now()) {
      const error = new Error("Scheduled start time must be in the future.");
      error.statusCode = 400;
      throw error;
    }
  }

  const resolvedStartOption = body.startOption === "later" ? "later" : "now";
  const { reviewEndsAt, startAuctionAt } = resolveReviewTimeline({
    startOption: resolvedStartOption,
    startAuctionAt: body.startAuctionAt,
  });

  if (
    toDurationMs(body.auctionDuration, body.auctionDurationUnit) <
    MIN_AUCTION_DURATION_MS
  ) {
    const error = new Error(
      `Auction duration must be at least ${config.MIN_AUCTION_DURATION_MINUTES || 5} minutes.`,
    );
    error.statusCode = 400;
    throw error;
  }

  const images = files?.length ? await uploadProductImages(files) : [];
  if (images.length < 1) {
    const error = new Error("Please upload at least one image.");
    error.statusCode = 400;
    throw error;
  }

  const product = await productModel.create({
    title: body.title,
    description: body.description,
    price: Number(body.price),
    category: body.category,
    size: body.size,
    sizeUnit: body.sizeUnit,
    weight: Number(body.weight),
    weightUnit: body.weightUnit,
    color: body.color,
    material: body.material,
    brand: body.brand,
    condition: body.condition,
    reviewStatus: "under_review",
    reviewEndsAt,
    startOption: resolvedStartOption,
    startAuctionAt,
    auctionDuration: Number(body.auctionDuration),
    auctionDurationUnit: body.auctionDurationUnit,
    sellerId,
    submittedAt: new Date(),
    images,
  });

  console.log("Inventory Service: Product created with _id:", product._id);

  try {
    const auctionResponse = await createAuctionForProduct(product);
    product.auctionId = auctionResponse.auction?._id;
    await product.save();
  } catch (auctionError) {
    await product.deleteOne();
    if (typeof deleteProductImages === "function") {
      try {
        await deleteProductImages(images);
      } catch (deleteError) {
        console.error(
          "Failed to delete product images after auction creation failure:",
          deleteError.message,
        );
      }
    }
    const error = new Error("Product review started, but auction creation failed");
    error.statusCode = 502;
    error.details = "Could not create the auction for this product.";
    throw error;
  }

  publishToQueue("product_listed", {
    sellerId: product.sellerId.toString(),
    title: product.title,
    price: product.price,
  }).catch((err) =>
    console.error("Failed to publish product_listed event:", err),
  );

  return toProductResponse(product);
};

/**
 * Update an existing product during its review period.
 */
export const updateProduct = async ({ productId, sellerId, body, files }) => {
  if (!sellerId) {
    const error = new Error("Unauthorized");
    error.statusCode = 401;
    throw error;
  }

  const product = await productModel.findOne({
    _id: productId,
    sellerId,
  });

  if (!product) {
    const error = new Error("Product not found");
    error.statusCode = 404;
    throw error;
  }

  if (product.reviewStatus === "approved") {
    const error = new Error(
      "Approved items can no longer be modified.",
    );
    error.statusCode = 403;
    throw error;
  }

  const wasRejected = product.reviewStatus === "rejected";
  const updateData = {};
  const updatableFields = [
    "title",
    "description",
    "category",
    "size",
    "sizeUnit",
    "color",
    "material",
    "brand",
    "condition",
  ];

  updatableFields.forEach((field) => {
    if (body[field] !== undefined) {
      updateData[field] = body[field];
    }
  });

  if (body.price !== undefined) {
    updateData.price = Number(body.price);
  }

  if (body.weight !== undefined) {
    updateData.weight = Number(body.weight);
  }

  if (body.auctionDuration !== undefined) {
    updateData.auctionDuration = Number(body.auctionDuration);
  }

  if (body.auctionDurationUnit !== undefined) {
    updateData.auctionDurationUnit = body.auctionDurationUnit;
  }

  const nextDuration = updateData.auctionDuration ?? product.auctionDuration;
  const nextUnit = updateData.auctionDurationUnit ?? product.auctionDurationUnit;
  if (toDurationMs(nextDuration, nextUnit) < MIN_AUCTION_DURATION_MS) {
    const error = new Error(
      `Auction duration must be at least ${config.MIN_AUCTION_DURATION_MINUTES || 5} minutes.`,
    );
    error.statusCode = 400;
    throw error;
  }

  const currentStartOption = product.startOption || "now";
  const nextStartOption = body.startOption || currentStartOption;

  if (body.startOption !== undefined) {
    updateData.startOption = nextStartOption === "later" ? "later" : "now";
  }

  if (nextStartOption === "later") {
    if (body.startAuctionAt !== undefined) {
      if (!body.startAuctionAt) {
        const error = new Error("Start time is required when scheduling for later.");
        error.statusCode = 400;
        throw error;
      }
      if (new Date(body.startAuctionAt).getTime() <= Date.now()) {
        const error = new Error("Scheduled start time must be in the future.");
        error.statusCode = 400;
        throw error;
      }
      const { reviewEndsAt, startAuctionAt } = resolveReviewTimeline({
        startOption: "later",
        startAuctionAt: body.startAuctionAt,
      });
      updateData.reviewEndsAt = reviewEndsAt;
      updateData.startAuctionAt = startAuctionAt;
    } else if (currentStartOption !== "later") {
      const error = new Error("Start time is required when scheduling for later.");
      error.statusCode = 400;
      throw error;
    } else if (
      wasRejected &&
      new Date(product.startAuctionAt).getTime() <= Date.now()
    ) {
      const error = new Error(
        "Scheduled start time has passed. Please select a future time or switch to Start now.",
      );
      error.statusCode = 400;
      throw error;
    } else if (new Date(product.reviewEndsAt).getTime() <= Date.now()) {
      const { reviewEndsAt } = resolveReviewTimeline({
        startOption: "later",
        startAuctionAt: product.startAuctionAt,
      });
      updateData.reviewEndsAt = reviewEndsAt;
    }
  } else if (
    body.startOption === "now" ||
    wasRejected ||
    new Date(product.reviewEndsAt).getTime() <= Date.now()
  ) {
    const { reviewEndsAt, startAuctionAt } = resolveReviewTimeline({
      startOption: "now",
    });
    updateData.reviewEndsAt = reviewEndsAt;
    updateData.startAuctionAt = startAuctionAt;
  }

  if (files?.length) {
    updateData.images = await uploadProductImages(files);
  }

  if (Object.keys(updateData).length === 0 && !files?.length) {
    const error = new Error("No valid fields provided for update");
    error.statusCode = 400;
    throw error;
  }

  if (wasRejected) {
    updateData.reviewStatus = "under_review";
    updateData.rejectionReason = null;
    updateData.moderatedBy = null;
    updateData.moderatedAt = null;
    updateData.submittedAt = new Date();
  }

  product.set(updateData);
  const updatedProduct = await product.save();

  try {
    if (updatedProduct.auctionId) {
      await updateAuctionForProduct(updatedProduct);
    } else {
      const auctionResponse = await createAuctionForProduct(updatedProduct);
      updatedProduct.auctionId = auctionResponse.auction?._id;
      await updatedProduct.save();
    }
  } catch (auctionError) {
    const error = new Error(
      "Product updated, but failed to sync with auction service.",
    );
    error.statusCode = 502;
    error.details = "Could not update the auction for this product.";
    throw error;
  }

  return toProductResponse(updatedProduct);
};

/**
 * Delete a product during its review period.
 */
export const deleteProduct = async ({ productId, sellerId }) => {
  if (!sellerId) {
    const error = new Error("Unauthorized");
    error.statusCode = 401;
    throw error;
  }

  const product = await productModel.findOne({
    _id: productId,
    sellerId,
  });

  if (!product) {
    const error = new Error("Product not found");
    error.statusCode = 404;
    throw error;
  }

  if (product.reviewStatus === "approved") {
    const error = new Error(
      "Approved items can no longer be deleted.",
    );
    error.statusCode = 403;
    throw error;
  }

  await product.deleteOne();

  if (typeof deleteProductImages === "function") {
    try {
      await deleteProductImages(product.images);
    } catch (deleteError) {
      console.error(
        `Inventory Service: Failed to delete images for product ${product._id}:`,
        deleteError.message,
      );
    }
  }

  if (product.auctionId) {
    try {
      await deleteAuctionForProduct(product.auctionId, sellerId);
    } catch (auctionError) {
      console.error(
        `Inventory Service: Failed to delete auction ${product.auctionId} for product ${product._id}:`,
        auctionError.message,
      );
    }
  }

  publishToQueue("product_deleted", {
    sellerId: product.sellerId.toString(),
    title: product.title,
  }).catch((err) =>
    console.error("Failed to publish product_deleted event:", err),
  );

  return true;
};

/**
 * Fetch paginated products for admin moderation with global counts, search, and filters.
 * Prioritizes under_review listings oldest-first so waiting items are handled first.
 */
export const getAdminProducts = async ({
  page = 1,
  limit = 15,
  search = "",
  status = "",
  category = "",
  sellerIds = "",
} = {}) => {
  const pageNumber = Math.max(1, Number.parseInt(page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 15));

  const filter = {};
  if (status === "under_review" || status === "approved" || status === "rejected") {
    filter.reviewStatus = status;
  }

  if (category && PRODUCT_CATEGORIES.includes(category)) {
    filter.category = category;
  }

  const parsedSellerIds = (
    Array.isArray(sellerIds)
      ? sellerIds
      : typeof sellerIds === "string" && sellerIds.trim()
        ? sellerIds.split(",")
        : []
  )
    .map((id) => String(id).trim())
    .filter((id) => mongoose.Types.ObjectId.isValid(id))
    .map((id) => new mongoose.Types.ObjectId(id));

  const trimmedSearch = typeof search === "string" ? search.trim() : "";
  if (trimmedSearch || parsedSellerIds.length > 0) {
    const orConditions = [];
    if (trimmedSearch) {
      const regex = new RegExp(escapeRegex(trimmedSearch), "i");
      orConditions.push(
        { title: regex },
        { description: regex },
        { brand: regex },
        { category: regex },
      );
    }
    if (parsedSellerIds.length > 0) {
      orConditions.push({ sellerId: { $in: parsedSellerIds } });
    }
    filter.$or = orConditions;
  }

  const overdueThreshold = new Date(Date.now() - OVERDUE_REVIEW_MS);

  const productsQuery =
    status === "under_review"
      ? productModel
          .find(filter)
          .sort({ submittedAt: 1, createdAt: 1, _id: 1 })
          .skip((pageNumber - 1) * pageSize)
          .limit(pageSize)
          .lean()
      : status === "approved" || status === "rejected"
        ? productModel
            .find(filter)
            .sort({ moderatedAt: -1, createdAt: -1, _id: -1 })
            .skip((pageNumber - 1) * pageSize)
            .limit(pageSize)
            .lean()
        : productModel.aggregate([
            { $match: filter },
            {
              $addFields: {
                _queuePriority: {
                  $cond: [{ $eq: ["$reviewStatus", "under_review"] }, 0, 1],
                },
                _sortWaitingAt: { $ifNull: ["$submittedAt", "$createdAt"] },
                _sortDoneAt: { $ifNull: ["$moderatedAt", "$createdAt"] },
              },
            },
            {
              $addFields: {
                _sortPrimary: {
                  $cond: [{ $eq: ["$_queuePriority", 0] }, "$_sortWaitingAt", null],
                },
                _sortSecondary: {
                  $cond: [{ $eq: ["$_queuePriority", 1] }, "$_sortDoneAt", null],
                },
              },
            },
            {
              $sort: {
                _queuePriority: 1,
                _sortPrimary: 1,
                _sortSecondary: -1,
                _id: -1,
              },
            },
            { $skip: (pageNumber - 1) * pageSize },
            { $limit: pageSize },
            {
              $project: {
                _queuePriority: 0,
                _sortWaitingAt: 0,
                _sortDoneAt: 0,
                _sortPrimary: 0,
                _sortSecondary: 0,
              },
            },
          ]);

  const [products, total, totalAll, pendingCount, approvedCount, rejectedCount, overdueCount] =
    await Promise.all([
      productsQuery,
      productModel.countDocuments(filter),
      productModel.countDocuments({}),
      productModel.countDocuments({ reviewStatus: "under_review" }),
      productModel.countDocuments({ reviewStatus: "approved" }),
      productModel.countDocuments({ reviewStatus: "rejected" }),
      productModel.countDocuments({
        reviewStatus: "under_review",
        $or: [
          { submittedAt: { $lte: overdueThreshold } },
          { submittedAt: null, createdAt: { $lte: overdueThreshold } },
        ],
      }),
    ]);

  return {
    products: products.map((product) => toProductResponse(product)),
    stats: {
      total: totalAll,
      under_review: pendingCount,
      approved: approvedCount,
      rejected: rejectedCount,
      overdue: overdueCount,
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
 * Approve a product listing so its auction becomes publicly visible / live.
 */
export const approveProduct = async ({ productId, adminId }) => {
  if (!mongoose.Types.ObjectId.isValid(productId)) {
    const error = new Error("Invalid product ID format.");
    error.statusCode = 400;
    throw error;
  }

  const product = await productModel.findById(productId);
  if (!product) {
    const error = new Error("Product not found");
    error.statusCode = 404;
    throw error;
  }

  if (product.reviewStatus === "approved") {
    const error = new Error("Product is already approved.");
    error.statusCode = 400;
    throw error;
  }

  const now = new Date();
  const existingStartTime = product.startAuctionAt
    ? new Date(product.startAuctionAt).getTime()
    : 0;
  const nextStartAuctionAt =
    product.startOption === "later" && existingStartTime > now.getTime()
      ? new Date(existingStartTime)
      : now;
  const nextReviewEndsAt = nextStartAuctionAt;

  try {
    if (product.auctionId) {
      await moderateAuctionForProduct(
        product.auctionId,
        {
          moderationStatus: "approved",
          startAuctionAt: nextStartAuctionAt,
          reviewEndsAt: nextReviewEndsAt,
          cancelledAt: null,
        },
        adminId || product.sellerId,
      );
    } else {
      const auctionPayload = {
        ...product.toObject(),
        reviewStatus: "approved",
        startAuctionAt: nextStartAuctionAt,
        reviewEndsAt: nextReviewEndsAt,
      };
      const auctionResponse = await createAuctionForProduct(auctionPayload);
      product.auctionId = auctionResponse.auction?._id;
    }
  } catch (auctionError) {
    const error = new Error(
      auctionError.message || "Failed to activate linked auction during approval.",
    );
    error.statusCode = auctionError.status && auctionError.status < 500 ? auctionError.status : 502;
    throw error;
  }

  product.reviewStatus = "approved";
  product.startAuctionAt = nextStartAuctionAt;
  product.reviewEndsAt = nextReviewEndsAt;
  product.rejectionReason = null;
  product.moderatedBy = adminId || null;
  product.moderatedAt = now;
  await product.save();

  return toProductResponse(product);
};

/**
 * Reject a pending product listing with a reason so the seller can modify and resubmit.
 */
export const rejectProduct = async ({ productId, adminId, reason }) => {
  if (!mongoose.Types.ObjectId.isValid(productId)) {
    const error = new Error("Invalid product ID format.");
    error.statusCode = 400;
    throw error;
  }

  const trimmedReason = typeof reason === "string" ? reason.trim() : "";
  if (!trimmedReason) {
    const error = new Error("Rejection reason is required.");
    error.statusCode = 400;
    throw error;
  }

  const product = await productModel.findById(productId);
  if (!product) {
    const error = new Error("Product not found");
    error.statusCode = 404;
    throw error;
  }

  if (product.reviewStatus === "approved") {
    const error = new Error(
      "Approved products must be taken down using the remove action.",
    );
    error.statusCode = 400;
    throw error;
  }

  if (product.auctionId) {
    try {
      await moderateAuctionForProduct(
        product.auctionId,
        { moderationStatus: "rejected" },
        adminId || product.sellerId,
      );
    } catch (auctionError) {
      if (auctionError.status !== 404) {
        const error = new Error(
          auctionError.message || "Failed to update linked auction status.",
        );
        error.statusCode = auctionError.status && auctionError.status < 500 ? auctionError.status : 502;
        throw error;
      }
    }
  }

  product.reviewStatus = "rejected";
  product.rejectionReason = trimmedReason;
  product.moderatedBy = adminId || null;
  product.moderatedAt = new Date();
  await product.save();

  return toProductResponse(product);
};

/**
 * Force-remove an approved/live suspicious listing (cancels its auction) or permanently delete a listing.
 */
export const adminRemoveProduct = async ({
  productId,
  adminId,
  reason,
  permanent = false,
}) => {
  if (!mongoose.Types.ObjectId.isValid(productId)) {
    const error = new Error("Invalid product ID format.");
    error.statusCode = 400;
    throw error;
  }

  const trimmedReason = typeof reason === "string" ? reason.trim() : "";
  if (!permanent && !trimmedReason) {
    const error = new Error("Removal reason is required.");
    error.statusCode = 400;
    throw error;
  }

  const product = await productModel.findById(productId);
  if (!product) {
    const error = new Error("Product not found");
    error.statusCode = 404;
    throw error;
  }

  if (product.auctionId) {
    try {
      if (permanent && product.reviewStatus !== "approved") {
        await deleteAuctionForProduct(
          product.auctionId,
          adminId || product.sellerId,
        );
      } else {
        await moderateAuctionForProduct(
          product.auctionId,
          {
            moderationStatus: "rejected",
            forceCancel: true,
            reason: trimmedReason || "Removed by administrator",
          },
          adminId || product.sellerId,
        );
      }
    } catch (auctionError) {
      if (auctionError.status !== 404) {
        const error = new Error(
          auctionError.message || "Failed to cancel linked auction.",
        );
        error.statusCode = auctionError.status && auctionError.status < 500 ? auctionError.status : 502;
        throw error;
      }
    }
  }

  if (permanent) {
    if (typeof deleteProductImages === "function") {
      try {
        await deleteProductImages(product.images);
      } catch (deleteError) {
        console.error(
          `Inventory Service: Failed to delete images for product ${product._id}:`,
          deleteError.message,
        );
      }
    }
    await product.deleteOne();
    return { deleted: true, productId };
  }

  product.reviewStatus = "rejected";
  product.rejectionReason = trimmedReason;
  product.moderatedBy = adminId || null;
  product.moderatedAt = new Date();
  product.auctionId = null;
  await product.save();

  return { deleted: false, product: toProductResponse(product) };
};

/**
 * Syncs auction force-cancellation back to the linked product: either detaches into
 * editable rejected state for seller resubmission, or locks it as cancelled.
 */
export const markProductCancelledByAuction = async ({
  auctionId,
  adminId,
  reason,
  allowResubmit = false,
}) => {
  if (!mongoose.Types.ObjectId.isValid(auctionId)) {
    const error = new Error("Invalid auction ID format.");
    error.statusCode = 400;
    throw error;
  }

  const product = await productModel.findOne({ auctionId });
  if (!product) {
    return { updated: false };
  }

  const trimmedReason = typeof reason === "string" ? reason.trim() : "";

  if (allowResubmit) {
    product.cancelledAt = null;
    product.cancelReason = null;
    product.reviewStatus = "rejected";
    product.rejectionReason = trimmedReason
      ? `Auction cancelled by admin: ${trimmedReason}`
      : "Auction cancelled by administrator. Edit and save to resubmit for approval.";
    product.moderatedBy = adminId || product.moderatedBy || null;
    product.moderatedAt = new Date();
    product.auctionId = null;
  } else {
    product.cancelledAt = new Date();
    product.cancelReason = trimmedReason || "Cancelled by administrator";
  }

  await product.save();

  return { updated: true, allowResubmit: Boolean(allowResubmit), product: toProductResponse(product) };
};

