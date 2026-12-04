import express from "express";
import {
  createAuction,
  getAuctionById,
  getAuctions,
  updateAuction,
  deleteAuction,
  moderateAuction,
  auctionBid,
  getBidsForAuction,
  endAuction,
  cancelAuction,
  getEnrolledAuctionsByUser,
  getWonAuctionsByUser,
  retryUnresolvedOrderCreation,
  getAdminAuctions,
  getAdminAuctionBids,
  adminCancelAuction,
} from "../controllers/auction.controller.js";
import { adminOnly, authMiddleware, optionalAuthMiddleware } from "../middlewares/auth.middleware.js";
import { internalAuthMiddleware } from "../middlewares/internalAuth.middleware.js";

const router = express.Router();

router.post("/", internalAuthMiddleware, createAuction);
router.get("/", getAuctions);
router.get("/admin", authMiddleware, adminOnly, getAdminAuctions);
router.post("/admin/retry-unresolved", authMiddleware, adminOnly, retryUnresolvedOrderCreation);
router.get("/admin/:auctionId/bids", authMiddleware, adminOnly, getAdminAuctionBids);
router.patch("/admin/:auctionId/cancel", authMiddleware, adminOnly, adminCancelAuction);
router.get("/enrolled/by-user", authMiddleware, getEnrolledAuctionsByUser);
router.get("/won/by-user", authMiddleware, getWonAuctionsByUser);
router.post("/internal/orders/retry-unresolved", internalAuthMiddleware, retryUnresolvedOrderCreation);

// Bidding and management routes
// These should come before the generic /:auctionId route to ensure correct matching
router.post("/:auctionId/bid", authMiddleware, auctionBid);
router.get("/:auctionId/bids", optionalAuthMiddleware, getBidsForAuction);
router.post("/:auctionId/end", authMiddleware, endAuction);
router.post("/:auctionId/cancel", authMiddleware, cancelAuction);

// Generic auction routes
router.patch("/:auctionId/moderate", internalAuthMiddleware, moderateAuction);
router.get("/:auctionId", optionalAuthMiddleware, getAuctionById);
router.put("/:auctionId", internalAuthMiddleware, updateAuction);
router.delete("/:auctionId", internalAuthMiddleware, deleteAuction);

export default router;
