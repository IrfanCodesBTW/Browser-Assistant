// Browser Assistant v2.0 — Background Service Worker
// Handles tab capture for vision scanning

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === "captureVisibleTab") {
        chrome.tabs.captureVisibleTab(null, { format: "png", quality: 90 }, (dataUrl) => {
            if (chrome.runtime.lastError) {
                console.error("[Assistant BG] Capture failed:", chrome.runtime.lastError.message);
                sendResponse({ error: chrome.runtime.lastError.message });
            } else {
                console.log("[Assistant BG] Tab captured successfully.");
                sendResponse({ dataUrl: dataUrl });
            }
        });
        return true; // Keep message channel open for async response
    }
});
