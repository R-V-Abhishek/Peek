// Fallback for pages Firefox won't let extensions script: select on the screenshot here.
(async () => {
  const id = new URLSearchParams(location.search).get("id");
  const shot = id && (await browser.runtime.sendMessage({ type: "take", key: `shot:${id}` }));
  const closeTab = async () => browser.tabs.remove((await browser.tabs.getCurrent()).id);
  if (!shot) {
    await closeTab();
    return;
  }
  const settings = await glanceLoadSettings();
  await window.__glance.start(shot, settings, {
    targets: false,
    closeAfterSearch: true,
    onClose: closeTab,
  });
})();
