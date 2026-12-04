import * as productService from "../services/product.service.js";
import { toProductResponse } from "../utils/product.utils.js";

// Re-export toProductResponse for any legacy or external references
export { toProductResponse };

const getSellerId = (req) => req.user?.id || req.user?._id;

export const getProducts = async (req, res) => {
  try {
    const { products, pagination } = await productService.getProducts(req.query);
    res.status(200).json({
      message: "Products fetched successfully",
      products,
      pagination,
    });
  } catch (error) {
    res.status(500).json({
      message: "Failed to fetch products",
    });
  }
};

export const getSellerProducts = async (req, res) => {
  try {
    const sellerId = getSellerId(req);
    const { products, pagination } = await productService.getSellerProducts(sellerId, req.query);

    res.status(200).json({
      message: "Seller products fetched successfully",
      products,
      pagination,
    });
  } catch (error) {
    if (error.statusCode === 401) {
      return res.status(401).json({ message: error.message });
    }
    res.status(500).json({
      message: "Failed to fetch seller products",
    });
  }
};

export const getProductById = async (req, res) => {
  try {
    const sellerId = getSellerId(req);
    const product = await productService.getProductById(req.params.productId, sellerId);

    res.status(200).json({
      message: "Product fetched successfully",
      product,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ message: error.message });
    }
    res.status(400).json({
      message: "Failed to fetch product",
    });
  }
};

export const createProduct = async (req, res) => {
  try {
    const sellerId = getSellerId(req);
    const product = await productService.createProduct({
      sellerId,
      body: req.body,
      files: req.files,
    });

    res.status(201).json({
      message: "Product created successfully",
      product,
    });
  } catch (error) {
    if (error.statusCode === 502) {
      return res.status(502).json({
        message: error.message,
        error: error.details,
      });
    }
    if (error.statusCode) {
      return res.status(error.statusCode).json({ message: error.message });
    }
    res.status(400).json({
      message: "Failed to create product",
    });
  }
};

export const updateProduct = async (req, res) => {
  try {
    const sellerId = getSellerId(req);
    const product = await productService.updateProduct({
      productId: req.params.productId,
      sellerId,
      body: req.body,
      files: req.files,
    });

    res.status(200).json({
      message: "Product updated successfully",
      product,
    });
  } catch (error) {
    if (error.statusCode === 502) {
      return res.status(502).json({
        message: error.message,
        error: error.details,
      });
    }
    if (error.statusCode) {
      return res.status(error.statusCode).json({ message: error.message });
    }
    res.status(400).json({
      message: "Failed to update product",
    });
  }
};

export const deleteProduct = async (req, res) => {
  try {
    const sellerId = getSellerId(req);
    await productService.deleteProduct({
      productId: req.params.productId,
      sellerId,
    });

    res.status(200).json({
      message: "Product deleted successfully",
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ message: error.message });
    }
    res.status(400).json({
      message: "Failed to delete product",
    });
  }
};

export const getAdminProducts = async (req, res) => {
  try {
    const result = await productService.getAdminProducts(req.query);
    return res.status(200).json({
      message: "Admin products fetched successfully",
      ...result,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ message: error.message });
    }
    console.error("Error fetching admin products:", error);
    return res.status(500).json({ message: "Failed to fetch admin products" });
  }
};

export const approveProduct = async (req, res) => {
  try {
    const product = await productService.approveProduct({
      productId: req.params.productId,
      adminId: getSellerId(req),
    });
    return res.status(200).json({
      message: "Product approved successfully",
      product,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ message: error.message });
    }
    console.error("Error approving product:", error);
    return res.status(500).json({ message: "Failed to approve product" });
  }
};

export const rejectProduct = async (req, res) => {
  try {
    const product = await productService.rejectProduct({
      productId: req.params.productId,
      adminId: getSellerId(req),
      reason: req.body?.reason,
    });
    return res.status(200).json({
      message: "Product rejected successfully",
      product,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ message: error.message });
    }
    console.error("Error rejecting product:", error);
    return res.status(500).json({ message: "Failed to reject product" });
  }
};

export const adminRemoveProduct = async (req, res) => {
  try {
    const result = await productService.adminRemoveProduct({
      productId: req.params.productId,
      adminId: getSellerId(req),
      reason: req.body?.reason,
      permanent: Boolean(req.body?.permanent),
    });
    return res.status(200).json({
      message: result.deleted
        ? "Product permanently deleted"
        : "Product removed from marketplace",
      ...result,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ message: error.message });
    }
    console.error("Error removing product:", error);
    return res.status(500).json({ message: "Failed to remove product" });
  }
};

export const cancelProductByAuction = async (req, res) => {
  try {
    const result = await productService.markProductCancelledByAuction({
      auctionId: req.params.auctionId,
      adminId: getSellerId(req),
      reason: req.body?.reason,
      allowResubmit: Boolean(req.body?.allowResubmit),
    });
    return res.status(200).json({
      message: !result.updated
        ? "No linked product found for auction"
        : result.allowResubmit
          ? "Linked product returned to seller for edit & resubmission"
          : "Linked product marked as cancelled",
      ...result,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ message: error.message });
    }
    console.error("Error syncing auction cancellation to product:", error);
    return res.status(500).json({ message: "Failed to sync cancelled auction to product" });
  }
};
