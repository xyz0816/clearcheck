const APP_ORIGIN = "https://clearcheck.jingqi-horror-site.workers.dev";
const SOLANA_MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: "clearcheck-inspect",
    title: "Inspect Solana token with ClearCheck",
    contexts: ["selection"],
  });
});

chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId !== "clearcheck-inspect") return;
  const text = (info.selectionText || "").trim();
  if (SOLANA_MINT_RE.test(text)) {
    chrome.tabs.create({ url: `${APP_ORIGIN}/?token=${encodeURIComponent(text)}` });
  } else {
    chrome.tabs.create({ url: APP_ORIGIN });
  }
});
