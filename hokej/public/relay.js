// The packed page served over http(s) comes from the relay itself, so it uses
// its own origin; a cross-origin call to 127.0.0.1 would trigger Chrome's
// Local Network Access prompt. file:// and the unbundled dev page (port 8000)
// fall back to __RELAY_BASE__ from pack.sh. "#relay=URL" overrides per tab.
export const RELAY_BASE = (() => {
    const fromHash = new URLSearchParams(location.hash.slice(1)).get("relay");
    if (fromHash) sessionStorage.setItem("relay", fromHash);
    if (typeof __RELAY_BASE__ === "undefined") return sessionStorage.getItem("relay") ?? "http://127.0.0.1:8790";
    const served = location.protocol === "http:" || location.protocol === "https:";
    return sessionStorage.getItem("relay")
        ?? (__RELAY_BASE__ || (served ? location.origin : "http://127.0.0.1:8790"));
})();

// NHL logo URLs carry a "?season=" suffix on some feeds; folder (nhl, ntl,
// exhib) plus file name identify the art, and the relay serves it with CORS
// for WebGL textures.
export function logoUrl(nhlUrl) {
    if (!nhlUrl) return nhlUrl;
    const parts = new URL(nhlUrl).pathname.split("/");
    return RELAY_BASE + "/logo/" + parts.at(-3) + "/" + parts.at(-1);
}
