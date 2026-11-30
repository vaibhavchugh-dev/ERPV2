import { useCallback, useEffect, useState } from "react";
import { InvoiceInboxService } from "../Services/InvoiceInboxService";
import { AuthService } from "../Services/AuthService";
import { useActiveLocation } from "./useActiveLocation";

export const INBOX_PATH = "/purchasing/invoice-inbox";
export const INBOX_CHANGED_EVENT = "inboxChanged";
const REFRESH_MS = 60000;

/** Tell the sidebar badge to refetch (call after items are read, extracted, converted or discarded). */
export function notifyInboxChanged() {
  window.dispatchEvent(new CustomEvent(INBOX_CHANGED_EVENT));
}

/**
 * Number of New inbox items (received, not extracted yet) for the working site
 * (0 when the user has no Inbox access).
 * Refreshes every minute, when the tab regains focus, and on `notifyInboxChanged()`.
 */
export function useInboxUnreadCount(): number {
  const { locationId } = useActiveLocation();
  const [count, setCount] = useState(0);

  const load = useCallback(async () => {
    if (!AuthService.hasPermissionForPath(INBOX_PATH)) {
      setCount(0);
      return;
    }
    try {
      const result = await InvoiceInboxService.GetList({
        status: "New",
        locationId: locationId > 0 ? locationId : undefined,
        page: 1,
        pageSize: 1,
      });
      setCount(Math.max(0, result?.counts?.unread || 0));
    } catch {
      setCount(0);
    }
  }, [locationId]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      if (!document.hidden) void load();
    }, REFRESH_MS);
    const onChanged = () => void load();
    const onVisible = () => {
      if (!document.hidden) void load();
    };
    window.addEventListener(INBOX_CHANGED_EVENT, onChanged);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(INBOX_CHANGED_EVENT, onChanged);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  return count;
}
