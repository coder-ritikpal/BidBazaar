import jwt from 'jsonwebtoken';
import config from '../config/config.js';
import { fetchWithColdStartRetry } from '../utils/proxy.utils.js';

export const authMiddleware = async (req, res, next) => {
  let token;

  // Expect token in Authorization header from frontend
  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
    token = req.headers.authorization.split(' ')[1];
  }

  if (!token) {
    console.log("[Dashboard BFF] Auth Middleware: No token found in Authorization header.");
    return res.status(401).json({ message: 'Not authorized, no token' }); // Keep this log for actual missing token
  }

  try {
    // Verify the token (using the same JWT_SECRET as the auth service)
    const decoded = jwt.verify(token, config.JWT_SECRET);

    // Attach user ID and role to request for downstream services or local use
    // The auth service's protect middleware will fetch full user details if needed.
    req.user = { id: decoded.id, role: decoded.role || 'user' };
    next();
  } catch (error) {
    console.error("[Dashboard BFF] Auth Middleware: Token verification failed. Error:", error.message); // Keep this error log
    return res.status(401).json({ message: 'Not authorized, token failed' });
  }
};

export const adminMiddleware = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader) {
    return res.status(401).json({ message: 'Not authorized, no token' });
  }

  try {
    // Always verify live role and ban state with Auth so promotions, demotions,
    // and suspensions take effect immediately even before an older JWT expires.
    const meUrl = new URL('/api/auth/me', config.AUTH_SERVICE_URL);
    const authResponse = await fetchWithColdStartRetry(meUrl, {
      method: 'GET',
      headers: { Authorization: authHeader },
    });

    const data = await authResponse.json().catch(() => ({}));
    if (!authResponse.ok) {
      return res.status(authResponse.status).json({
        message: data.message || 'Not authorized',
      });
    }

    if (data?.user?.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied: Admin privileges required' });
    }

    if (data?.token) {
      req.headers.authorization = `Bearer ${data.token}`;
    }

    req.user = { ...req.user, role: data.user.role };
    next();
  } catch (error) {
    console.error('[Dashboard BFF] Admin Middleware: Auth verification failed:', error.message);
    return res.status(503).json({ message: 'Unable to verify administrator privileges.' });
  }
};

export const nonAdminMiddleware = (req, res, next) => {
  if (req.user?.role === 'admin') {
    return res.status(403).json({
      message: 'Administrators cannot perform buyer or seller marketplace actions.',
    });
  }
  next();
};