import axios from "axios";
import { API_ROOT } from "./Api-config";

const Instense = axios.create();

Instense.defaults.baseURL = `${API_ROOT.backendHost}`;

/** Lazy import avoids circular init with AuthService (which imports this default export). */
const getAuthService = () =>
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  require("./AuthService").AuthService as typeof import("./AuthService").AuthService;

const forceRedirectToLogin = () => {
  try {
    // Do not set idle-logout flag — 401/session expiry is not inactivity
    localStorage.removeItem("logOutFromIdlePopUp");
  } catch {
    // ignore
  }

  const path = window.location.pathname || "";
  if (path.startsWith("/support")) {
    try {
      localStorage.removeItem("supportToken");
      localStorage.removeItem("supportStorage");
    } catch {
      // ignore
    }
    if (path !== "/support/login") {
      window.location.href = "/support/login";
    }
    return;
  }

  try {
    getAuthService().clearSession("all");
  } catch {
    // ignore
  }
  try {
    sessionStorage.clear();
  } catch {
    // ignore
  }
  if (path.startsWith("/vendor")) {
    if (path !== "/vendor/login") {
      window.location.href = "/vendor/login";
    }
  } else if (path.startsWith("/customer")) {
    const parts = path.split("/").filter(Boolean);
    const tenantCode = parts[1] || "";
    const loginPath = tenantCode ? `/customer/${tenantCode}/login` : "/customer";
    if (!path.endsWith("/login") && !path.endsWith("/signup")) {
      window.location.href = loginPath;
    }
  } else if (path !== "/login") {
    window.location.href = "/login";
  }
};

const getBearerToken = () => {
  const path = window.location.pathname || "";
  if (path.startsWith("/vendor")) {
    return localStorage.getItem("vendorToken");
  }
  if (path.startsWith("/customer")) {
    return localStorage.getItem("customerToken");
  }
  if (path.startsWith("/support")) {
    return localStorage.getItem("supportToken");
  }
  return localStorage.getItem("token");
};

/** Shares AuthService single-flight refresh with SessionKeepAlive. */
const tryRefreshToken = async (): Promise<string | null> => {
  const refreshed = await getAuthService().refresh();
  return refreshed?.accessToken ?? null;
};

Instense.interceptors.request.use((config) => {
  let tenantID = 0;
  let userName = "";
  let userId = "";

  const path = window.location.pathname || "";
  const isVendor = path.startsWith("/vendor");
  const isCustomer = path.startsWith("/customer");
  const isSupport = path.startsWith("/support");
  const storageRaw = isVendor
    ? localStorage.getItem("vendorStorage")
    : isCustomer
      ? localStorage.getItem("customerStorage")
      : isSupport
        ? localStorage.getItem("supportStorage")
        : localStorage.getItem("storage");

  const requestUrl = typeof config.url === "string" ? config.url : "";
  const isAuthEndpoint =
    requestUrl.includes("/Auth/Login") ||
    requestUrl.includes("/Auth/VendorLogin") ||
    requestUrl.includes("/Auth/CustomerLogin") ||
    requestUrl.includes("/Auth/CustomerSignup") ||
    requestUrl.includes("/Auth/ResolveTenantCode") ||
    requestUrl.includes("/Auth/Refresh") ||
    requestUrl.includes("/Auth/RevokeSession") ||
    requestUrl.includes("/Auth/BootstrapPassword") ||
    requestUrl.includes("/SupportStaff/Login");

  const token = getBearerToken();
  if (token && !isAuthEndpoint) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  if (storageRaw && !isAuthEndpoint) {
    try {
      const storage = JSON.parse(storageRaw);
      if (storage) {
        userName = storage.userLogin || storage.userName || "";
        tenantID = storage.tenantID || 0;
        userId = storage.userId || storage.user_UniqueID || storage.userID || "";
      }
    } catch (e) {
      console.error("Error parsing storage:", e);
    }
  }

  const locationId = localStorage.getItem("locationId");
  if (!isAuthEndpoint && !isVendor && !isCustomer && !isSupport && locationId && locationId !== "0") {
    config.headers["X-Location-Id"] = locationId;
  }

  config.headers.Username = userName;
  config.headers.tenantId = tenantID;
  config.headers.userId = userId;

  return config;
}, (err) => Promise.reject(err));

Instense.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config;
    if (error?.response?.data?.message === "under maintenance") {
      window.location.href = "/Under-Maintenance";
      return Promise.reject(error);
    }

    const status = error?.response?.status;
    const isAuthEndpoint =
      typeof original?.url === "string" &&
      (original.url.includes("/Auth/Login") ||
        original.url.includes("/Auth/VendorLogin") ||
        original.url.includes("/Auth/CustomerLogin") ||
        original.url.includes("/Auth/CustomerSignup") ||
        original.url.includes("/Auth/Refresh") ||
        original.url.includes("/Auth/RevokeSession") ||
        original.url.includes("/Auth/BootstrapPassword") ||
        original.url.includes("/SupportStaff/Login"));

    const currentPath = window.location.pathname || "";
    const isSupportPath = currentPath.startsWith("/support");

    if (
      status === 403 &&
      error?.response?.data?.mustChangePassword === true &&
      !isSupportPath &&
      !currentPath.startsWith("/vendor") &&
      !currentPath.startsWith("/customer")
    ) {
      try {
        const storage = JSON.parse(localStorage.getItem("storage") || "{}");
        storage.mustChangePassword = true;
        localStorage.setItem("storage", JSON.stringify(storage));
      } catch {
        // ignore malformed storage
      }
      if (currentPath !== "/change-password") {
        window.location.href = "/change-password";
      }
      return Promise.reject(error);
    }

    if (
      status === 401 &&
      original &&
      !original._retry &&
      !isAuthEndpoint &&
      !isSupportPath
    ) {
      original._retry = true;
      const newToken = await tryRefreshToken();
      if (newToken) {
        original.headers = original.headers || {};
        original.headers.Authorization = `Bearer ${newToken}`;
        return Instense(original);
      }
      forceRedirectToLogin();
      return Promise.reject(error);
    }

    if (
      (error.response && error?.response?.data && (error.response.data.session === false || error.response.data.session === "false")) ||
      status === 401
    ) {
      if (!isAuthEndpoint) {
        forceRedirectToLogin();
      }
    }

    return Promise.reject(error);
  }
);

export default Instense;
