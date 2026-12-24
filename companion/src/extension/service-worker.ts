// MV3 service worker — stateless; side panel owns the bridge SSE connection.

void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

async function notifyActiveTab(tabId: number): Promise<void> {
  try {
    const tab = await chrome.tabs.get(tabId);
    await chrome.runtime.sendMessage({
      type: 'ACTIVE_TAB',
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

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.url || changeInfo.status === 'complete') {
    void notifyActiveTab(tabId);
  }
});
