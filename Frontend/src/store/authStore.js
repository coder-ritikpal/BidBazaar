import { create } from 'zustand';
import { useDashboardStore } from './dashboardStore';
import { useCartStore } from './cartStore';
import { useInventoryStore } from './inventoryStore';
import { updateProfile as updateProfileApi } from '../data/api.js';
import api, { API_BASE_URL } from '@/utils/api';

const clearAllUserStores = () => {
  try {
    useDashboardStore.getState().clearUserSpecificData();
    useCartStore.getState().clearCartData();
    useInventoryStore.getState().clearInventoryData();
  } catch (e) {
    console.error('Error clearing stores on auth change:', e);
  }
};

let activeAuthCheckPromise = null;

export const useAuthStore = create((set, get) => ({
  isLoggedIn: !!localStorage.getItem('token'),
  user: null,
  token: localStorage.getItem('token'),
  loading: true, // Still true initially, until checkAuthStatus confirms user details
  loginMethod: null, // New state to store how the user logged in ('email' or 'google')
  showGoogleLoginToast: null,
  syncTick: 0,

  bumpSync: () => set((state) => ({ syncTick: state.syncTick + 1 })),

  // Function to set user, login status, and store token in localStorage
  login: (userData, token, method = 'email') => {
    const state = get();
    const prevUserId = String(state.user?._id || state.user?.id || '');
    const nextUserId = String(userData?._id || userData?.id || '');
    if (!prevUserId || (nextUserId && prevUserId !== nextUserId) || (state.token && state.token !== token)) {
      clearAllUserStores();
    }
    localStorage.setItem('token', token);
    set((current) => ({
      isLoggedIn: true,
      user: userData,
      token,
      loginMethod: method,
      loading: false,
      syncTick: current.syncTick + 1,
    }));
  },
  // Function to clear user and login status
  logout: async () => {
    // 1. Immediately clear local storage and reset auth state so UI updates instantly
    localStorage.removeItem('token');
    sessionStorage.removeItem('auth_flow');
    sessionStorage.removeItem('redirect_after_login');

    set((state) => ({
      isLoggedIn: false,
      user: null,
      token: null,
      loginMethod: null,
      showGoogleLoginToast: null,
      loading: false,
      syncTick: state.syncTick + 1,
    }));

    // 2. Clear user-specific data from other stores
    clearAllUserStores();

    // 3. Optional background notification to backend (fire-and-forget, never blocks UI logout)
    try {
      await api.post('/dashboard/auth/logout');
    } catch {
      // Intentionally suppressed: client is already fully logged out
    }
  },
  // Clear user-specific data from other stores (moved here for clarity, can be called on logout)
  clearUserSpecificData: () => {
    clearAllUserStores();
  },

  syncFromStorageToken: async () => {
    const storedToken = localStorage.getItem('token');
    const state = get();

    if (!storedToken) {
      clearAllUserStores();
      set((current) => ({
        isLoggedIn: false,
        user: null,
        token: null,
        loginMethod: null,
        showGoogleLoginToast: null,
        loading: false,
        syncTick: current.syncTick + 1,
      }));
      return;
    }

    if (storedToken !== state.token || !state.user) {
      clearAllUserStores();
      set({ token: storedToken, isLoggedIn: true });
      await get().checkAuthStatus({ silent: true, force: true });
      get().bumpSync();
    }
  },

  // Function to check authentication status on app load and browser return
  checkAuthStatus: async (options = {}) => {
    const { silent = false, force = false } = options || {};
    if (activeAuthCheckPromise && !force) {
      return activeAuthCheckPromise;
    }

    const runCheck = async () => {
      const token = localStorage.getItem('token');
      const currentState = get();

      if (!token) {
        if (currentState.isLoggedIn || currentState.user || currentState.token) {
          clearAllUserStores();
        }
        set({ isLoggedIn: false, user: null, token: null, loginMethod: null, loading: false });
        return;
      }

      const tokenChanged = Boolean(currentState.token && currentState.token !== token);
      if (!silent && (!currentState.isLoggedIn || !currentState.user || tokenChanged)) {
        set({ loading: true });
      }

      try {
        const response = await api.get('/dashboard/profile/me');
        const user = response.data.user;
        const resolvedToken = response.data.token || token;
        if (response.data.token) {
          localStorage.setItem('token', response.data.token);
        }
        const method = user.googleId ? 'google' : 'email';

        const authFlow = sessionStorage.getItem('auth_flow');
        let toastMessage = null;

        if (method === 'google' && (authFlow === 'google_login' || authFlow === 'google_register')) {
          toastMessage = authFlow === 'google_register'
            ? 'Registration successful!'
            : 'Authentication successful!';
          sessionStorage.removeItem('auth_flow');
        }

        const latestState = get();
        const prevUserId = String(latestState.user?._id || latestState.user?.id || '');
        const nextUserId = String(user?._id || user?.id || '');
        const userChanged = Boolean(prevUserId && nextUserId && prevUserId !== nextUserId);

        if (userChanged || tokenChanged) {
          clearAllUserStores();
        }

        set((state) => ({
          isLoggedIn: true,
          user,
          token: resolvedToken,
          loginMethod: method,
          showGoogleLoginToast: toastMessage,
          error: null,
          syncTick: userChanged || tokenChanged ? state.syncTick + 1 : state.syncTick,
        }));
      } catch (error) {
        if (error.response?.status === 401) {
          localStorage.removeItem('token');
          clearAllUserStores();
          set({ isLoggedIn: false, user: null, token: null, loginMethod: null, showGoogleLoginToast: null });
        } else {
          console.error("Auth status check failed (Network/Server error):", error);
          if (error.code === 'ERR_NETWORK' || error.message?.includes('ECONNREFUSED')) {
            console.error(`Network Error: Could not connect to the dashboard service at ${API_BASE_URL}.`);
          }
          if (!silent) {
            set({ isLoggedIn: false, user: null, loginMethod: null, showGoogleLoginToast: null, error: error.message });
          }
        }
        sessionStorage.removeItem('auth_flow');
      } finally {
        set({ loading: false });
      }
    };

    const promise = runCheck().finally(() => {
      if (activeAuthCheckPromise === promise) {
        activeAuthCheckPromise = null;
      }
    });
    activeAuthCheckPromise = promise;
    return promise;
  },

  clearGoogleLoginToast: () => set({ showGoogleLoginToast: null }),

  updateProfile: async (profileData) => {
    set({ loading: true });
    try {
      const response = await updateProfileApi(profileData);
      const updatedUser = response.data.user;
      set((state) => ({
        user: { ...state.user, ...updatedUser },
        loading: false,
      }));
      return updatedUser;
    } catch (error) {
      set({ loading: false });
      console.error('Error updating profile:', error);
      throw error;
    }
  },
}));
