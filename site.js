export const $ = selector => document.querySelector(selector);

export async function api(path, method = 'GET', body) {
    const response = await fetch('/api/' + path, {
        method,
        ...(body !== undefined && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
    const data = await response.json();
    if (!response.ok) {
        const error = new Error(data.error);
        error.status = response.status;
        throw error;
    }
    return data;
}

export async function session() {
    const result = await api('session');
    const link = $('#account-link');
    link.textContent = result.user ? 'My account' : 'Sign in';
    link.href = result.user ? '/memory-bank.html' : '/login.html';
    return result;
}

for (const link of document.querySelectorAll('.site-header nav a')) {
    if (link.pathname === location.pathname || (location.pathname === '/' && link.pathname === '/album.html')) {
        link.setAttribute('aria-current', 'page');
    }
}
if (!document.body.hasAttribute('data-static-preview') && location.pathname === '/upgrade.html') {
    session().catch(() => {});
}
