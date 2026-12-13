// Applies the saved appearance before first paint to avoid a light/dark flash on launch
(() => {
  const root = document.documentElement;
  root.classList.add('is-booting');
  let appearance = 'auto';
  try {
    const saved = JSON.parse(localStorage.getItem('chronoglass_mac_state_v1') || '{}');
    if (['auto', 'light', 'dark'].includes(saved.appearance)) appearance = saved.appearance;
  } catch (e) { /* ignore corrupted storage here; app.js handles it */ }
  const dark = appearance === 'dark' || (appearance === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  root.dataset.scheme = dark ? 'dark' : 'light';
})();
