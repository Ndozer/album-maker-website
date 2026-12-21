import { $, api, session } from './site.js';

const book = $('#book');
const stage = $('#book-stage');
const save = $('#save');
const status = $('#studio-status');
const picker = $('#photo-input');
const fields = ['title', 'subtitle', 'ending'];
const last = 11;
const preview = document.body.hasAttribute('data-static-preview');
let albumId = preview ? null : new URLSearchParams(location.search).get('id');
let album = { title: $('#title').value, subtitle: '', ending: '', style: 'classic', photos: Array(20).fill(null) };
let page = 0;
let revision = 0;
let savedRevision = 0;
let animating = false;
let pickedSlot;

function dirty() {
    revision++;
    status.textContent = 'Unsaved changes';
}

function element(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function slot(index) {
    const photo = album.photos[index];
    const frame = element('div', 'photo-frame');
    const choose = element('button', 'photo-slot');
    choose.type = 'button';
    choose.setAttribute('aria-label', (photo ? 'Replace' : 'Add') + ' photo ' + (index + 1));
    choose.addEventListener('click', () => {
        pickedSlot = index;
        picker.click();
    });
    if (photo) {
        const img = element('img', 'snapshot');
        img.src = photo.image;
        img.alt = '';
        choose.append(img);
    } else {
        choose.append(element('span', 'plus', '+'), element('span', '', 'Add photo'));
    }
    frame.append(choose);
    if (photo) {
        const caption = element('input', 'caption');
        caption.maxLength = 100;
        caption.placeholder = 'Add a caption';
        caption.setAttribute('aria-label', 'Caption for photo ' + (index + 1));
        caption.value = photo.caption;
        caption.addEventListener('input', () => {
            photo.caption = caption.value;
            dirty();
        });
        const remove = element('button', 'remove-photo', '×');
        remove.type = 'button';
        remove.setAttribute('aria-label', 'Remove photo ' + (index + 1));
        remove.addEventListener('click', () => {
            album.photos[index] = null;
            dirty();
            render();
            book.querySelectorAll('.photo-slot')[index % 2]?.focus();
        });
        frame.append(caption, remove);
    }
    return frame;
}

function render() {
    book.dataset.style = album.style;
    book.replaceChildren();
    if (page === 0 || page === last) {
        const cover = element('div', 'book-cover');
        const inner = element('div', 'cover-inner');
        const camera = element('span', 'camera-icon cover-mark');
        camera.setAttribute('aria-hidden', 'true');
        inner.append(camera);
        if (page === 0) {
            inner.append(element('h2', 'cover-title', album.title.trim() || 'Untitled album'));
            if (album.subtitle) inner.append(element('p', 'cover-subtitle', album.subtitle));
        } else {
            inner.append(element('h2', 'cover-title', album.ending.trim() || 'Until next time'));
        }
        cover.append(inner);
        book.append(cover);
    } else {
        const sheet = element('div', 'sheet');
        sheet.append(slot((page - 1) * 2), slot((page - 1) * 2 + 1));
        book.append(sheet);
    }
    $('#prev').disabled = page === 0;
    $('#next').disabled = page === last;
    $('#page-label').textContent = page === 0 ? 'Front cover' : page === last ? 'Back cover' : 'Page ' + page + ' of 10';
    for (const [index, button] of [...$('#page-jump').children].entries()) {
        if (page === index) button.setAttribute('aria-current', 'page');
        else button.removeAttribute('aria-current');
    }
}

function flip(nextPage) {
    if (nextPage < 0 || nextPage > last || nextPage === page || animating) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || !stage.animate) {
        page = nextPage;
        render();
        return;
    }
    animating = true;
    const direction = nextPage > page ? -1 : 1;
    const previous = book.cloneNode(true);
    previous.removeAttribute('id');
    previous.classList.add('turning-page');
    previous.inert = true;
    previous.setAttribute('aria-hidden', 'true');
    stage.append(previous);
    page = nextPage;
    render();
    const animation = previous.animate([
        { transform: 'rotateY(0deg)', opacity: 1 },
        { transform: 'rotateY(' + (direction * 65) + 'deg)', opacity: 0.8, offset: 0.65 },
        { transform: 'rotateY(' + (direction * 100) + 'deg)', opacity: 0 },
    ], { duration: 420, easing: 'cubic-bezier(.2,.65,.3,1)' });
    animation.finished.catch(() => {}).finally(() => {
        previous.remove();
        animating = false;
    });
}

