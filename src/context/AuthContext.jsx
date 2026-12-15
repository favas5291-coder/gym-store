import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  getCurrentUser,
  loginWithGoogle,
  loginWithApple,
  updateUserProfile,
} from "../services/authApi.js";
import { isNativeApp } from "../native/platform.js";
import { sessionStorage, TOKEN_KEY } from "../native/session.js";
import { clearNativeGoogleSession } from "../native/google.js";
import { disconnectBrowser } from "../services/browserAlerts.js";
import { guestAccess } from "../utils/guestCheckout.js";
import { stopOrderPushSession } from "../native/orderPush.js";
import { shoppingSyncEnabled, initializeShoppingJournal, appendShopping, compactShopping, shoppingChanges } from "../utils/shoppingJournal.js";

import {
  importGuestShopping,
  shoppingKey,
  readSession,
  writeSession,
} from "../utils/shopperStorage.js";

const AuthContext = createContext(null);
async function googleOnly() {
  throw new Error(
    "Please use Continue with Google to access your GymDrobe account."
  );
}

export default function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState(null);
  const [restoreAttempt, setRestoreAttempt] = useState(0);

  const [storageReady, setStorageReady] = useState(false);
  const tokenRef = useRef(token);
  const sessionRevision = useRef(0);
  const verifiedToken = useRef(null);
  const checkingToken = useRef(null);
  const googleLoginBusy = useRef(false);

  const retrySession = useCallback(() => {
    setRestoreAttempt((value) => value + 1);
  }, []);

  useEffect(() => {
    let active = true;
    let resumeTimer;
    async function syncSavedSession(event) {
      if (event.type === "storage" && event.key !== TOKEN_KEY && event.key !== null) return;
      if (document.visibilityState === "hidden") return;
      const revision = sessionRevision.current;
      let savedToken;
      try {
        savedToken = isNativeApp()
          ? await sessionStorage().read()
          : localStorage.getItem(TOKEN_KEY) || null;
      }
      catch { return; } // A temporary storage restriction is not a logout.
      if (!active || revision !== sessionRevision.current) return;
      if (savedToken !== tokenRef.current) {
        sessionRevision.current += 1;
        verifiedToken.current = null;
        tokenRef.current = savedToken;
        setUser(null);
        setAuthError(null);
        setLoading(Boolean(savedToken));
        setStorageReady(true);
        setToken(savedToken);
      } else if (savedToken && (authError || ["online", "focus", "visibilitychange"].includes(event.type) || (event.type === "pageshow" && event.persisted))) {
        // Retry verification on reconnect/return, never trust a cached user alone.
        clearTimeout(resumeTimer);
        resumeTimer = setTimeout(() => {
          if (active && tokenRef.current === savedToken && checkingToken.current !== savedToken) retrySession();
        }, 60);
      }
    }
    for (const type of ["online", "focus", "pageshow", "storage"]) window.addEventListener(type, syncSavedSession);
    document.addEventListener("visibilitychange", syncSavedSession);
    return () => {
      active = false;
      clearTimeout(resumeTimer);
      for (const type of ["online", "focus", "pageshow", "storage"]) window.removeEventListener(type, syncSavedSession);
      document.removeEventListener("visibilitychange", syncSavedSession);
    };
  }, [retrySession, authError]);

  useEffect(() => {
    if (storageReady) return;
    let cancelled = false;
    const revision = sessionRevision.current;
    sessionStorage().read().then((stored) => {
      if (cancelled || revision !== sessionRevision.current) return;
      tokenRef.current = stored;
      setToken(stored);
      setStorageReady(true);
    }).catch(() => {
      if (cancelled) return;
      setAuthError("Unable to read your saved session. Unlock your device and retry.");
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [restoreAttempt, storageReady]);

  useEffect(() => {
    if (!storageReady) return;
    let cancelled = false;

    async function restoreUser() {
      if (!token) {
        setUser(null);
        setAuthError(null);
        setLoading(false);
        return;
      }

      const background = verifiedToken.current === token;
      checkingToken.current = token;
      if (!background) setLoading(true);
      setAuthError(null);

      try {
        const data = await getCurrentUser(token);

        if (cancelled || tokenRef.current !== token) {
          return;
        }

        if (!data?.user) {
          throw new Error("Unable to restore your account.");
        }

        verifiedToken.current = token;
        setUser(data.user);
      } catch (error) {
        if (cancelled || tokenRef.current !== token) {
          return;
        }

        if (error.status === 401 || error.status === 403) {
          void disconnectBrowser(token).catch(() => {});
          try { await sessionStorage().write(null); } catch {
            setAuthError("Unable to clear the expired secure session. Unlock your device and retry.");
            return;
          }
          sessionRevision.current += 1;
          tokenRef.current = null;

          verifiedToken.current = null;
          setToken(null);
          setUser(null);
          setAuthError(null);
        } else if (!background) {
          // Preserve the session during temporary connection failures.
          setAuthError(
            error.message || "Unable to verify your session. Please retry."
          );
        }
      } finally {
        if (!cancelled && tokenRef.current === token) {
          checkingToken.current = null;
          setLoading(false);
        }
      }
    }

    restoreUser();

    return () => {
      cancelled = true;
    };
  }, [token, restoreAttempt, storageReady]);

  const saveSession = useCallback(async (data, migrateGuest = true) => {
    if (
      typeof data?.token !== "string" ||
      !data.token ||
      !data?.user?.id
    ) {
      throw new Error("Invalid authentication response.");
    }

    const revision = sessionRevision.current;
    try {
      await sessionStorage().write(data.token);
    } catch {
      throw new Error("Unable to save your login securely. Unlock your device and retry.");
    }
    if (revision !== sessionRevision.current) throw new Error("Your session changed. Please sign in again.");

    if (migrateGuest) {
      // Storage helpers preserve the existing guest shopping behavior.
      // A migration failure must not undo a successful login.
      try {
        if (shoppingSyncEnabled()) initializeShoppingJournal(data.user);
        importGuestShopping(data.user, {
          onTransfer: shoppingSyncEnabled() ? ({ base, before, after, id, issuedAt }) => {
            const cart = base === "gymdrobe-cart";
            appendShopping(data.user, shoppingChanges(
              compactShopping(cart ? before : [], cart ? [] : before),
              compactShopping(cart ? after : [], cart ? [] : after),
            ), { id, issuedAt });
          } : undefined,
        });

        const guestBuyNow = readSession("gymdrobe-buy-now", []);

        if (Array.isArray(guestBuyNow) && guestBuyNow.length) {
          const saved = writeSession(
            shoppingKey("gymdrobe-buy-now", data.user),
            guestBuyNow
          );

          if (saved) {
            writeSession("gymdrobe-buy-now", []);
          }
        }
      } catch {
        // Keep guest data available for a later migration attempt.
      }
    }

    sessionRevision.current += 1;
    tokenRef.current = data.token;
    verifiedToken.current = data.token;
    const guest = migrateGuest && guestAccess();
    if (guest) void disconnectBrowser(guest.token).catch(() => {});

    setToken(data.token);
    setUser(data.user);
    setAuthError(null);
    setLoading(false);

    return data.user;
  }, []);

  const googleLogin = useCallback(
    async (credentials) => {
      if (googleLoginBusy.current) {
        throw new Error("A sign-in request is already in progress.");
      }

      const startingRevision = sessionRevision.current;
      googleLoginBusy.current = true;

      try {
        const data = await loginWithGoogle(credentials);

        if (sessionRevision.current !== startingRevision) {
          throw new Error("Your session changed. Please sign in again.");
        }

        await saveSession(data);
        return data;
      } finally {
        googleLoginBusy.current = false;
      }
    },
    [saveSession]
  );

  const appleLogin = useCallback(async (credentials) => {
    if (googleLoginBusy.current) throw new Error("A sign-in request is already in progress.");
    const revision = sessionRevision.current;
    googleLoginBusy.current = true;
    try {
      const data = await loginWithApple(credentials);
      if (revision !== sessionRevision.current) throw new Error("Your session changed. Please sign in again.");
      await saveSession(data);
      return data;
    } finally { googleLoginBusy.current = false; }
  }, [saveSession]);

  const supplierSession = useCallback(async (path, credentials) => {
    const startingRevision = sessionRevision.current;
    const { marketplaceRequest } = await import("../services/marketplaceApi.js");
    const data = await marketplaceRequest(path, { token: path === "/activate" || path === "/password" ? tokenRef.current : undefined, method: "POST", body: credentials });
    if (startingRevision !== sessionRevision.current) throw new Error("Your session changed. Retry using the current account.");
    await saveSession(data); return data;
  }, [saveSession]);

  const updateProfile = useCallback(
    async ({ name, phone } = {}) => {
      const currentToken = tokenRef.current;

      if (!currentToken) {
        throw new Error("Your session has expired. Please sign in again.");
      }

      const payload = {};

      if (name !== undefined) {
        payload.name = String(name ?? "").trim();
      }

      if (phone !== undefined) {
        payload.phone = String(phone ?? "").replace(/\D/g, "");
      }

      const data = await updateUserProfile(currentToken, payload);

      if (tokenRef.current !== currentToken) {
        throw new Error("Your session changed. Please try again.");
      }

      if (!data?.user) {
        throw new Error("Updated account information was not returned.");
      }

      setUser(data.user);
      return data;
    },
    []
  );

  const refreshUser = useCallback(async () => {
    const currentToken = tokenRef.current;

    if (!currentToken) {
      return null;
    }

    const data = await getCurrentUser(currentToken);

    if (tokenRef.current !== currentToken) {
      return null;
    }

    if (!data?.user) {
      throw new Error("Unable to refresh account information.");
    }

    setUser(data.user);
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    sessionRevision.current += 1;
    void stopOrderPushSession(user?.id || user?._id, tokenRef.current);
    if (tokenRef.current) void disconnectBrowser(tokenRef.current).catch(() => {});
    const removed = await sessionStorage().write(null);

    sessionRevision.current += 1;
    tokenRef.current = null;
    verifiedToken.current = null;

    setToken(null);
    setUser(null);
    setAuthError(null);
    setLoading(false);

    // Avoid automatically selecting the previous Google account.
    window.google?.accounts?.id?.disableAutoSelect();
    if (isNativeApp()) await clearNativeGoogleSession();

    return removed;
  }, [user?.id, user?._id]);

  // Retained until the old account-security page is replaced.
  const changePassword = useCallback(async () => {
    return {
      success: false,
      message:
        "Your account uses Google sign-in. Manage your password in your Google account.",
    };
  }, []);

  const value = useMemo(
    () => ({
      user,
      token,
      loading,
      authError,
      retrySession,
      isAuthenticated: Boolean(user && token),

      googleLogin,
      appleLogin,
      supplierSession,
      logout,
      updateProfile,
      refreshUser,

      // Compatibility for components that still reference these names.
      login: googleOnly,
      register: googleOnly,
      changePassword,
    }),
    [
      user,
      token,
      loading,
      authError,
      retrySession,
      googleLogin,
      appleLogin,
      supplierSession,
      logout,
      updateProfile,
      refreshUser,
      changePassword,
    ]
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("AuthProvider is missing.");
  }

  return context;
}
