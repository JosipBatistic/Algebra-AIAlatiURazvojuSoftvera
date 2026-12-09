// Shared script, loaded on every page after jQuery.

/* ---------- Clock (plain JavaScript) ---------- */

function formatTime(date) {
    return date.toLocaleTimeString("en-GB", { hour12: false });
}

function updateClock() {
    const clock = document.getElementById("clock");

    // Only the home page has a clock
    if (!clock) {
        return;
    }

    clock.textContent = formatTime(new Date());
}

/* ---------- jQuery features ---------- */

// Users who asked their system for less motion get no automatic animation
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Paths are relative to Main.html, the only page with a slideshow
const SLIDES = [
    { src: "images/slide1.jpg", alt: "Front view of the tanker model", caption: "TODO: caption for picture 1" },
    { src: "images/slide2.jpg", alt: "Top view of the tank layout", caption: "TODO: caption for picture 2" },
    { src: "images/slide3.jpg", alt: "View from the bridge", caption: "TODO: caption for picture 3" }
];
const SLIDE_INTERVAL = 5000;
const FADE_TIME = 300;

// jQuery feature 1: slideshow with fading pictures (a second timer besides the clock)
function initSlideshow() {
    const $image = $("#gallery-image");
    const $caption = $("#gallery-caption");

    if ($image.length === 0 || SLIDES.length < 2) {
        return;
    }

    let current = 0;
    let busy = false;
    let timerId = null;

    function describe(index) {
        return `${SLIDES[index].caption} (${index + 1} / ${SLIDES.length})`;
    }

    function showSlide(index) {
        if (busy) {
            return; // a transition is already running
        }

        busy = true;
        current = (index + SLIDES.length) % SLIDES.length;
        const slide = SLIDES[current];

        // fadeTo changes only the opacity, so the page layout never jumps
        $image.fadeTo(FADE_TIME, 0, function () {
            // The handler is attached BEFORE src is set, otherwise a cached
            // picture could finish loading before anybody is listening
            $image
                .one("load error", () => $image.fadeTo(FADE_TIME, 1, () => { busy = false; }))
                .attr({ src: slide.src, alt: slide.alt });

            $caption.text(describe(current));
        });
    }

    function startTimer() {
        stopTimer();

        if (!reducedMotion) {
            timerId = setInterval(() => showSlide(current + 1), SLIDE_INTERVAL);
        }
    }

    function stopTimer() {
        clearInterval(timerId);
    }

    // The first picture is set directly, without a transition
    $image.attr({ src: SLIDES[0].src, alt: SLIDES[0].alt });
    $caption.text(describe(0));

    $("#slide-next").on("click", () => { showSlide(current + 1); startTimer(); });
    $("#slide-prev").on("click", () => { showSlide(current - 1); startTimer(); });

    // The slideshow pauses while the mouse is over it or a button has focus
    $("#gallery")
        .on("mouseenter focusin", stopTimer)
        .on("mouseleave focusout", startTimer);

    $(document).on("keydown", event => {
        if ($(event.target).is("input, select, textarea")) {
            return;
        }
        if (event.key === "ArrowRight") {
            showSlide(current + 1);
            startTimer();
        } else if (event.key === "ArrowLeft") {
            showSlide(current - 1);
            startTimer();
        }
    });

    startTimer();
}

// jQuery feature 2: accordion that slides open and closed
function initAccordion() {
    $(".accordion-toggle").on("click", function () {
        const $toggle = $(this);
        const $panel = $("#" + $toggle.attr("aria-controls"));
        const opening = $toggle.attr("aria-expanded") !== "true";

        $toggle.attr("aria-expanded", String(opening));
        $panel.stop(true, true).slideToggle(reducedMotion ? 0 : 250);
    });
}

// jQuery feature 3: smooth scrolling for anchor links
function headerOffset() {
    const $header = $("header");

    // The header is sticky on wide screens only (it is static on mobile)
    return $header.css("position") === "sticky" ? $header.outerHeight() + 16 : 16;
}

function initSmoothScroll() {
    $('a[href^="#"]').on("click", function (event) {
        const hash = this.hash;
        const $target = hash.length > 1 ? $(hash) : $();

        if ($target.length === 0) {
            return;
        }

        event.preventDefault();
        history.replaceState(null, "", hash); // the address bar still shows the section

        $("html, body")
            .stop(true)
            .animate({ scrollTop: $target.offset().top - headerOffset() }, reducedMotion ? 0 : 400);
    });
}

// jQuery feature 4 is in planner.js and crew.js: messages fade in (see setMessage)

$(function () {
    updateClock();
    setInterval(updateClock, 1000);

    initSlideshow();
    initAccordion();
    initSmoothScroll();
});