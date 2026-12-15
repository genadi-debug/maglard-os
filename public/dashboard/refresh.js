if ('serviceWorker' in navigator) navigator.serviceWorker.register('/dashboard/sw.js').catch(() => {});
const source = document.querySelector('#hourly-source-data');
let lastCheck = Date.now();
async function checkPublishedData() {
  if (document.hidden || Date.now() - lastCheck < 60000) return;
  lastCheck = Date.now();
  try {
    const response = await fetch(location.pathname, {cache: 'no-store'});
    if (!response.ok) return;
    const page = new DOMParser().parseFromString(await response.text(), 'text/html');
    const latest = page.querySelector('#hourly-source-data');
    if (latest && source && latest.textContent !== source.textContent) location.reload();
  } catch {}
}
setInterval(checkPublishedData, 60000);
document.addEventListener('visibilitychange', checkPublishedData);
