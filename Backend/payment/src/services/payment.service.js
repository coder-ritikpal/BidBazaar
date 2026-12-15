import Razorpay from "razorpay";
import config from "../config/config.js";
import Payment from "../models/payment.model.js";
import {
  toRazorpayOrderResponse,
  calculateProtectionFee,
  verifyRazorpaySignature,
  verifyWebhookSignature,
} from "../utils/payment.utils.js";
import {
  fetchOrderFromCartService,
  notifyCartServiceOrderPaid,
} from "./cartClient.service.js";

const razorpayInstance = new Razorpay({
  key_id: config.RAZORPAY_KEY_ID,
  key_secret: config.RAZORPAY_KEY_SECRET,
});

/**
 * Creates or reuses a Razorpay order for an unpaid cart order.
 */
export const createPaymentOrder = async ({ orderId, userId, authHeader }) => {
  if (!orderId) {
    const error = new Error("Order ID is required.");
    error.statusCode = 400;
    throw error;
  }

  const order = await fetchOrderFromCartService(orderId, authHeader);

  if (String(order.winnerId) !== userId) {
    const error = new Error("You are not authorized to pay for this order.");
    error.statusCode = 403;
    throw error;
  }

  if (order.status !== "pending_payment") {
    const error = new Error("Order is not pending payment.");
    error.statusCode = 400;
    throw error;
  }

  const baseAmount = Number(order.amount);
  if (isNaN(baseAmount) || baseAmount <= 0) {
    const error = new Error("Invalid order amount.");
    error.statusCode = 400;
    throw error;
  }

  // Reuse existing provider order on retries to avoid duplicate checkouts
  const existingPayment = await Payment.findOne({ orderId });
  if (existingPayment) {
    if (existingPayment.userId !== userId) {
      const error = new Error("You are not authorized to pay for this order.");
      error.statusCode = 403;
      throw error;
    }
    if (existingPayment.status === "captured") {
      const error = new Error("Payment was already captured. Refresh your orders.");
      error.statusCode = 409;
      throw error;
    }
    if (existingPayment.status === "created") {
      return toRazorpayOrderResponse(existingPayment);
    }
  }

  const { protectionFee, totalAmount, amountInPaise } = calculateProtectionFee(baseAmount);

  const options = {
    amount: amountInPaise,
    currency: "INR",
    receipt: `receipt_order_${orderId}`,
    notes: {
      orderId,
      userId,
      baseAmount: String(baseAmount),
      protectionFee: String(protectionFee.toFixed(2)),
      totalAmount: String(totalAmount.toFixed(2)),
    },
  };

  const razorpayOrder = await razorpayInstance.orders.create(options);

  if (existingPayment) {
    existingPayment.razorpayOrderId = razorpayOrder.id;
    existingPayment.razorpayPaymentId = undefined;
    existingPayment.razorpaySignature = undefined;
    existingPayment.failureReason = undefined;
    existingPayment.amount = options.amount;
    existingPayment.status = "created";
    await existingPayment.save();
    return toRazorpayOrderResponse(existingPayment);
  }

  try {
    const payment = await Payment.create({
      orderId,
      userId,
      razorpayOrderId: razorpayOrder.id,
      amount: options.amount,
      status: "created",
    });
    return toRazorpayOrderResponse(payment);
  } catch (error) {
    if (error?.code !== 11000) throw error;

    const payment = await Payment.findOne({ orderId });
    if (!payment || payment.userId !== userId) throw error;
    if (payment.status === "captured") {
      const conflictError = new Error("Payment was already captured. Refresh your orders.");
      conflictError.statusCode = 409;
      throw conflictError;
    }
    if (payment.status === "created") {
      return toRazorpayOrderResponse(payment);
    }

    payment.razorpayOrderId = razorpayOrder.id;
    payment.razorpayPaymentId = undefined;
    payment.razorpaySignature = undefined;
    payment.failureReason = undefined;
    payment.amount = options.amount;
    payment.status = "created";
    await payment.save();
    return toRazorpayOrderResponse(payment);
  }
};

/**
 * Validates a client Razorpay checkout signature and updates the order status in the Cart service.
 */
