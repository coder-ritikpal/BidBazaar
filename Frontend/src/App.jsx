import React, { useEffect, useRef } from 'react';
import Navbar from './pages/modules/Navbar'
import AppRoutes from './routes/Routes.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import { ToastContainer, toast } from 'react-toastify';
import { useAuthStore } from '@/store/authStore'
import { useThemeStore } from '@/store/themeStore';
import { useNavigate, useLocation } from 'react-router-dom';
import api from './utils/api';

// Track single-use OAuth codes at module scope so React StrictMode double-mounts
// do not exchange the same code twice or race checkAuthStatus against an active exchange.
const exchangedGoogleCodes = new Set();
let activeGoogleExchange = null;

const App = () => {
  const theme = useThemeStore((state) => state.theme);
  const checkAuthStatus = useAuthStore((state) => state.checkAuthStatus);
  const syncFromStorageToken = useAuthStore((state) => state.syncFromStorageToken);
  const bumpSync = useAuthStore((state) => state.bumpSync);
  const login = useAuthStore((state) => state.login);
  const showGoogleLoginToast = useAuthStore((state) => state.showGoogleLoginToast);
  const clearGoogleLoginToast = useAuthStore((state) => state.clearGoogleLoginToast);
  const navigate = useNavigate();
  const location = useLocation();
  const isAdminPath = location.pathname.startsWith('/admin');
  const lastBrowserSyncRef = useRef(0);

  // Synchronize theme with document and body to prevent white overflow stripes
  useEffect(() => {
    const isDark = theme === 'dark';
    if (isDark) {
      document.documentElement.classList.add('dark');
      document.documentElement.style.backgroundColor = '#050510';
      document.body.style.backgroundColor = '#050510';
      document.documentElement.style.colorScheme = 'dark';
    } else {
      document.documentElement.classList.remove('dark');
      document.documentElement.style.backgroundColor = '#f9fafb';
      document.body.style.backgroundColor = '#f9fafb';
      document.documentElement.style.colorScheme = 'light';
    }
  }, [theme]);

  useEffect(() => {
    // Non-blocking background wake-up for hosted services (never delays initial paint or pings localhost)
    const toHostedOrigin = (rawUrl) => {
      if (!rawUrl) return null;
      try {
        const parsed = new URL(rawUrl);
        if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
          return null;
        }
        return parsed.origin;
      } catch {
        return null;
      }
    };

    const serviceOrigins = [
      toHostedOrigin(import.meta.env.VITE_API_URL_DASHBOARD),
      toHostedOrigin(import.meta.env.VITE_API_URL_AUTH),
      toHostedOrigin(import.meta.env.VITE_API_URL_FEATURES),
      toHostedOrigin(import.meta.env.VITE_API_URL_INVENTORY),
      toHostedOrigin(import.meta.env.VITE_API_URL_CART),
      toHostedOrigin(import.meta.env.VITE_API_URL_PAYMENT),
      toHostedOrigin(import.meta.env.VITE_API_URL_MAIL),
    ].filter(Boolean);

    serviceOrigins.forEach((origin) => {
      fetch(origin, { mode: 'no-cors' }).catch(() => {});
    });
  }, []);

  useEffect(() => {
    // Handle Google OAuth redirect
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const authFlow = params.get('auth_flow');

    if (code && !exchangedGoogleCodes.has(code)) {
      exchangedGoogleCodes.add(code);
      params.delete('code');
      params.delete('auth_flow');
      const remainingSearch = params.toString();
      const cleanedUrl = `${window.location.pathname}${remainingSearch ? `?${remainingSearch}` : ''}`;
      window.history.replaceState({}, document.title, cleanedUrl);

      if (authFlow) sessionStorage.setItem('auth_flow', authFlow);

      activeGoogleExchange = api.post(`/dashboard/auth/google/exchange`, { code })
        .then(response => {
          const { user, token } = response.data;
          login(user, token, 'google');

          const redirectPath = sessionStorage.getItem('redirect_after_login');
          if (user?.role === 'admin') {
            sessionStorage.removeItem('redirect_after_login');
            navigate('/admin', { replace: true });
          } else if (redirectPath) {
            sessionStorage.removeItem('redirect_after_login');
            navigate(redirectPath, { replace: true });
          }
        })
        .catch(e => {
          console.error("Failed to exchange code:", e);
          toast.error("Google sign-in failed. Please try again.");
        })
        .finally(() => {
          activeGoogleExchange = null;
          checkAuthStatus();
        });
    } else if (!activeGoogleExchange) {
      checkAuthStatus();
    }
  }, [checkAuthStatus, login, navigate]);

  useEffect(() => {
    lastBrowserSyncRef.current = Date.now();

    const syncOnBrowserReturn = ({ force = false } = {}) => {
      const storedToken = localStorage.getItem('token');
      const currentState = useAuthStore.getState();

      if (storedToken !== currentState.token || (storedToken && !currentState.isLoggedIn)) {
        lastBrowserSyncRef.current = Date.now();
        syncFromStorageToken();
        return;
      }

      const now = Date.now();
      if (!force && now - lastBrowserSyncRef.current < 1200) {
        return;
      }
      lastBrowserSyncRef.current = now;

      if (storedToken || currentState.isLoggedIn) {
        checkAuthStatus({ silent: true, force });
      }
      bumpSync();
    };

    const handleStorage = (event) => {
      if (event.key === 'token' || event.key === null) {
        lastBrowserSyncRef.current = Date.now();
        syncFromStorageToken();
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        syncOnBrowserReturn();
      }
    };

    const handleFocus = () => {
      syncOnBrowserReturn();
    };

    const handlePageShow = (event) => {
      if (event.persisted) {
        syncOnBrowserReturn({ force: true });
      }
    };

    window.addEventListener('storage', handleStorage);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('pageshow', handlePageShow);

    return () => {
      window.removeEventListener('storage', handleStorage);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, [checkAuthStatus, syncFromStorageToken, bumpSync]);

  useEffect(() => {
    if (showGoogleLoginToast) {
      toast.success(showGoogleLoginToast, {
        toastId: 'google-login-success'
      });
      clearGoogleLoginToast();
    }
  }, [showGoogleLoginToast, clearGoogleLoginToast]);

  return (
    <>
      {!isAdminPath && <Navbar />}
      <ToastContainer position="top-center" autoClose={3000} hideProgressBar={true} newestOnTop={true} closeOnClick rtl={false} pauseOnFocusLoss draggable pauseOnHover theme="colored" />
      <ErrorBoundary resetKey={location.pathname}>
        <AppRoutes />
      </ErrorBoundary>
    </>
  )
}

export default App
