'use strict';
const form = document.getElementById('loginForm');
const error = document.getElementById('loginError');
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  error.textContent = '';
  try {
    const res = await fetch('/login', { method: 'POST', body: new URLSearchParams(new FormData(form)) });
    if (res.ok) { location.reload(); return; }
    const data = await res.json().catch(() => ({}));
    error.textContent = data.error || 'Sign in failed';
  } catch {
    error.textContent = 'Can\'t reach slipstream. Is it still running?';
  }
  form.password.select();
});