export const verifyPayment = async ({
  internalOrderId,
  razorpayOrderId,
  razorpayPaymentId,
  razorpaySignature,
  userId,
}) => {
  const isValid = verifyRazorpaySignature(razorpayOrderId, razorpayPaymentId, razorpaySignature);
  if (!isValid) {
    const error = new Error("Invalid payment signature.");
    error.statusCode = 400;
    throw error;
  }

  if (!internalOrderId) {
    const error = new Error("Internal order ID is missing from payment verification.");
    error.statusCode = 400;
    throw error;
  }
  if (!userId) {
    const error = new Error("User ID is missing. Cannot update order status.");
    error.statusCode = 400;
    throw error;
  }

  const payment = await Payment.findOne({
    orderId: internalOrderId,
    razorpayOrderId,
    userId,
  });

  if (!payment || (payment.razorpayPaymentId && payment.razorpayPaymentId !== razorpayPaymentId)) {
    const error = new Error("Payment validation failed: Order mismatch or tampered request.");
    error.statusCode = 400;
    throw error;
  }

  // Mark the order as paid in the Cart service
  await notifyCartServiceOrderPaid({
    internalOrderId,
    userId,
    service: "payment-service",
  });

  // Record captured status on the payment record
  payment.status = "captured";
  payment.razorpayPaymentId = razorpayPaymentId;
  payment.razorpaySignature = razorpaySignature;
  payment.failureReason = undefined;
  await payment.save();

  return true;
};

/**
 * Records a checkout failure reported by the client modal for an active 'created' payment intent.
 */
export const markPaymentFailed = async ({
  orderId,
  userId,
  razorpayOrderId,
  razorpayPaymentId,
  failureReason,
}) => {
  if (!orderId || !razorpayOrderId) {
    const error = new Error("Order ID and Razorpay order ID are required.");
    error.statusCode = 400;
    throw error;
  }

  const payment = await Payment.findOne({ orderId, razorpayOrderId });
  if (!payment) {
    const error = new Error("Payment intent not found.");
    error.statusCode = 404;
    throw error;
  }

  if (payment.userId !== userId) {
    const error = new Error("You are not authorized to update this payment.");
    error.statusCode = 403;
    throw error;
  }

  if (payment.status === "captured") {
    const error = new Error("Payment was already captured and cannot be marked as failed.");
    error.statusCode = 409;
    throw error;
  }

  const trimmedReason = typeof failureReason === "string" ? failureReason.trim().slice(0, 300) : "";

  const updatedPayment = await Payment.findOneAndUpdate(
    { _id: payment._id, status: "created" },
    {
      $set: {
        status: "failed",
        ...(razorpayPaymentId ? { razorpayPaymentId } : {}),
        ...(trimmedReason ? { failureReason: trimmedReason } : {}),
      },
    },
    { returnDocument: "after" },
  );

  return updatedPayment || payment;
};

/**
 * Handles incoming Razorpay webhooks, verifying the signature and notifying the Cart service.
 */
export const handleRazorpayWebhook = async ({ rawBody, signature, event, payload }) => {
  if (!config.RAZORPAY_WEBHOOK_SECRET) {
    const error = new Error("Webhook secret not configured.");
    error.statusCode = 500;
    throw error;
  }

  if (!signature) {
    const error = new Error("Signature missing.");
    error.statusCode = 400;
    throw error;
  }

  const isValid = verifyWebhookSignature(rawBody, signature);
  if (!isValid) {
    const error = new Error("Invalid signature.");
    error.statusCode = 400;
    throw error;
  }

  if (event === "payment.captured" || event === "order.paid") {
    let entity;
    if (event === "payment.captured") {
      entity = payload?.payment?.entity;
    } else {
      entity = payload?.order?.entity;
    }

    const internalOrderId = entity?.notes?.orderId;
    const userId = entity?.notes?.userId;
    const razorpayOrderId = entity?.order_id || entity?.id;

    if (internalOrderId && userId) {
      const payment = await Payment.findOne({
        orderId: internalOrderId,
        razorpayOrderId,
      });

      if (!payment) {
        console.warn(`[Webhook] No matching payment intent for order ${internalOrderId} and razorpay order ${razorpayOrderId}.`);
        const error = new Error("Invalid payment mapping.");
        error.statusCode = 400;
        throw error;
      }

      if (payment.status !== "captured") {
        payment.status = "captured";
        payment.failureReason = undefined;
        if (event === "payment.captured") {
          payment.razorpayPaymentId = entity.id;
        }
        await payment.save();
      }

      await notifyCartServiceOrderPaid({
        internalOrderId,
        userId,
        service: "payment-service-webhook",
      });

      console.log(`[Webhook] Successfully processed ${event} for order ${internalOrderId}.`);
    } else {
      console.warn(`[Webhook] Missing internal orderId or userId in notes for event ${event}.`);
    }
  } else if (event === "payment.failed") {
    const entity = payload?.payment?.entity;
    const internalOrderId = entity?.notes?.orderId;
    const razorpayOrderId = entity?.order_id;
    const reason =
      entity?.error_description || entity?.error_reason || "Payment failed at gateway.";

    if (razorpayOrderId) {
      const query = internalOrderId
        ? { orderId: internalOrderId, razorpayOrderId }
        : { razorpayOrderId };
      const payment = await Payment.findOne(query);

      if (payment && payment.status !== "captured") {
        payment.status = "failed";
        if (entity?.id) {
          payment.razorpayPaymentId = entity.id;
        }
        payment.failureReason = String(reason).slice(0, 300);
        await payment.save();
      }
    } else {
      console.warn("[Webhook] Missing razorpay order_id on payment.failed event.");
    }
  }

  return true;
};