async function preparePhoto(file) {
    if (!file.type.startsWith('image/') || file.size > 25 * 1024 * 1024) {
        throw new Error('Choose an image up to 25 MB.');
    }
    const bitmap = await createImageBitmap(file);
    try {
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, 1100 / Math.max(bitmap.width, bitmap.height));
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        for (const quality of [0.84, 0.65, 0.45, 0.25]) {
            const image = canvas.toDataURL('image/jpeg', quality);
            if (image.length <= 420000) return image;
        }
        throw new Error('This photo is too large. Try a smaller copy.');
    } finally {
        bitmap.close();
    }
}

picker.addEventListener('change', async () => {
    const file = picker.files[0];
    const index = pickedSlot;
    picker.value = '';
    if (!file) return;
    try {
        const image = await preparePhoto(file);
        album.photos[index] = { image, caption: album.photos[index]?.caption || '' };
        dirty();
        if (page === Math.floor(index / 2) + 1) render();
    } catch (error) {
        status.textContent = error.message || 'Could not open this photo.';
    }
});

for (const field of fields) {
    $('#' + field).addEventListener('input', event => {
        album[field] = event.target.value;
        dirty();
        if (page === 0 || page === last) render();
    });
}
for (const radio of document.querySelectorAll('[name="style"]')) {
    radio.addEventListener('change', () => {
        album.style = radio.value;
        dirty();
        book.dataset.style = album.style;
    });
}
for (let index = 0; index <= last; index++) {
    const button = element('button', 'jump', index === 0 ? 'F' : index === last ? 'B' : String(index));
    button.type = 'button';
    button.setAttribute('aria-label', index === 0 ? 'Front cover' : index === last ? 'Back cover' : 'Page ' + index);
    button.addEventListener('click', () => flip(index));
    $('#page-jump').append(button);
}
$('#prev').addEventListener('click', () => flip(page - 1));
$('#next').addEventListener('click', () => flip(page + 1));
document.addEventListener('keydown', event => {
    if (event.target.closest('input, textarea, [contenteditable]') || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        flip(page + (event.key === 'ArrowLeft' ? -1 : 1));
    }
});
let swipe;
stage.addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch' && !event.target.closest('input')) swipe = { x: event.clientX, y: event.clientY };
});
stage.addEventListener('pointercancel', () => { swipe = undefined; });
stage.addEventListener('pointerup', event => {
    if (!swipe) return;
    const x = event.clientX - swipe.x;
    const y = event.clientY - swipe.y;
    swipe = undefined;
    if (Math.abs(x) > 45 && Math.abs(x) > Math.abs(y) * 1.4) {
        stage.addEventListener('click', click => {
            click.preventDefault();
            click.stopPropagation();
        }, { capture: true, once: true, signal: AbortSignal.timeout(350) });
        flip(page + (x < 0 ? 1 : -1));
    }
});

save.addEventListener('click', async () => {
    if (!album.title.trim()) {
        status.textContent = 'Enter an album title before saving.';
        $('#title').focus();
        return;
    }
    save.disabled = true;
    status.textContent = 'Saving…';
    try {
        const { user } = await session();
        if (!user) {
            status.textContent = 'Sign in, then return here and choose Save album again.';
            $('#save-signin').hidden = false;
            return;
        }
        $('#save-signin').hidden = true;
        const snapshot = revision;
        const result = await api(albumId ? 'albums/' + albumId : 'albums', albumId ? 'PUT' : 'POST', album);
        albumId = result.id;
        album.updated = result.updated;
        savedRevision = snapshot;
        history.replaceState(null, '', '/album.html?id=' + encodeURIComponent(albumId));
        status.textContent = revision === snapshot ? 'Saved to your Memory Bank.' : 'You have newer unsaved changes.';
    } catch (error) {
        status.textContent = error.message;
    } finally {
        save.disabled = false;
    }
});
window.addEventListener('beforeunload', event => {
    if (revision !== savedRevision) {
        event.preventDefault();
        event.returnValue = true;
    }
});

async function init() {
    await session();
    if (albumId) {
        if (!/^[a-f0-9-]{36}$/.test(albumId)) throw new Error('Album unavailable.');
        album = await api('albums/' + albumId);
        for (const field of fields) $('#' + field).value = album[field];
        document.querySelector('[name="style"][value="' + album.style + '"]').checked = true;
    }
    render();
    save.disabled = false;
}

render();
if (!preview) {
    if (albumId) $('#book-stage').inert = true;
    init().catch(error => {
        status.textContent = error.message;
        if (!albumId) save.disabled = false;
        if (error.status === 401) $('#save-signin').hidden = false;
    }).finally(() => { $('#book-stage').inert = false; });
}
