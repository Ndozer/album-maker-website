$(".album").turn();

$(document).keydown(function (event) {
    switch (event.keyCode) {
        case 37:
            $('.album').turn('previous');
            break;
        case 39:
            $('.album').turn('next');
            break;
        default:
            break;
    }
});

$('.add-photo').on('click', function (event) {
    if ($(event.target).is('input')) {
        return;
    }

    $(this).find('input[type="file"]').trigger('click');
});

$('.add-photo input[type="file"]').on('change', function (event) {
    const file = event.target.files[0];
    const $button = $(this).parent('.add-photo');

    if (!file) {
        return;
    }

    const reader = new FileReader();
    reader.onload = function (loadEvent) {
        $button.css({
            'background-image': `url(${loadEvent.target.result})`,
            'background-size': 'cover',
            'background-position': 'center',
            'border': 'none',
        });
        $button.find('span').hide();
    };

    reader.readAsDataURL(file);
});

const title = document.getElementById('title');
const endTitle = document.getElementById('end-title');
const frontCover = document.getElementById('front-cover');
const backCover = document.getElementById('back-cover');

function setCoverTitle(cover, value) {
    const heading = document.createElement('h1');
    heading.textContent = value;
    cover.replaceChildren(heading);
}

document.getElementById('edit-btn').addEventListener('click', function () {
    setCoverTitle(frontCover, title.value);
    setCoverTitle(backCover, endTitle.value);
});

document.getElementById('upgrade').addEventListener('click', function () {
    window.location.href = 'upgrade.html';
});

document.getElementById('login').addEventListener('click', function () {
    window.location.href = 'login.html';
});
