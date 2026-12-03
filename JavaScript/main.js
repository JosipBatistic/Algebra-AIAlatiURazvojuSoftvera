// Shared script, loaded on every page.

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

updateClock();
setInterval(updateClock, 1000);