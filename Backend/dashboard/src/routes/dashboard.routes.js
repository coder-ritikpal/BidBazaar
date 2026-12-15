import express from "express";
import {
  health, // Import health for a simple test route
  getWishlist,
  addToWishlist,
  removeFromWishlist,
  getEnrolledAuctions,
  getWonAuctions,
  getListedItems,
  getAuctionByIdBFF,
  getAuctionBidsBFF,
  bidOnAuctionBFF,
  getSoldItems,
  getProfile,
  getMyOrders,
  createOrder,
  getOrderByIdBFF,
  confirmDeliveryBFF,
  shipOrder,
  createPaymentOrder,
  verifyPayment,
  markPaymentFailedBFF,
  updateProfile,
  getAllAuctions,
  registerUserBFF,
  loginUserBFF,
  googleAuthBFF,
  googleAuthCallbackBFF,
  exchangeGoogleCodeBFF,
  logoutUserBFF,
  getProductByIdBFF, // Import the new controller function
  createProductBFF,
  updateProductBFF,
  deleteProductBFF,
  getUserPublicProfileBFF,
  getAdminUsersBFF,
  toggleUserBanBFF,
  updateUserRoleBFF,
  getAdminProductsBFF,
  approveProductBFF,
  rejectProductBFF,
  adminRemoveProductBFF,
  getAdminAuctionsBFF,
  getAdminAuctionBidsBFF,
  adminCancelAuctionBFF,
  retryUnresolvedOrdersBFF,
  getAdminOrdersBFF,
  adminCancelOrderBFF,
  adminRemindSellerToShipBFF,
  reconcileAdminOrderPaymentBFF,
} from "../controllers/dashboard.controller.js";
import { authMiddleware, adminMiddleware, nonAdminMiddleware } from "../middlewares/auth.middleware.js";
import upload from "../middlewares/upload.middleware.js"; // Import the upload middleware
import { validateImageUploads } from "../middlewares/validateImageUploads.middleware.js";

const router = express.Router();

// Wishlist routes (native to dashboard service)
router.get("/wishlist", authMiddleware, getWishlist);
router.post("/wishlist", authMiddleware, nonAdminMiddleware, addToWishlist);
router.delete("/wishlist/:auctionId", authMiddleware, nonAdminMiddleware, removeFromWishlist);

// --- Proxy Routes (BFF Pattern) ---

// Auctions Service
router.get("/auctions", getAllAuctions); // Public
router.get("/auctions/enrolled", authMiddleware, getEnrolledAuctions); // Requires authentication
router.get("/auctions/won", authMiddleware, getWonAuctions);         // Requires authentication
router.get("/auctions/:auctionId", getAuctionByIdBFF); // Public
router.get("/auctions/:auctionId/bids", getAuctionBidsBFF); // Public
router.post("/auctions/:auctionId/bid", authMiddleware, nonAdminMiddleware, bidOnAuctionBFF); // Requires non-admin authentication

// Inventory Service
router.get("/inventory/listed-items", authMiddleware, getListedItems); // Requires authentication
router.get("/inventory/sold-items", authMiddleware, getSoldItems);     // Requires authentication
router.get("/products/:productId", authMiddleware, getProductByIdBFF); // New route for fetching product by ID

// Product creation route with multer error handling
router.post("/products", authMiddleware, nonAdminMiddleware, (req, res, next) => {
  upload.array("images", 2)(req, res, (err) => {
    if (err) {
      console.error("[Dashboard BFF] Multer error for /products:", err.message);
      const statusCode = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
      return res.status(statusCode).json({
        message: err.code === "LIMIT_FILE_SIZE"
          ? "Uploaded image exceeds the 5 MB limit."
          : "Invalid image upload.",
      });
    }
    next();
  });
}, validateImageUploads, createProductBFF);

