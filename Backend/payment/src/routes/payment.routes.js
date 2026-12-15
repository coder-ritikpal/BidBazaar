import express from "express";
import {
  createOrder,
  verifyPayment,
  markPaymentFailed,
  razorpayWebhook,
  getAdminPayments,
  reconcileAdminPayment,
} from "../controllers/payment.controller.js";
import { authMiddleware, adminOnly } from "../middlewares/auth.middleware.js";

const router = express.Router();

router.get("/admin", authMiddleware, adminOnly, getAdminPayments);
router.post("/admin/:orderId/reconcile", authMiddleware, adminOnly, reconcileAdminPayment);

router.post("/create-order", authMiddleware, createOrder);
router.post("/verify", authMiddleware, verifyPayment);
router.post("/mark-failed", authMiddleware, markPaymentFailed);
router.post("/webhook", razorpayWebhook);

export default router;
