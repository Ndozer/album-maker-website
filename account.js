import { $, api, session } from './site.js';

const status = $('#status');
const auth = $('#auth-form');

async function run(button, output, action) {
    button.disabled = true;
    output.textContent = '';
    try {
        await action();
    } catch (error) {
        output.textContent = error.message;
    } finally {
        button.disabled = false;
    }
}

function formAction(form, output, action) {
    form.addEventListener('submit', event => {
        event.preventDefault();
        const body = Object.fromEntries(new FormData(form));
        run(form.querySelector('button[type="submit"]'), output, () => action(body));
    });
}

async function setupAuth() {
    const google = $('#google');
    const hint = new URLSearchParams(location.search).get('google');
    if (hint) {
        status.textContent = hint === 'existing' ? 'An account already uses that email. Sign in with its password.'
            : 'Google sign-in could not finish. Please try again.';
    }
    formAction(auth, status, async body => {
        await api(auth.dataset.mode, 'POST', body);
        location.assign('/memory-bank.html');
    });
    $('#show-password').addEventListener('change', ({ target }) => {
        $('#password').type = target.checked ? 'text' : 'password';
    });
    auth.querySelector('button').disabled = false;
    google.addEventListener('click', () => run(google, status, async () => {
        location.assign((await api('google', 'POST')).url);
    }));
    const state = await session();
    if (state.user) location.replace('/memory-bank.html');
    google.disabled = !state.google;
    $('#google-note').hidden = state.google;
}

async function setupBank() {
    const { user } = await session();
    $('#signed-out').hidden = Boolean(user);
    if (!user) return;
    $('#bank').hidden = false;
    $('#account-email').textContent = user.email + (user.google ? ' · Google account' : '');
    const accountStatus = $('#account-status');
    const profile = $('#profile-form');
    profile.elements.name.value = user.name;
    formAction(profile, accountStatus, async body => {
        await api('profile', 'PUT', body);
        accountStatus.textContent = 'Display name updated.';
    });
    const password = $('#password-form');
    password.hidden = !user.hasPassword;
    formAction(password, accountStatus, async body => {
        await api('password', 'PUT', body);
        password.reset();
        accountStatus.textContent = 'Password updated. Other sessions were signed out.';
    });
    const logout = $('#logout');
    logout.addEventListener('click', () => run(logout, accountStatus, async () => {
        await api('logout', 'POST');
        location.assign('/login.html');
    }));

    const { albums } = await api('albums');
    const list = $('#album-list');
    const empty = $('#empty');
    const dialog = $('#delete-dialog');
    let selected;
    const labels = { classic: 'Classic', digicam: 'Digi cam', photobooth: 'Photobooth', polaroid: 'Polaroid' };
    const refreshEmpty = () => { empty.hidden = list.children.length > 0; };
    for (const album of albums) {
        const card = document.createElement('article');
        card.className = 'panel album-card';
        const link = document.createElement('a');
        link.className = 'mini-cover';
        link.dataset.style = album.style;
        link.href = '/album.html?id=' + encodeURIComponent(album.id);
        const title = document.createElement('h2');
        title.textContent = album.title;
        link.append(title);
        const detail = document.createElement('p');
        detail.textContent = labels[album.style] + ' · ' + album.photoCount + ' photos';
        const remove = document.createElement('button');
        remove.className = 'button quiet';
        remove.textContent = 'Delete';
        remove.setAttribute('aria-label', 'Delete ' + album.title);
        remove.addEventListener('click', () => {
            selected = { album, card, remove };
            dialog.returnValue = 'cancel';
            dialog.showModal();
        });
        card.append(link, detail, remove);
        list.append(card);
    }
    dialog.addEventListener('close', () => {
        if (dialog.returnValue !== 'delete' || !selected) return;
        const { album, card, remove } = selected;
        run(remove, status, async () => {
            await api('albums/' + album.id, 'DELETE');
            card.remove();
            refreshEmpty();
            status.textContent = 'Album deleted.';
        });
    });
    refreshEmpty();
}

(auth ? setupAuth() : setupBank()).catch(error => { status.textContent = error.message; });
