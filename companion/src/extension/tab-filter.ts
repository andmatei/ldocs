export function shouldNotifyTabUpdate(
  tab: { active?: boolean; windowId?: number },
  changeInfo: { url?: string; status?: string },
): boolean {
  if (!tab.active) return false;
  return Boolean(changeInfo.url || changeInfo.status === 'complete');
}
