// Non-sensitive theme preference, loaded through the CSP-compatible bundle.
try {
  const dark = localStorage.getItem('telecrm_theme') === 'dark';
  document.documentElement.classList.toggle('dark', dark);
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
} catch {}
export {};