router.put("/products/:productId", authMiddleware, nonAdminMiddleware, (req, res, next) => {
  upload.array("images", 2)(req, res, (err) => {
    if (err) {
      console.error("[Dashboard BFF] Multer error for /products/:productId:", err.message);
      const statusCode = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
      return res.status(statusCode).json({
        message: err.code === "LIMIT_FILE_SIZE"
          ? "Uploaded image exceeds the 5 MB limit."
          : "Invalid image upload.",
      });
    }
    next();
  });
}, validateImageUploads, updateProductBFF);

router.delete("/products/:productId", authMiddleware, nonAdminMiddleware, deleteProductBFF);

// Auth Service (via BFF)
router.get("/profile/me", authMiddleware, getProfile);               // Requires authentication
router.put("/profile/me", authMiddleware, updateProfile);             // Requires authentication
router.post("/auth/register", registerUserBFF); // No authMiddleware needed for registration
router.post("/auth/login", loginUserBFF);     // No authMiddleware needed for login
router.post("/auth/logout", logoutUserBFF);

router.get("/auth/google", googleAuthBFF);
router.get("/auth/google/callback", googleAuthCallbackBFF); // No authMiddleware, this is the callback
router.post("/auth/google/exchange", exchangeGoogleCodeBFF);
router.get("/users/:userId/public", getUserPublicProfileBFF); // Public user profile

// Health check route
router.get("/health", health);

// Cart Service
router.get("/orders/my-orders", authMiddleware, getMyOrders);
router.get("/orders/:orderId", authMiddleware, getOrderByIdBFF);
router.post("/orders", authMiddleware, nonAdminMiddleware, createOrder);
router.post("/orders/:orderId/ship", authMiddleware, nonAdminMiddleware, shipOrder);
router.post("/orders/:orderId/deliver", authMiddleware, nonAdminMiddleware, confirmDeliveryBFF);

// Payment Service
router.post("/payments/create-order", authMiddleware, nonAdminMiddleware, createPaymentOrder);
router.post("/payments/verify", authMiddleware, nonAdminMiddleware, verifyPayment);
router.post("/payments/mark-failed", authMiddleware, nonAdminMiddleware, markPaymentFailedBFF);

// Admin Routes (Auth Service Proxy)
router.get("/admin/users", authMiddleware, adminMiddleware, getAdminUsersBFF);
router.patch("/admin/users/:userId/ban", authMiddleware, adminMiddleware, toggleUserBanBFF);
router.patch("/admin/users/:userId/role", authMiddleware, adminMiddleware, updateUserRoleBFF);

// Admin Routes (Inventory Service Proxy)
router.get("/admin/products", authMiddleware, adminMiddleware, getAdminProductsBFF);
router.patch("/admin/products/:productId/approve", authMiddleware, adminMiddleware, approveProductBFF);
router.patch("/admin/products/:productId/reject", authMiddleware, adminMiddleware, rejectProductBFF);
router.delete("/admin/products/:productId", authMiddleware, adminMiddleware, adminRemoveProductBFF);

// Admin Routes (Features / Auctions Service Proxy)
router.get("/admin/auctions", authMiddleware, adminMiddleware, getAdminAuctionsBFF);
router.post("/admin/auctions/retry-unresolved", authMiddleware, adminMiddleware, retryUnresolvedOrdersBFF);
router.get("/admin/auctions/:auctionId/bids", authMiddleware, adminMiddleware, getAdminAuctionBidsBFF);
router.patch("/admin/auctions/:auctionId/cancel", authMiddleware, adminMiddleware, adminCancelAuctionBFF);

// Admin Routes (Cart & Payment Services Proxy)
router.get("/admin/orders", authMiddleware, adminMiddleware, getAdminOrdersBFF);
router.patch("/admin/orders/:orderId/cancel", authMiddleware, adminMiddleware, adminCancelOrderBFF);
router.post("/admin/orders/:orderId/remind-seller", authMiddleware, adminMiddleware, adminRemindSellerToShipBFF);
router.post("/admin/orders/:orderId/reconcile-payment", authMiddleware, adminMiddleware, reconcileAdminOrderPaymentBFF);

export default router;
