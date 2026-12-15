import api, { API_BASE_URL } from '@/utils/api';

// --- Authentication API Calls (proxied through Dashboard BFF) ---

export const registerUser = async (userData) => {
  return api.post(`/dashboard/auth/register`, userData);
};

export const loginUser = async (credentials) => {
  return api.post(`/dashboard/auth/login`, credentials);
};

export const googleAuth = () => {
  // This will redirect the browser to the Google OAuth consent screen
  window.location.href = `${API_BASE_URL}/dashboard/auth/google`;
};

export const updateProfile = async (profileData) => {
  // This calls the dashboard BFF, which then forwards to the auth service
  return api.put(`/dashboard/profile/me`, profileData);
};

export const getWishlist = async () => {
  return api.get(`/dashboard/wishlist`);
};

export const addToWishlist = async (auctionId) => {
  return api.post(`/dashboard/wishlist`, { auctionId });
};

export const removeFromWishlist = async (auctionId) => {
  return api.delete(`/dashboard/wishlist/${auctionId}`);
};

export const getEnrolledAuctions = async () => {
  return api.get(`/dashboard/auctions/enrolled`);
};

export const getWonAuctions = async () => {
  return api.get(`/dashboard/auctions/won`);
};

// --- Other API Calls (example, adjust as needed) ---

// Example for fetching auctions (if not handled by dashboard BFF directly)
export const getAuctions = async (page = 1, limit = 50) => {
  return api.get(`/dashboard/auctions`, { params: { page, limit } });
};

// --- Auction Details API Calls (proxied through Dashboard BFF) ---

export const getAuctionDetails = async (auctionId) => {
  return api.get(`/dashboard/auctions/${auctionId}`);
};

export const getAuctionBids = async (auctionId, page = 1, limit = 50) => {
  return api.get(`/dashboard/auctions/${auctionId}/bids`, { params: { page, limit } });
};

export const bidOnAuction = async (auctionId, amount) => {
  return api.post(`/dashboard/auctions/${auctionId}/bid`, { amount });
};

export const getUserPublicProfile = async (userId) => {
  return api.get(`/dashboard/users/${userId}/public`);
};

// --- Cart Service API Calls (proxied through Dashboard BFF) ---

export const getMyOrders = async (page = 1, limit = 10) => {
  return api.get(`/dashboard/orders/my-orders`, { params: { page, limit } });
};

export const getOrderById = async (orderId) => {
  return api.get(`/dashboard/orders/${orderId}`);
};

export const createOrder = async (auctionId) => {
  return api.post(`/dashboard/orders`, { auctionId });
};

export const shipOrder = async (orderId, trackingInfo) => {
  return api.post(`/dashboard/orders/${orderId}/ship`, trackingInfo);
};

export const confirmDelivery = async (orderId) => {
  return api.post(`/dashboard/orders/${orderId}/deliver`);
};

// --- Payment Service API Calls (proxied through Dashboard BFF) ---

export const createPaymentOrder = async (amount, orderId) => {
  return api.post(`/dashboard/payments/create-order`, { amount, orderId });
};

export const verifyPayment = async (paymentDetails) => {
  return api.post(`/dashboard/payments/verify`, paymentDetails);
};

// --- Inventory Service API Calls (proxied through Dashboard BFF) ---

export const getProductById = async (productId) => {
  return api.get(`/dashboard/products/${productId}`);
};

export const createProduct = async (productData) => {
  return api.post(`/dashboard/products`, productData);
};

export const updateProduct = async (productId, productData) => {
  return api.put(`/dashboard/products/${productId}`, productData);
};

export const deleteProduct = async (productId) => {
  return api.delete(`/dashboard/products/${productId}`);
};

export const getListedItems = async (page = 1, limit = 10) => {
  return api.get(`/dashboard/inventory/listed-items`, { params: { page, limit } });
};

export const getSoldItems = async (page = 1, limit = 10) => {
  return api.get(`/dashboard/inventory/sold-items`, { params: { page, limit } });
};

// --- Admin API Calls (proxied through Dashboard BFF) ---

export const adminGetUsers = async ({ page = 1, limit = 15, search = '', role = '', status = '' } = {}) => {
  return api.get(`/dashboard/admin/users`, {
    params: { page, limit, search, role, status },
  });
};

export const adminToggleUserBan = async (userId, { isBanned, reason }) => {
  return api.patch(`/dashboard/admin/users/${userId}/ban`, { isBanned, reason });
};

export const adminUpdateUserRole = async (userId, role) => {
  return api.patch(`/dashboard/admin/users/${userId}/role`, { role });
};

export const adminGetProducts = async ({ page = 1, limit = 15, search = '', status = '', category = '' } = {}) => {
  return api.get(`/dashboard/admin/products`, {
    params: { page, limit, search, status, category },
  });
};

export const adminApproveProduct = async (productId) => {
  return api.patch(`/dashboard/admin/products/${productId}/approve`);
};

export const adminRejectProduct = async (productId, reason) => {
  return api.patch(`/dashboard/admin/products/${productId}/reject`, { reason });
};

export const adminRemoveProduct = async (productId, { reason, permanent = false } = {}) => {
  return api.delete(`/dashboard/admin/products/${productId}`, {
    data: { reason, permanent },
  });
};

export const adminGetAuctions = async ({ page = 1, limit = 15, search = '', status = '', category = '' } = {}) => {
  return api.get(`/dashboard/admin/auctions`, {
    params: { page, limit, search, status, category },
  });
};

export const adminGetAuctionBids = async (auctionId, { page = 1, limit = 50 } = {}) => {
  return api.get(`/dashboard/admin/auctions/${auctionId}/bids`, {
    params: { page, limit },
  });
};

export const adminCancelAuction = async (auctionId, reason, allowResubmit = false) => {
  return api.patch(`/dashboard/admin/auctions/${auctionId}/cancel`, {
    reason,
    allowResubmit: Boolean(allowResubmit),
  });
};

export const adminRetryUnresolvedOrders = async () => {
  return api.post(`/dashboard/admin/auctions/retry-unresolved`);
};

export const adminGetOrders = async ({ page = 1, limit = 15, search = '', status = '' } = {}) => {
  return api.get(`/dashboard/admin/orders`, {
    params: { page, limit, search, status },
  });
};

export const adminCancelOrder = async (orderId, reason) => {
  return api.patch(`/dashboard/admin/orders/${orderId}/cancel`, { reason });
};

export const adminRemindSellerToShip = async (orderId, note = '') => {
  return api.post(`/dashboard/admin/orders/${orderId}/remind-seller`, { note });
};

export const adminReconcileOrderPayment = async (orderId) => {
  return api.post(`/dashboard/admin/orders/${orderId}/reconcile-payment`);
};

// Add other API functions as you create them
