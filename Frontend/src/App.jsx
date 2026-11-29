import React, { useEffect, useState } from 'react';
import Navbar from './pages/modules/Navbar'
import AppRoutes from './routes/Routes.jsx'
import { ToastContainer, toast } from 'react-toastify';
import { useAuthStore } from '@/store/authStore'
import { useThemeStore } from '@/store/themeStore';
import { useNavigate, useLocation } from 'react-router-dom';
import axios from 'axios';
import api from './utils/api';
import Loading from './pages/modules/Loading';

// Track single-use OAuth codes at module scope so React StrictMode double-mounts
// do not exchange the same code twice or race checkAuthStatus against an active exchange.
const exchangedGoogleCodes = new Set();
let activeGoogleExchange = null;

const App = () => {
  const theme = useThemeStore((state) => state.theme);
  const checkAuthStatus = useAuthStore((state) => state.checkAuthStatus);
  const login = useAuthStore((state) => state.login);
  const showGoogleLoginToast = useAuthStore((state) => state.showGoogleLoginToast);
  const clearGoogleLoginToast = useAuthStore((state) => state.clearGoogleLoginToast);
  const navigate = useNavigate();
  const location = useLocation();
  const isAdminPath = location.pathname.startsWith('/admin');

  const [isWakingUp, setIsWakingUp] = useState(true);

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
    // Wake up backend services logic
    const toServiceOrigin = (rawUrl) => {
      if (!rawUrl) return null;
      try {
        return new URL(rawUrl).origin;
      } catch {
        return rawUrl;
      }
    };

    const wakeUpServices = async () => {
      // 1. Critical services needed immediately
      const criticalUrls = [
        toServiceOrigin(import.meta.env.VITE_API_URL_DASHBOARD),
        toServiceOrigin(import.meta.env.VITE_API_URL_AUTH),
        toServiceOrigin(import.meta.env.VITE_API_URL_FEATURES), // Auctions
      ].filter(Boolean); // Filter out undefined if missing in .env

      // 2. Services that can wake up quietly in the background
      const backgroundUrls = [
        toServiceOrigin(import.meta.env.VITE_API_URL_INVENTORY),
        toServiceOrigin(import.meta.env.VITE_API_URL_CART),
        toServiceOrigin(import.meta.env.VITE_API_URL_PAYMENT),
        toServiceOrigin(import.meta.env.VITE_API_URL_MAIL)
      ].filter(Boolean);

      // Start waking background services quietly (fire-and-forget)
      backgroundUrls.forEach(url => {
         axios.get(url).catch(() => {});
      });

      if (criticalUrls.length > 0) {
        // Wait ONLY for critical services
        const criticalRequests = criticalUrls.map(url => axios.get(url));
        await Promise.allSettled(criticalRequests);
      } else {
        // Fallback in case env is not set up correctly yet, wait a small timeout
        await new Promise(resolve => setTimeout(resolve, 2000));
      }

      setIsWakingUp(false);
    };

    wakeUpServices();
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
    if (showGoogleLoginToast) {
      toast.success(showGoogleLoginToast, {
        toastId: 'google-login-success'
      });
      clearGoogleLoginToast();
    }
  }, [showGoogleLoginToast, clearGoogleLoginToast]);

  if (isWakingUp) {
    return <Loading />;
  }

  return (
    <>
      {!isAdminPath && <Navbar />}
      <ToastContainer position="top-center" autoClose={3000} hideProgressBar={true} newestOnTop={true} closeOnClick rtl={false} pauseOnFocusLoss draggable pauseOnHover theme="colored" />
      <AppRoutes />
    </>
  )
}

export default App
