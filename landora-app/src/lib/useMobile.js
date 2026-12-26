import { useSyncExternalStore } from "react";

// true no celular (mesmo limite usado no CSS: até 899px).
const mq = typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(max-width: 899px)") : null;
const subscribe = (cb) => {
  mq?.addEventListener?.("change", cb);
  return () => mq?.removeEventListener?.("change", cb);
};
export const useMobile = () => useSyncExternalStore(subscribe, () => !!mq?.matches, () => false);