const parseStringList = (rawValue) => {
  const values = Array.isArray(rawValue)
    ? rawValue
    : typeof rawValue === "string" && rawValue.trim()
      ? rawValue.split(",")
      : [];

  return [...new Set(values.map((v) => String(v).trim()).filter(Boolean))].slice(0, 100);
};

/**
 * Fetches Razorpay payment records and aggregate payment stats for the Admin Console.
 */
export const getAdminPayments = async ({
  orderIds = "",
  status = "",
  limit = 100,
  includeCapturedIds = "",
} = {}) => {
  const uniqueOrderIds = parseStringList(orderIds);
  const trimmedStatus = typeof status === "string" ? status.trim() : "";
  const maxRows = Math.min(200, Math.max(1, Number.parseInt(limit, 10) || 100));

  const query = {};
  if (uniqueOrderIds.length > 0) {
    query.orderId = { $in: uniqueOrderIds };
  }
  if (trimmedStatus) {
    query.status = trimmedStatus;
  }

  const shouldIncludeCapturedIds = includeCapturedIds === true || includeCapturedIds === "true";

  const [
    payments,
    totalCount,
    createdCount,
    capturedCount,
    failedCount,
    revenueRows,
    capturedRows,
  ] = await Promise.all([
    Payment.find(query).sort({ updatedAt: -1, _id: -1 }).limit(maxRows).lean(),
    Payment.countDocuments({}),
    Payment.countDocuments({ status: "created" }),
    Payment.countDocuments({ status: "captured" }),
    Payment.countDocuments({ status: "failed" }),
    typeof Payment.aggregate === "function"
      ? Payment.aggregate([
          { $match: { status: "captured" } },
          { $group: { _id: null, totalCapturedPaise: { $sum: "$amount" } } },
        ])
      : Promise.resolve([]),
    shouldIncludeCapturedIds
      ? Payment.find({ status: "captured" }, { orderId: 1, _id: 0 })
          .sort({ updatedAt: -1 })
          .limit(500)
          .lean()
      : Promise.resolve([]),
  ]);

  const totalCapturedPaise = revenueRows?.[0]?.totalCapturedPaise || 0;

  return {
    payments,
    stats: {
      total: totalCount,
      created: createdCount,
      captured: capturedCount,
      failed: failedCount,
      totalCapturedPaise,
    },
    ...(shouldIncludeCapturedIds
      ? { capturedOrderIds: capturedRows.map((row) => row.orderId).filter(Boolean) }
      : {}),
  };
};

/**
 * Reconciles a captured Razorpay payment by notifying the Cart service to mark the order as paid.
 */
export const reconcileAdminPayment = async ({ orderId }) => {
  if (!orderId || !String(orderId).trim()) {
    const error = new Error("Order ID is required.");
    error.statusCode = 400;
    throw error;
  }

  const payment = await Payment.findOne({ orderId: String(orderId).trim() });
  if (!payment) {
    const error = new Error("No payment record found for this order.");
    error.statusCode = 404;
    throw error;
  }

  if (payment.status !== "captured") {
    const error = new Error(
      `Only captured payments can be reconciled. Current payment status: ${payment.status}.`,
    );
    error.statusCode = 409;
    throw error;
  }

  await notifyCartServiceOrderPaid({
    internalOrderId: payment.orderId,
    userId: payment.userId,
    service: "payment-service-reconcile",
  });

  return payment;
};

