import mongoose from "mongoose";
import orderModel from "../models/order.model.js";
import { publishToQueue } from "../broker/publisher.js";
import { fetchAuctionFromService } from "./auctionClient.service.js";
import { getOrderPaymentExpiresAt } from "../constants/order.constants.js";

const OVERDUE_SHIPMENT_MS = 48 * 60 * 60 * 1000;
const ADMIN_ORDER_STATUSES = new Set([
  "pending_payment",
  "paid",
  "shipped",
  "delivered",
  "cancelled",
  "cancelled_unpaid",
]);

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const parseObjectIdList = (rawIds) => {
  const items = Array.isArray(rawIds)
    ? rawIds
    : typeof rawIds === "string" && rawIds.trim()
      ? rawIds.split(",")
      : [];

  return items
    .map((id) => String(id).trim())
    .filter((id) => mongoose.Types.ObjectId.isValid(id))
    .map((id) => new mongoose.Types.ObjectId(id));
};

const buildAdminOrderStatusFilter = (status, overdueCutoff, capturedOrderIds) => {
  if (ADMIN_ORDER_STATUSES.has(status)) {
    return { status };
  }
  if (status === "overdue_shipment") {
    return { status: "paid", updatedAt: { $lte: overdueCutoff } };
  }
  if (status === "payment_mismatch") {
    return {
      _id: { $in: capturedOrderIds },
      status: { $in: ["pending_payment", "cancelled_unpaid"] },
    };
  }
  return {};
};

/**
 * Fetches all orders won by the authenticated buyer, backfilling details if needed.
 */
