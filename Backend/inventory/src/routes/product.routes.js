import express from 'express';
import {
  adminRemoveProduct,
  approveProduct,
  cancelProductByAuction,
  createProduct,
  deleteProduct,
  getAdminProducts,
  getProductById,
  getProducts,
  getSellerProducts,
  rejectProduct,
  updateProduct,
} from "../controllers/product.controller.js";
import { adminOnly, authMiddleware, nonAdminOnly } from "../middlewares/auth.middleware.js";
import upload from "../middlewares/upload.middleware.js";
import { validateImageUploads } from "../middlewares/validateImageUploads.middleware.js";
import { createProductValidationRules, updateProductValidationRules } from "../middlewares/validation.middleware.js";

const router = express.Router();

router.get("/", getProducts);
router.get("/seller", authMiddleware, getSellerProducts);
router.get("/admin", authMiddleware, adminOnly, getAdminProducts);
router.patch("/admin/:productId/approve", authMiddleware, adminOnly, approveProduct);
router.patch("/admin/:productId/reject", authMiddleware, adminOnly, rejectProduct);
router.patch("/admin/by-auction/:auctionId/cancel", authMiddleware, adminOnly, cancelProductByAuction);
router.delete("/admin/:productId", authMiddleware, adminOnly, adminRemoveProduct);
router.get("/:productId", authMiddleware, getProductById);
router.post("/", authMiddleware, nonAdminOnly, upload.array("images", 5), validateImageUploads, createProductValidationRules, createProduct);
router.put("/:productId", authMiddleware, nonAdminOnly, upload.array("images", 5), validateImageUploads, updateProductValidationRules, updateProduct);
router.delete("/:productId", authMiddleware, nonAdminOnly, deleteProduct);




export default router;
