/**
 * User data transformation utilities
 */
import config from "../config/config.js";

/**
 * Checks whether an email is listed in the configured ADMIN_EMAILS env var.
 */
export const isConfiguredAdminEmail = (email) => {
  if (!email || typeof email !== "string") return false;
  return config.ADMIN_EMAILS.includes(email.trim().toLowerCase());
};

export const toUserResponse = (user) => {
  if (!user) return null;
  // Ensure we have a plain object to work with, not a Mongoose doc
  const userObject = user.toObject ? user.toObject() : user;
  return {
    id: userObject._id || userObject.id,
    fullName: {
      firstName: userObject.fullName?.firstName || '',
      lastName: userObject.fullName?.lastName || '',
    },
    email: userObject.email,
    googleId: userObject.googleId || null,
    phoneNumber: userObject.phoneNumber || null,
    address: userObject.address || null,
    city: userObject.city || null,
    state: userObject.state || null,
    zipCode: userObject.zipCode || null,
    country: userObject.country || null,
    role: userObject.role || 'user',
    isBanned: Boolean(userObject.isBanned),
    bannedReason: userObject.bannedReason || null,
    bannedAt: userObject.bannedAt || null,
    createdAt: userObject.createdAt || null,
  };
};

