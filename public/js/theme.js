// Page dikhne se pehle theme lagana, taake safed jhalak na aaye
(function () {
  var t = 'light';
  try { t = localStorage.getItem('af-theme') || 'light'; } catch (e) { /* storage band ho to light */ }
  if (t === 'system') t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.dataset.theme = t === 'dark' ? 'dark' : 'light';
})();
