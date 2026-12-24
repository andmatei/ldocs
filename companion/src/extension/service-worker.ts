import { shouldNotifyTabUpdate } from './tab-filter.js';

// MV3 service worker — stateless; side panel owns the bridge SSE connection.

void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

async function notifyActiveTab(tabId: number): Promise<void> {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (!tab.active) return;
    await chrome.runtime.sendMessage({
      type: 'ACTIVE_TAB',
      windowId: tab.windowId,
      url: tab.url ?? '',
      title: tab.title ?? '',
    });
  } catch {
    // Side panel is not open; safe to ignore.
  }
}

chrome.tabs.onActivated.addListener(({ tabId }) => {
  void notifyActiveTab(tabId);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (shouldNotifyTabUpdate(tab, changeInfo)) {
    void notifyActiveTab(tabId);
  }
});
