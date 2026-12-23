const toggle = document.getElementById('enabled');
const status = document.getElementById('status');

function render(enabled) {
  toggle.checked = enabled;
  status.textContent = enabled
    ? 'On. Feeds and recommendations are hidden.'
    : 'Off. YouTube looks the way it normally does.';
}

chrome.storage.local.get({ enabled: true }).then(({ enabled }) => render(enabled));

toggle.addEventListener('change', () => {
  render(toggle.checked);
  chrome.storage.local.set({ enabled: toggle.checked });
});
