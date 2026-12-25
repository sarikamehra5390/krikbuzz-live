import { getToken, clearToken } from "./session";

export const apiUrl = (import.meta.env.VITE_API_URL || "http://localhost:5000").replace(/\/$/, "");

export async function apiRequest(path, options = {}) {
  const { auth, ...fetchOptions } = options;
  const headers = { Accept: "application/json", ...(options.headers || {}) };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (auth) {
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  let response;
  try {
    response = await fetch(`${apiUrl}${path}`, { ...fetchOptions, headers, body: options.body === undefined ? undefined : JSON.stringify(options.body) });
  } catch {
    throw new Error("Cannot reach Krikbuzz right now. Check your connection and try again.");
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && auth) {
      clearToken();
      window.dispatchEvent(new Event("krikbuzz:session-expired"));
    }
    const error = new Error(data.message || data.error || "The request could not be completed.");
    error.status = response.status;
    throw error;
  }
  return data;
}

export function friendlyError(error) {
  if (!error?.status) return error?.message || "Something went wrong. Please try again.";
  const messages = {
    400: error.message || "Please check the information and try again.",
    401: "Your session has expired. Please sign in again.",
    403: "You do not have permission to do that.",
    404: "That match or feature is no longer available.",
    409: error.message || "This has already been submitted.",
    422: error.message || "This message could not be approved.",
    429: "You are sending requests too quickly. Please wait a moment.",
    500: "The service had a problem. Please try again shortly.",
    503: error.message || "This service is temporarily unavailable. Please try again shortly."
  };
  return messages[error.status] || "The request could not be completed. Please try again.";
}
