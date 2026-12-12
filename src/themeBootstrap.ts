// Non-sensitive theme & UI density preferences, loaded through the CSP-compatible bundle.
try {
  const dark = localStorage.getItem('telecrm_theme') === 'dark';
  document.documentElement.classList.toggle('dark', dark);
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';

  const savedDensity = localStorage.getItem('dialpulse_ui_density');
  const density =
    savedDensity === 'compact' || savedDensity === 'comfortable' || savedDensity === 'spacious'
      ? savedDensity
      : 'compact';
  document.documentElement.dataset.density = density;
} catch {}
export {};
