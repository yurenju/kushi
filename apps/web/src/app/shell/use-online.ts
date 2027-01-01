import { useSyncExternalStore } from "react";

const subscribe = (listener: () => void) => {
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
};

/**
 * Whether this device has a connection at all, as the browser says: for
 * what needs the server where no vault is open to tell (`RemoteView.online`).
 * With one, the server may be out of reach all the same.
 */
export const useOnline = (): boolean => useSyncExternalStore(subscribe, () => navigator.onLine);
