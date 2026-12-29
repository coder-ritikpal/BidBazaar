import config from "../config/config.js";
import * as wishlistService from "../services/wishlist.service.js";
import {
  toPublicError,
  fetchWithColdStartRetry,
  forwardRequest,
  forwardPublicRequest,
  forwardMultipartRequest,
} from "../utils/proxy.utils.js";

const parseAuthResponse = async (authResponse) => {
  if (typeof authResponse.text !== "function") {
    return authResponse.json();
  }
  const rawBody = await authResponse.text();
  try {
    return rawBody ? JSON.parse(rawBody) : {};
  } catch {
    return {
      message: `The Auth service returned a non-JSON response (status ${authResponse.status}).`,
    };
  }
};

// Re-exports for test suites or legacy imports
export {
  toPublicError,
  forwardRequest,
  forwardPublicRequest,
  forwardMultipartRequest,
};

export const health = async (_req, res) => {
  return res.status(200).json({ ok: true, service: "dashboard" });
};

// --- Wishlist Handlers (Native to Dashboard) ---

export const getWishlist = async (req, res) => {
  const userId = req.user?.id;
  try {
    const wishlist = await wishlistService.getWishlist(userId);
    return res.status(200).json({ message: "Wishlist fetched successfully.", wishlist });
  } catch (error) {
    if (error.statusCode === 401) {
      return res.status(401).json({ message: error.message });
    }
    return res.status(500).json({ message: "Failed to fetch wishlist." });
  }
};

export const addToWishlist = async (req, res) => {
  const userId = req.user?.id;
  const { auctionId } = req.body || {};

  try {
    const result = await wishlistService.addToWishlist({
      userId,
      auctionId,
    });

    if (result.isDuplicate) {
      return res.status(200).json({ message: "Item already in wishlist" });
    }

    return res.status(201).json({
      message: "Added to wishlist.",
      item: result.item,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ message: error.message });
    }
    return res.status(500).json({ message: "Failed to add to wishlist." });
  }
};

export const removeFromWishlist = async (req, res) => {
  const userId = req.user?.id;
  const { auctionId } = req.params || {};

  try {
    await wishlistService.removeFromWishlist({ userId, auctionId });
    return res.status(200).json({ message: "Removed from wishlist." });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ message: error.message });
    }
    return res.status(500).json({ message: "Failed to remove from wishlist." });
  }
};

// --- Auctions Service Proxies ---