export const getMyOrders = async (userId, { page = 1, limit = 10 } = {}) => {
  if (!userId) {
    const error = new Error("Unauthorized. Please log in.");
    error.statusCode = 401;
    throw error;
  }

  const pageNumber = Math.max(1, Number.parseInt(page, 10) || 1);
  const pageSize = Math.min(100, Math.max(10, Number.parseInt(limit, 10) || 10));

  const filter = { winnerId: userId };
  const [ordersFromDb, total] = await Promise.all([
    orderModel
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((pageNumber - 1) * pageSize)
      .limit(pageSize)
      .lean(),
    orderModel.countDocuments(filter),
  ]);

  const orders = await Promise.all(
    ordersFromDb.map(async (order) => {
      if (order.itemDetails && order.itemDetails.title) {
        return order;
      }
      try {
        const auction = await fetchAuctionFromService(order.auctionId);
        const itemDetails = {
          title: auction.title || "Untitled Item",
          image: auction.images?.[0]?.url || null,
        };
        await orderModel.updateOne({ _id: order._id }, { $set: { itemDetails } });
        return { ...order, itemDetails };
      } catch (fetchError) {
        console.error(`Could not backfill details for order ${order._id}:`, fetchError.message);
        const fallbackDetails = { title: "Item details not available", image: null };
        await orderModel.updateOne({ _id: order._id }, { $set: { itemDetails: fallbackDetails } }).catch(() => {});
        return { ...order, itemDetails: fallbackDetails };
      }
    }),
  );

  return {
    orders,
    pagination: {
      page: pageNumber,
      limit: pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  };
};

/**
 * Fetches a single order by ID for the authorized buyer or seller.
 */
export const getOrderById = async (orderId, userId) => {
  if (!userId) {
    const error = new Error("Unauthorized. Please log in.");
    error.statusCode = 401;
    throw error;
  }

  const order = await orderModel.findById(orderId).lean();
  if (!order) {
    const error = new Error("Order not found.");
    error.statusCode = 404;
    throw error;
  }

  if (String(order.winnerId) !== userId && String(order.sellerId) !== userId) {
    const error = new Error("You are not authorized to view this order.");
    error.statusCode = 403;
    throw error;
  }

  return order;
};

/**
 * Fetches all sold orders for the authenticated seller.
 */
export const getSoldOrders = async (userId, { page = 1, limit = 10 } = {}) => {
  if (!userId) {
    const error = new Error("Unauthorized. Please log in.");
    error.statusCode = 401;
    throw error;
  }

  const pageNumber = Math.max(1, Number.parseInt(page, 10) || 1);
  const pageSize = Math.min(100, Math.max(10, Number.parseInt(limit, 10) || 10));

  const filter = { sellerId: userId, status: { $in: ["paid", "shipped", "delivered"] } };
  const [soldOrders, total] = await Promise.all([
    orderModel
      .find(filter)
      .sort({ updatedAt: -1, _id: -1 })
      .skip((pageNumber - 1) * pageSize)
      .limit(pageSize)
      .lean(),
    orderModel.countDocuments(filter),
  ]);

  return {
    orders: soldOrders,
    pagination: {
      page: pageNumber,
      limit: pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  };
};

/**
 * Manually adds a won auction to the user's cart (creates pending_payment order).
 */
export const createOrder = async ({ auctionId, userId }) => {
  if (!userId) {
    const error = new Error("Unauthorized. Please log in.");
    error.statusCode = 401;
    throw error;
  }

  if (!auctionId) {
    const error = new Error("auctionId is required");
    error.statusCode = 400;
    throw error;
  }

  const existingOrder = await orderModel.findOne({ auctionId });
  if (existingOrder) {
    if (String(existingOrder.winnerId) !== userId) {
      const error = new Error("You are not authorized to access this order.");
      error.statusCode = 403;
      throw error;
    }

    if (existingOrder.status === "cancelled_unpaid") {
      const recoveredOrder = await orderModel.findOneAndUpdate(
        {
          _id: existingOrder._id,
          winnerId: userId,
          status: "cancelled_unpaid",
        },
        {
          $set: {
            status: "pending_payment",
            paymentExpiresAt: getOrderPaymentExpiresAt(),
          },
        },
        { new: true },
      );

      const latestOrder = recoveredOrder || (await orderModel.findById(existingOrder._id));
      return {
        isExisting: true,
        isRecovered: !!recoveredOrder,
        order: latestOrder,
      };
    }

    return {
      isExisting: true,
      isRecovered: false,
      order: existingOrder,
    };
  }

  const auction = await fetchAuctionFromService(auctionId);

  if (auction.status !== "ended") {
    const error = new Error("Can only add ended auctions to cart.");
    error.statusCode = 400;
    throw error;
  }

  if (!auction.winnerId || String(auction.winnerId) !== userId) {
    const error = new Error("You are not the winner of this auction.");
    error.statusCode = 403;
    throw error;
  }

  const newOrder = await orderModel.create({
    auctionId,
    productId: auction.productId,
    sellerId: auction.sellerId,
    winnerId: auction.winnerId,
    amount: auction.currentPrice,
    status: "pending_payment",
    paymentExpiresAt: getOrderPaymentExpiresAt(),
    itemDetails: {
      title: auction.title || "Untitled Item",
      image: auction.images?.[0]?.url || null,
    },
  });

  return {
    isExisting: false,
    order: newOrder,
  };
};

/**
 * Auto-creates an order triggered internally by the features service.
 */
export const autoCreateOrder = async ({ auctionId }) => {
  if (!auctionId) {
    const error = new Error("auctionId is required");
    error.statusCode = 400;
    throw error;
  }

  const existingOrder = await orderModel.findOne({ auctionId });
  if (existingOrder) {
    return {
      isExisting: true,
      order: existingOrder,
    };
  }

  const auction = await fetchAuctionFromService(auctionId);

  if (auction.status !== "ended") {
    const error = new Error("Can only create orders for ended auctions.");
    error.statusCode = 400;
    throw error;
  }

  if (!auction.winnerId) {
    const error = new Error("Auction has no winner yet.");
    error.statusCode = 400;
    throw error;
  }

  const newOrder = await orderModel.create({
    auctionId,
    productId: auction.productId,
    sellerId: auction.sellerId,
    winnerId: auction.winnerId,
    amount: auction.currentPrice,
    status: "pending_payment",
    paymentExpiresAt: getOrderPaymentExpiresAt(),
    itemDetails: {
      title: auction.title || "Untitled Item",
      image: auction.images?.[0]?.url || null,
    },
  });

  return {
    isExisting: false,
    order: newOrder,
  };
};

/**
 * Marks an order as paid, verified by payment-service.
 */
export const payForOrder = async ({ orderId, userId, service }) => {
  if (!userId) {
    const error = new Error("Unauthorized. Please log in.");
    error.statusCode = 401;
    throw error;
  }

  if (!["payment-service", "payment-service-webhook", "payment-service-reconcile"].includes(service)) {
    const error = new Error("Only the payment service can confirm payment.");
    error.statusCode = 403;
    throw error;
  }

  const order = await orderModel.findById(orderId);
  if (!order) {
    const error = new Error("Order not found in cart.");
    error.statusCode = 404;
    throw error;
  }

  if (String(order.winnerId) !== userId) {
    const error = new Error("You are not authorized to pay for this item.");
    error.statusCode = 403;
    throw error;
  }

  if (order.status === "paid") {
    return { alreadyPaid: true, order };
  }

  if (!["pending_payment", "cancelled_unpaid"].includes(order.status)) {
    const error = new Error(`This order cannot be paid. Current status: ${order.status.replace("_", " ")}.`);
    error.statusCode = 400;
    throw error;
  }

  const paidOrder = await orderModel.findOneAndUpdate(
    {
      _id: orderId,
      winnerId: userId,
      status: { $in: ["pending_payment", "cancelled_unpaid"] },
    },
    { $set: { status: "paid" } },
    { new: true },
  );

  if (!paidOrder) {
    const latestOrder = await orderModel.findById(orderId);
    if (latestOrder?.status === "paid") {
      return { alreadyPaid: true, order: latestOrder };
    }
    const error = new Error(`This order cannot be paid. Current status: ${latestOrder?.status || "unavailable"}.`);
    error.statusCode = 400;
    throw error;
  }

  try {
    await publishToQueue("order_placed", {
      orderId: paidOrder._id.toString(),
      userId,
      amount: paidOrder.amount,
    });
  } catch (pubErr) {
    console.error("[Cart Service] Failed to publish order_placed event:", pubErr);
  }

  return { alreadyPaid: false, order: paidOrder };
};

/**
 * Marks a paid order as shipped by the seller.
 */
export const shipOrder = async ({ orderId, sellerId, trackingNumber, shippingProvider }) => {
  if (!sellerId) {
    const error = new Error("Unauthorized. Please log in.");
    error.statusCode = 401;
    throw error;
  }

  if (!trackingNumber || !shippingProvider) {
    const error = new Error("Tracking number and shipping provider are required.");
    error.statusCode = 400;
    throw error;
  }

  const order = await orderModel.findById(orderId);
  if (!order) {
    const error = new Error("Order not found.");
    error.statusCode = 404;
    throw error;
  }

  if (String(order.sellerId) !== sellerId) {
    const error = new Error("You are not authorized to ship this order.");
    error.statusCode = 403;
    throw error;
  }

  if (order.status !== "paid") {
    const error = new Error(`Order must be in 'paid' state to be shipped. Current status: ${order.status}`);
    error.statusCode = 400;
    throw error;
  }

  order.status = "shipped";
  order.trackingNumber = trackingNumber;
  order.shippingProvider = shippingProvider;
  order.shippedAt = new Date();
  await order.save();

  return order;
};

/**
 * Confirms delivery by the buyer.
 */
export const confirmDelivery = async ({ orderId, buyerId }) => {
  if (!buyerId) {
    const error = new Error("Unauthorized. Please log in.");
    error.statusCode = 401;
    throw error;
  }

  const order = await orderModel.findById(orderId);
  if (!order) {
    const error = new Error("Order not found.");
    error.statusCode = 404;
    throw error;
  }

  if (String(order.winnerId) !== buyerId) {
    const error = new Error("You are not authorized to confirm delivery for this order.");
    error.statusCode = 403;
    throw error;
  }

  if (order.status !== "shipped") {
    const error = new Error(`Order must be in 'shipped' state to confirm delivery. Current status: ${order.status}`);
    error.statusCode = 400;
    throw error;
  }

  order.status = "delivered";
  await order.save();

  try {
    await publishToQueue("delivery_confirmed", {
      orderId: order._id.toString(),
      userId: buyerId,
      sellerId: order.sellerId.toString(),
    });
  } catch (pubErr) {
    console.error("[Cart Service] Failed to publish delivery_confirmed event:", pubErr);
  }

  return order;
};

/**
 * Fetches paginated cart/orders with global fulfillment stats, search, and buyer unpaid counts for Admin Console.
 */
export const getAdminOrders = async ({
  page = 1,
  limit = 15,
  search = "",
  status = "",
  userIds = "",
  capturedOrderIds = "",
} = {}) => {
  const pageNumber = Math.max(1, Number.parseInt(page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 15));
  const now = new Date();
  const overdueCutoff = new Date(now.getTime() - OVERDUE_SHIPMENT_MS);

  const parsedUserIds = parseObjectIdList(userIds);
  const parsedCapturedOrderIds = parseObjectIdList(capturedOrderIds);
  const trimmedStatus = typeof status === "string" ? status.trim() : "";

  const andConditions = [];
  const statusFilter = buildAdminOrderStatusFilter(trimmedStatus, overdueCutoff, parsedCapturedOrderIds);
  if (Object.keys(statusFilter).length > 0) {
    andConditions.push(statusFilter);
  }

  const trimmedSearch = typeof search === "string" ? search.trim() : "";
  if (trimmedSearch || parsedUserIds.length > 0) {
    const searchOr = [];
    if (trimmedSearch) {
      const regex = new RegExp(escapeRegex(trimmedSearch), "i");
      searchOr.push(
        { "itemDetails.title": regex },
        { trackingNumber: regex },
        { shippingProvider: regex },
        { cancelReason: regex },
      );
      if (mongoose.Types.ObjectId.isValid(trimmedSearch)) {
        const objectId = new mongoose.Types.ObjectId(trimmedSearch);
        searchOr.push(
          { _id: objectId },
          { auctionId: objectId },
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
      );
    }
    andConditions.push({ $or: searchOr });
  }

  const filter = andConditions.length === 0
    ? {}
    : andConditions.length === 1
      ? andConditions[0]
      : { $and: andConditions };

  const sortOrder = trimmedStatus === "overdue_shipment"
    ? { updatedAt: 1, _id: -1 }
    : { createdAt: -1, _id: -1 };

  const [
    orders,
    total,
    totalAll,
    pendingPaymentCount,
    cancelledUnpaidCount,
    paidCount,
    shippedCount,
    deliveredCount,
    cancelledCount,
    overdueShipmentCount,
    paymentMismatchCount,
  ] = await Promise.all([
    orderModel
      .find(filter)
      .sort(sortOrder)
      .skip((pageNumber - 1) * pageSize)
      .limit(pageSize)
      .lean(),
    orderModel.countDocuments(filter),
    orderModel.countDocuments({}),
    orderModel.countDocuments({ status: "pending_payment" }),
    orderModel.countDocuments({ status: "cancelled_unpaid" }),
    orderModel.countDocuments({ status: "paid" }),
    orderModel.countDocuments({ status: "shipped" }),
    orderModel.countDocuments({ status: "delivered" }),
    orderModel.countDocuments({ status: "cancelled" }),
    orderModel.countDocuments({ status: "paid", updatedAt: { $lte: overdueCutoff } }),
    parsedCapturedOrderIds.length > 0
      ? orderModel.countDocuments({
          _id: { $in: parsedCapturedOrderIds },
          status: { $in: ["pending_payment", "cancelled_unpaid"] },
        })
      : Promise.resolve(0),
  ]);

  const pageWinnerIds = [...new Set(orders.map((o) => o.winnerId).filter(Boolean).map(String))]
    .filter((id) => mongoose.Types.ObjectId.isValid(id))
    .map((id) => new mongoose.Types.ObjectId(id));

  const unpaidStrikeMap = new Map();
  if (pageWinnerIds.length > 0 && typeof orderModel.aggregate === "function") {
    const unpaidRows = await orderModel.aggregate([
      { $match: { winnerId: { $in: pageWinnerIds }, status: "cancelled_unpaid" } },
      { $group: { _id: "$winnerId", count: { $sum: 1 } } },
    ]);
    for (const row of unpaidRows || []) {
      unpaidStrikeMap.set(String(row._id), row.count);
    }
  }

  const enrichedOrders = orders.map((order) => {
    const paidTimestamp = new Date(order.updatedAt || order.createdAt).getTime();
    return {
      ...order,
      buyerUnpaidCount: unpaidStrikeMap.get(String(order.winnerId)) || 0,
      isOverdueShipment: order.status === "paid" && paidTimestamp <= overdueCutoff.getTime(),
    };
  });

  return {
    orders: enrichedOrders,
    stats: {
      total: totalAll,
      pending_payment: pendingPaymentCount,
      cancelled_unpaid: cancelledUnpaidCount,
      paid: paidCount,
      shipped: shippedCount,
      delivered: deliveredCount,
      cancelled: cancelledCount,
      overdueShipment: overdueShipmentCount,
      paymentMismatches: paymentMismatchCount,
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
 * Cancels an unpaid order as an administrator. Paid, shipped, or delivered orders cannot be cancelled.
 */
export const adminCancelOrder = async ({ orderId, adminId, reason }) => {
  if (!mongoose.Types.ObjectId.isValid(orderId)) {
    const error = new Error("Invalid order ID format.");
    error.statusCode = 400;
    throw error;
  }

  const trimmedReason = typeof reason === "string" ? reason.trim() : "";
  if (!trimmedReason) {
    const error = new Error("Cancellation reason is required.");
    error.statusCode = 400;
    throw error;
  }

  const order = await orderModel.findById(orderId);
  if (!order) {
    const error = new Error("Order not found.");
    error.statusCode = 404;
    throw error;
  }

  if (order.status === "cancelled") {
    const error = new Error("Order is already cancelled.");
    error.statusCode = 400;
    throw error;
  }

  if (["paid", "shipped", "delivered"].includes(order.status)) {
    const error = new Error("Paid, shipped, or delivered orders cannot be cancelled.");
    error.statusCode = 409;
    throw error;
  }

  const cancelledOrder = await orderModel.findOneAndUpdate(
    {
      _id: orderId,
      status: { $in: ["pending_payment", "cancelled_unpaid"] },
    },
    {
      $set: {
        status: "cancelled",
        cancelReason: trimmedReason,
        cancelledBy: adminId || null,
        cancelledAt: new Date(),
      },
    },
    { new: true },
  );

  if (!cancelledOrder) {
    const error = new Error("Order status changed before cancellation could be applied.");
    error.statusCode = 409;
    throw error;
  }

  return cancelledOrder;
};

/**
 * Sends a shipping reminder email event to the seller for a paid order awaiting shipment.
 */
export const adminRemindSellerToShip = async ({ orderId, adminId, note = "" }) => {
  if (!mongoose.Types.ObjectId.isValid(orderId)) {
    const error = new Error("Invalid order ID format.");
    error.statusCode = 400;
    throw error;
  }

  const order = await orderModel.findById(orderId);
  if (!order) {
    const error = new Error("Order not found.");
    error.statusCode = 404;
    throw error;
  }

  if (order.status !== "paid") {
    const error = new Error("Shipping reminders can only be sent for paid orders awaiting shipment.");
    error.statusCode = 400;
    throw error;
  }

  const updatedOrder = await orderModel.findOneAndUpdate(
    { _id: orderId, status: "paid" },
    {
      $set: { lastShipReminderAt: new Date() },
      $inc: { shipReminderCount: 1 },
    },
    { new: true },
  );

  if (!updatedOrder) {
    const error = new Error("Order is no longer awaiting shipment.");
    error.statusCode = 409;
    throw error;
  }

  const trimmedNote = typeof note === "string" ? note.trim() : "";

  try {
    await publishToQueue("seller_ship_reminder", {
      orderId: String(updatedOrder._id),
      auctionId: String(updatedOrder.auctionId),
      sellerId: String(updatedOrder.sellerId),
      winnerId: String(updatedOrder.winnerId),
      itemTitle: updatedOrder.itemDetails?.title || "Auction Item",
      amount: updatedOrder.amount,
      note: trimmedNote || undefined,
      adminId: adminId ? String(adminId) : undefined,
    });
  } catch (pubErr) {
    console.error("[Cart Service] Failed to publish seller_ship_reminder event:", pubErr);
  }

  return updatedOrder;
};

