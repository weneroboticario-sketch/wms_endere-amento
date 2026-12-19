// Some Android WebViews support AbortController but not AbortSignal.timeout/any.
export function installTimeoutCompatibility(signalType = globalThis.AbortSignal, Controller = globalThis.AbortController) {
  if (!signalType || !Controller || typeof signalType.timeout === "function") return;
  Object.defineProperty(signalType, "timeout", {
    configurable: true, writable: true,
    value(ms) {
      const controller = new Controller();
      setTimeout(() => controller.abort(), ms);
      return controller.signal;
    }
  });
}

// Keep cancellation and deadline independent of AbortSignal.any, and clean up
// listeners/timers when the request settles. Never replay an auth operation.
export function createBoundedAuthFetch(fetcher = (...args) => globalThis.fetch(...args), timeoutMs = 10000) {
  return async function boundedAuthFetch(input, options = {}) {
    const url = new URL(typeof input === "string" ? input : input.url || input.href);
    if (!url.pathname.startsWith("/auth/v1/")) return fetcher(input, options);
    const controller = new globalThis.AbortController();
    const parent = options.signal || input.signal;
    const abortFromParent = () => controller.abort(parent.reason);
    if (parent?.aborted) abortFromParent();
    else parent?.addEventListener("abort", abortFromParent, { once: true });
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetcher(input, { ...options, signal: controller.signal });
    } finally {
      clearTimeout(timer);
      parent?.removeEventListener("abort", abortFromParent);
    }
  };
}