export const getAllAuctions = async (req, res) => {
  try {
    const url = new URL("/api/auctions", config.AUCTIONS_SERVICE_URL);
    for (const [key, value] of Object.entries(req.query || {})) {
      url.searchParams.set(key, value);
    }
    const data = await forwardPublicRequest(req, url);
    return res.status(200).json(data);
  } catch (error) {
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

export const getEnrolledAuctions = async (req, res) => {
  try {
    const url = new URL("/api/auctions/enrolled/by-user", config.AUCTIONS_SERVICE_URL);
    const data = await forwardRequest(req, url);
    return res.status(200).json(data);
  } catch (error) {
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

export const getWonAuctions = async (req, res) => {
  try {
    const url = new URL("/api/auctions/won/by-user", config.AUCTIONS_SERVICE_URL);
    const data = await forwardRequest(req, url);
    return res.status(200).json(data);
  } catch (error) {
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

export const getAuctionByIdBFF = async (req, res) => {
  try {
    const { auctionId } = req.params;
    const url = new URL(`/api/auctions/${auctionId}`, config.AUCTIONS_SERVICE_URL);
    const data = await forwardPublicRequest(req, url);
    return res.status(200).json(data);
  } catch (error) {
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

export const getAuctionBidsBFF = async (req, res) => {
  try {
    const { auctionId } = req.params;
    const url = new URL(`/api/auctions/${auctionId}/bids`, config.AUCTIONS_SERVICE_URL);
    for (const [key, value] of Object.entries(req.query || {})) {
      url.searchParams.set(key, value);
    }
    const data = await forwardPublicRequest(req, url);
    return res.status(200).json(data);
  } catch (error) {
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

export const bidOnAuctionBFF = async (req, res) => {
  try {
    const { auctionId } = req.params;
    const url = new URL(`/api/auctions/${auctionId}/bid`, config.AUCTIONS_SERVICE_URL);
    const data = await forwardRequest(req, url);
    return res.status(201).json(data);
  } catch (error) {
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

// --- Inventory Service Proxies ---

export const getListedItems = async (req, res) => {
  try {
    const url = new URL("/api/products/seller", config.INVENTORY_SERVICE_URL);
    for (const [key, value] of Object.entries(req.query || {})) {
      url.searchParams.set(key, value);
    }
    const data = await forwardRequest(req, url);
    return res.status(200).json(data);
  } catch (error) {
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

export const getProductByIdBFF = async (req, res) => {
  try {
    const { productId } = req.params;
    const url = new URL(`/api/products/${productId}`, config.INVENTORY_SERVICE_URL);
    const data = await forwardRequest(req, url);
    return res.status(200).json(data);
  } catch (error) {
    console.error("[Dashboard BFF] Error in getProductByIdBFF:", error);
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

export const createProductBFF = async (req, res) => {
  try {
    const url = new URL("/api/products", config.INVENTORY_SERVICE_URL);
    const data = await forwardMultipartRequest(req, url);
    return res.status(201).json(data);
  } catch (error) {
    console.error("[Dashboard BFF] Error in createProductBFF:", error);
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

export const updateProductBFF = async (req, res) => {
  try {
    const { productId } = req.params;
    const url = new URL(`/api/products/${productId}`, config.INVENTORY_SERVICE_URL);
    const data = await forwardMultipartRequest(req, url);
    return res.status(200).json(data);
  } catch (error) {
    console.error("[Dashboard BFF] Error in updateProductBFF:", error);
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

export const deleteProductBFF = async (req, res) => {
  try {
    const { productId } = req.params;
    const url = new URL(`/api/products/${productId}`, config.INVENTORY_SERVICE_URL);
    const data = await forwardRequest(req, url);
    return res.status(200).json(data);
  } catch (error) {
    console.error("[Dashboard BFF] Error in deleteProductBFF:", error);
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

// --- Cart Service Proxies ---

export const getSoldItems = async (req, res) => {
  try {
    const url = new URL("/api/orders/sold", config.CART_SERVICE_URL);
    for (const [key, value] of Object.entries(req.query || {})) {
      url.searchParams.set(key, value);
    }
    const data = await forwardRequest(req, url);
    return res.status(200).json(data);
  } catch (error) {
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

export const getMyOrders = async (req, res) => {
  try {
    const url = new URL("/api/orders/my-orders", config.CART_SERVICE_URL);
    for (const [key, value] of Object.entries(req.query || {})) {
      url.searchParams.set(key, value);
    }
    const data = await forwardRequest(req, url);
    return res.status(200).json(data);
  } catch (error) {
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

export const createOrder = async (req, res) => {
  try {
    const url = new URL("/api/orders", config.CART_SERVICE_URL);
    const data = await forwardRequest(req, url);
    return res.status(201).json(data);
  } catch (error) {
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

export const shipOrder = async (req, res) => {
  try {
    const { orderId } = req.params;
    const url = new URL(`/api/orders/${orderId}/ship`, config.CART_SERVICE_URL);
    const data = await forwardRequest(req, url);
    return res.status(200).json(data);
  } catch (error) {
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

export const getOrderByIdBFF = async (req, res) => {
  try {
    const { orderId } = req.params;
    const url = new URL(`/api/orders/${orderId}`, config.CART_SERVICE_URL);
    const data = await forwardRequest(req, url);
    return res.status(200).json(data);
  } catch (error) {
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

export const confirmDeliveryBFF = async (req, res) => {
  try {
    const { orderId } = req.params;
    const url = new URL(`/api/orders/${orderId}/deliver`, config.CART_SERVICE_URL);
    const data = await forwardRequest(req, url);
    return res.status(200).json(data);
  } catch (error) {
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

// --- Payment Service Proxies ---

export const createPaymentOrder = async (req, res) => {
  try {
    const url = new URL("/api/payments/create-order", config.PAYMENT_SERVICE_URL);
    const data = await forwardRequest(req, url);
    return res.status(200).json(data);
  } catch (error) {
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

export const verifyPayment = async (req, res) => {
  try {
    const url = new URL("/api/payments/verify", config.PAYMENT_SERVICE_URL);
    const data = await forwardRequest(req, url);
    return res.status(200).json(data);
  } catch (error) {
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

export const markPaymentFailedBFF = async (req, res) => {
  try {
    const url = new URL("/api/payments/mark-failed", config.PAYMENT_SERVICE_URL);
    const data = await forwardRequest(req, url);
    return res.status(200).json(data);
  } catch (error) {
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

// --- Auth Service Proxies ---

export const registerUserBFF = async (req, res) => {
  try {
    const url = new URL("/api/auth/register", config.AUTH_SERVICE_URL);
    const authResponse = await fetchWithColdStartRetry(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": req.ip || req.connection?.remoteAddress || "127.0.0.1",
      },
      body: JSON.stringify(req.body),
    });

    const data = await parseAuthResponse(authResponse);

    if (!authResponse.ok) {
      const error = new Error(data.message || "Registration failed.");
      error.data = data;
      error.statusCode = authResponse.status;
      throw error;
    }

    return res.status(201).json({ message: data.message, user: data.user, token: data.token });
  } catch (error) {
    console.error("Error during registration via BFF:", error);
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

export const loginUserBFF = async (req, res) => {
  try {
    const url = new URL("/api/auth/login", config.AUTH_SERVICE_URL);
    const authResponse = await fetchWithColdStartRetry(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": req.ip || req.connection?.remoteAddress || "127.0.0.1",
      },
      body: JSON.stringify(req.body),
    });

    const data = await parseAuthResponse(authResponse);

    if (!authResponse.ok) {
      const error = new Error(data.message || "Login failed.");
      error.data = data;
      error.statusCode = authResponse.status;
      throw error;
    }

    return res.status(200).json({ message: data.message, user: data.user, token: data.token });
  } catch (error) {
    console.error("Error during login via BFF:", error);
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

export const googleAuthBFF = async (_req, res) => {
  try {
    const url = new URL("/api/auth/google", config.AUTH_SERVICE_URL);
    return res.redirect(url.toString());
  } catch (error) {
    console.error("Error initiating Google OAuth via BFF:", error);
    return res.status(500).json({ message: "Failed to initiate Google OAuth." });
  }
};

export const googleAuthCallbackBFF = async (req, res) => {
  try {
    const { code } = req.query;
    if (!code) {
      return res.redirect(`${config.FRONTEND_URL}/login?error=google_auth_failed`);
    }
    return res.redirect(`${config.FRONTEND_URL}?code=${code}&auth_flow=google_login`);
  } catch (error) {
    console.error("Error during Google OAuth callback via BFF:", error);
    return res.redirect(`${config.FRONTEND_URL}/login?error=google_auth_failed`);
  }
};

export const exchangeGoogleCodeBFF = async (req, res) => {
  try {
    const url = new URL("/api/auth/google/exchange", config.AUTH_SERVICE_URL);
    const authResponse = await fetchWithColdStartRetry(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": req.ip || req.connection?.remoteAddress || "127.0.0.1",
      },
      body: JSON.stringify(req.body),
    });

    const data = await parseAuthResponse(authResponse);

    if (!authResponse.ok) {
      return res.status(authResponse.status).json(data);
    }

    return res.status(200).json(data);
  } catch (error) {
    console.error("Error exchanging Google code via BFF:", error);
    return res.status(500).json({ message: "Internal server error during token exchange." });
  }
};

export const logoutUserBFF = async (_req, res) => {
  return res.status(200).json({ message: "Logged out successfully" });
};

export const getProfile = async (req, res) => {
  try {
    const url = new URL("/api/auth/me", config.AUTH_SERVICE_URL);
    const data = await forwardRequest(req, url);
    return res.status(200).json(data);
  } catch (error) {
    console.error("[Dashboard BFF] Error in getProfile:", error);
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

export const updateProfile = async (req, res) => {
  try {
    const url = new URL("/api/auth/me", config.AUTH_SERVICE_URL);
    const data = await forwardRequest(req, url);
    return res.status(200).json(data);
  } catch (error) {
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

export const getUserPublicProfileBFF = async (req, res) => {
  try {
    const { userId } = req.params;
    const url = new URL(`/api/auth/users/${userId}`, config.AUTH_SERVICE_URL);
    const data = await forwardPublicRequest(req, url);
    return res.status(200).json(data);
  } catch (error) {
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

// --- Admin Proxies (Auth Service) ---

export const getAdminUsersBFF = async (req, res) => {
  try {
    const url = new URL("/api/auth/admin/users", config.AUTH_SERVICE_URL);
    for (const [key, value] of Object.entries(req.query || {})) {
      if (value !== undefined && value !== "") {
        url.searchParams.set(key, value);
      }
    }
    const data = await forwardRequest(req, url);
    return res.status(200).json(data);
  } catch (error) {
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

export const toggleUserBanBFF = async (req, res) => {
  try {
    const { userId } = req.params;
    const url = new URL(`/api/auth/admin/users/${userId}/ban`, config.AUTH_SERVICE_URL);
    const data = await forwardRequest(req, url);
    return res.status(200).json(data);
  } catch (error) {
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

export const updateUserRoleBFF = async (req, res) => {
  try {
    const { userId } = req.params;
    const url = new URL(`/api/auth/admin/users/${userId}/role`, config.AUTH_SERVICE_URL);
    const data = await forwardRequest(req, url);
    return res.status(200).json(data);
  } catch (error) {
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

// --- Shared Admin Auth Helpers ---

const searchAuthUserIds = async (req, searchTerm, logLabel) => {
  const trimmedSearch = typeof searchTerm === "string" ? searchTerm.trim() : "";
  if (!trimmedSearch) return [];

  try {
    const authSearchUrl = new URL("/api/auth/admin/users", config.AUTH_SERVICE_URL);
    authSearchUrl.searchParams.set("search", trimmedSearch);
    authSearchUrl.searchParams.set("limit", "50");
    const authSearchData = await forwardRequest(req, authSearchUrl);
    return (authSearchData?.users || []).map((u) => u.id).filter(Boolean);
  } catch (lookupError) {
    console.warn(`[Dashboard BFF] ${logLabel} skipped:`, lookupError.message);
    return [];
  }
};

const fetchAuthUserMapByIds = async (req, rawIds, logLabel) => {
  const uniqueIds = [...new Set((rawIds || []).filter(Boolean).map(String))];
  if (uniqueIds.length === 0) return new Map();

  try {
    const usersUrl = new URL("/api/auth/admin/users", config.AUTH_SERVICE_URL);
    usersUrl.searchParams.set("ids", uniqueIds.join(","));
    usersUrl.searchParams.set("limit", String(Math.min(100, uniqueIds.length)));
    const usersData = await forwardRequest(req, usersUrl);
    return new Map(
      (usersData?.users || []).map((u) => [
        String(u.id),
        {
          id: u.id,
          fullName: u.fullName,
          email: u.email,
          role: u.role,
          isBanned: Boolean(u.isBanned),
        },
      ]),
    );
  } catch (enrichError) {
    console.warn(`[Dashboard BFF] ${logLabel} skipped:`, enrichError.message);
    return new Map();
  }
};

// --- Admin Proxies (Inventory Service) ---

export const getAdminProductsBFF = async (req, res) => {
  try {
    const url = new URL("/api/products/admin", config.INVENTORY_SERVICE_URL);
    for (const [key, value] of Object.entries(req.query || {})) {
      if (value !== undefined && value !== "") {
        url.searchParams.set(key, value);
      }
    }

    const matchingIds = await searchAuthUserIds(req, req.query?.search, "Admin product seller search");
    if (matchingIds.length > 0) {
      url.searchParams.set("sellerIds", matchingIds.join(","));
    }

    const data = await forwardRequest(req, url);
    const products = data?.products || [];
    const sellerMap = await fetchAuthUserMapByIds(
      req,
      products.map((p) => p.sellerId),
      "Admin product seller enrichment",
    );

    if (sellerMap.size > 0) {
      data.products = products.map((product) => {
        const seller = sellerMap.get(String(product.sellerId));
        return {
          ...product,
          seller: seller ? { id: seller.id, fullName: seller.fullName, email: seller.email } : null,
        };
      });
    }

    return res.status(200).json(data);
  } catch (error) {
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

export const approveProductBFF = async (req, res) => {
  try {
    const { productId } = req.params;
    const url = new URL(`/api/products/admin/${productId}/approve`, config.INVENTORY_SERVICE_URL);
    const data = await forwardRequest(req, url);
    return res.status(200).json(data);
  } catch (error) {
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

export const rejectProductBFF = async (req, res) => {
  try {
    const { productId } = req.params;
    const url = new URL(`/api/products/admin/${productId}/reject`, config.INVENTORY_SERVICE_URL);
    const data = await forwardRequest(req, url);
    return res.status(200).json(data);
  } catch (error) {
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

export const adminRemoveProductBFF = async (req, res) => {
  try {
    const { productId } = req.params;
    const url = new URL(`/api/products/admin/${productId}`, config.INVENTORY_SERVICE_URL);
    const data = await forwardRequest(req, url);
    return res.status(200).json(data);
  } catch (error) {
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

// --- Admin Proxies (Features / Auctions Service) ---

export const getAdminAuctionsBFF = async (req, res) => {
  try {
    const url = new URL("/api/auctions/admin", config.AUCTIONS_SERVICE_URL);
    for (const [key, value] of Object.entries(req.query || {})) {
      if (value !== undefined && value !== "") {
        url.searchParams.set(key, value);
      }
    }

    const matchingIds = await searchAuthUserIds(req, req.query?.search, "Admin auction user search");
    if (matchingIds.length > 0) {
      url.searchParams.set("userIds", matchingIds.join(","));
    }

    const data = await forwardRequest(req, url);
    const auctions = data?.auctions || [];
    const userMap = await fetchAuthUserMapByIds(
      req,
      auctions.flatMap((a) => [a.sellerId, a.winnerId]),
      "Admin auction user enrichment",
    );

    if (userMap.size > 0) {
      data.auctions = auctions.map((auction) => ({
        ...auction,
        seller: userMap.get(String(auction.sellerId)) || null,
        winner: auction.winnerId ? userMap.get(String(auction.winnerId)) || null : null,
      }));
    }

    return res.status(200).json(data);
  } catch (error) {
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

export const getAdminAuctionBidsBFF = async (req, res) => {
  try {
    const { auctionId } = req.params;
    const url = new URL(`/api/auctions/admin/${auctionId}/bids`, config.AUCTIONS_SERVICE_URL);
    for (const [key, value] of Object.entries(req.query || {})) {
      if (value !== undefined && value !== "") {
        url.searchParams.set(key, value);
      }
    }

    const data = await forwardRequest(req, url);
    const bids = data?.bids || [];
    const bidderSummary = data?.bidderSummary || [];
    const auction = data?.auction;

    const userMap = await fetchAuthUserMapByIds(
      req,
      [
        auction?.sellerId,
        auction?.winnerId,
        ...bids.map((b) => b.bidderId),
        ...bidderSummary.map((entry) => entry.bidderId),
      ],
      "Admin auction bid user enrichment",
    );

    if (userMap.size > 0) {
      if (auction) {
        data.auction = {
          ...auction,
          seller: userMap.get(String(auction.sellerId)) || null,
          winner: auction.winnerId ? userMap.get(String(auction.winnerId)) || null : null,
        };
      }
      data.bids = bids.map((bid) => ({
        ...bid,
        bidder: userMap.get(String(bid.bidderId)) || null,
      }));
      data.bidderSummary = bidderSummary.map((entry) => ({
        ...entry,
        bidder: userMap.get(String(entry.bidderId)) || null,
      }));
    }

    return res.status(200).json(data);
  } catch (error) {
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

export const adminCancelAuctionBFF = async (req, res) => {
  try {
    const { auctionId } = req.params;
    const url = new URL(`/api/auctions/admin/${auctionId}/cancel`, config.AUCTIONS_SERVICE_URL);
    const data = await forwardRequest(req, url);

    // Best-effort sync to Inventory so the seller's listing reflects Cancelled immediately
    try {
      const inventoryUrl = new URL(
        `/api/products/admin/by-auction/${auctionId}/cancel`,
        config.INVENTORY_SERVICE_URL,
      );
      await forwardRequest(req, inventoryUrl);
    } catch (syncError) {
      console.warn(
        `[Dashboard BFF] Inventory cancel sync skipped for auction ${auctionId}:`,
        syncError.message,
      );
    }

    return res.status(200).json(data);
  } catch (error) {
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

export const retryUnresolvedOrdersBFF = async (req, res) => {
  try {
    const url = new URL("/api/auctions/admin/retry-unresolved", config.AUCTIONS_SERVICE_URL);
    const data = await forwardRequest(req, url);
    return res.status(200).json(data);
  } catch (error) {
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

// --- Admin Proxies (Cart & Payment Services) ---

const forwardGetRequest = (req, url) =>
  forwardRequest(
    {
      headers: req.headers,
      ip: req.ip,
      connection: req.connection,
      method: "GET",
    },
    url,
  );

const fetchPaymentAdminSummary = async (req) => {
  try {
    const url = new URL("/api/payments/admin", config.PAYMENT_SERVICE_URL);
    url.searchParams.set("includeCapturedIds", "true");
    url.searchParams.set("limit", "1");
    return await forwardGetRequest(req, url);
  } catch (err) {
    console.warn("[Dashboard BFF] Admin payment summary skipped:", err.message);
    return null;
  }
};

const fetchPaymentsMapByOrderIds = async (req, rawOrderIds) => {
  const uniqueOrderIds = [...new Set((rawOrderIds || []).filter(Boolean).map(String))];
  if (uniqueOrderIds.length === 0) return new Map();

  try {
    const url = new URL("/api/payments/admin", config.PAYMENT_SERVICE_URL);
    url.searchParams.set("orderIds", uniqueOrderIds.join(","));
    url.searchParams.set("limit", String(Math.min(100, uniqueOrderIds.length)));
    const paymentData = await forwardGetRequest(req, url);
    return new Map(
      (paymentData?.payments || []).map((payment) => [String(payment.orderId), payment]),
    );
  } catch (err) {
    console.warn("[Dashboard BFF] Admin order payment enrichment skipped:", err.message);
    return new Map();
  }
};

export const getAdminOrdersBFF = async (req, res) => {
  try {
    const [matchingIds, paymentSummary] = await Promise.all([
      searchAuthUserIds(req, req.query?.search, "Admin order user search"),
      fetchPaymentAdminSummary(req),
    ]);

    if (req.query?.status === "payment_mismatch" && !paymentSummary) {
      return res.status(503).json({
        message: "Unable to verify payment mismatch records right now. Please try again.",
      });
    }

    const cartUrl = new URL("/api/orders/admin", config.CART_SERVICE_URL);
    for (const [key, value] of Object.entries(req.query || {})) {
      if (value !== undefined && value !== "") {
        cartUrl.searchParams.set(key, value);
      }
    }
    if (matchingIds.length > 0) {
      cartUrl.searchParams.set("userIds", matchingIds.join(","));
    }
    if (paymentSummary?.capturedOrderIds?.length > 0) {
      cartUrl.searchParams.set("capturedOrderIds", paymentSummary.capturedOrderIds.join(","));
    }

    const data = await forwardRequest(req, cartUrl);
    const orders = data?.orders || [];

    const [userMap, paymentMap] = await Promise.all([
      fetchAuthUserMapByIds(
        req,
        orders.flatMap((o) => [o.sellerId, o.winnerId]),
        "Admin order user enrichment",
      ),
      fetchPaymentsMapByOrderIds(
        req,
        orders.map((o) => o._id),
      ),
    ]);

    data.orders = orders.map((order) => {
      const payment = paymentMap.get(String(order._id)) || null;
      const hasPaymentMismatch =
        ["pending_payment", "cancelled_unpaid"].includes(order.status) &&
        payment?.status === "captured";

      return {
        ...order,
        seller: userMap.get(String(order.sellerId)) || null,
        winner: order.winnerId ? userMap.get(String(order.winnerId)) || null : null,
        payment: payment
          ? {
              _id: payment._id,
              razorpayOrderId: payment.razorpayOrderId,
              razorpayPaymentId: payment.razorpayPaymentId,
              amount: payment.amount,
              status: payment.status,
              failureReason: payment.failureReason || null,
              createdAt: payment.createdAt,
              updatedAt: payment.updatedAt,
            }
          : null,
        hasPaymentMismatch,
      };
    });

    if (paymentSummary?.stats) {
      data.paymentStats = paymentSummary.stats;
    }

    return res.status(200).json(data);
  } catch (error) {
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

export const adminCancelOrderBFF = async (req, res) => {
  try {
    const { orderId } = req.params;

    // Fail closed if Payment cannot be checked so a captured payment is never cancelled.
    let paymentCheck;
    try {
      const paymentUrl = new URL("/api/payments/admin", config.PAYMENT_SERVICE_URL);
      paymentUrl.searchParams.set("orderIds", orderId);
      paymentUrl.searchParams.set("limit", "1");
      paymentCheck = await forwardGetRequest(req, paymentUrl);
    } catch (checkError) {
      console.error(`[Dashboard BFF] Pre-cancel payment check failed for order ${orderId}:`, checkError.message);
      return res.status(503).json({
        message: "Unable to verify payment status before cancelling order. Please try again.",
      });
    }

    const hasCapturedPayment = (paymentCheck?.payments || []).some(
      (p) => String(p.orderId) === String(orderId) && p.status === "captured",
    );
    if (hasCapturedPayment) {
      return res.status(409).json({
        message: "Cannot cancel this order because Razorpay payment has already been captured. Reconcile the payment instead.",
      });
    }

    const url = new URL(`/api/orders/admin/${orderId}/cancel`, config.CART_SERVICE_URL);
    const data = await forwardRequest(req, url);
    return res.status(200).json(data);
  } catch (error) {
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

export const adminRemindSellerToShipBFF = async (req, res) => {
  try {
    const { orderId } = req.params;
    const url = new URL(`/api/orders/admin/${orderId}/remind-seller`, config.CART_SERVICE_URL);
    const data = await forwardRequest(req, url);
    return res.status(200).json(data);
  } catch (error) {
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};

export const reconcileAdminOrderPaymentBFF = async (req, res) => {
  try {
    const { orderId } = req.params;
    const url = new URL(`/api/payments/admin/${orderId}/reconcile`, config.PAYMENT_SERVICE_URL);
    const data = await forwardRequest(req, url);
    return res.status(200).json(data);
  } catch (error) {
    return res.status(error.statusCode || 500).json(toPublicError(error));
  }
};
