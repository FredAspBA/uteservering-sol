/**
 * Registrerar service workern (sw.js). På localhost bara med ?sw=1, så att
 * utveckling inte råkar köra mot cachade filer.
 */
export function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  if (local && !new URLSearchParams(location.search).has("sw")) return;

  const register = () => {
    navigator.serviceWorker
      .register(new URL("../sw.js", import.meta.url), { updateViaCache: "none" })
      .catch((err) => console.warn("Service worker kunde inte registreras:", err));
  };
  if (document.readyState === "complete") register();
  else window.addEventListener("load", register, { once: true });
}
