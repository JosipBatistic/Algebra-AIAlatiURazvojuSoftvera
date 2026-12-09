import { CrewMember, ValidationError } from "./models.js";
import { readStored, writeStored } from "./storage.js";

const CREW_KEY = "aframax-loading-planner.crew";
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
const MIN_PASSWORD_LENGTH = 6;

const DEPARTMENT_LABELS = { deck: "Deck", engine: "Engine", catering: "Catering" };

let crew = [];
const view = { department: "all", sort: "name" };

const crewForm = document.getElementById("crew-form");
const crewMessage = document.getElementById("crew-message");
const crewList = document.getElementById("crew-list");
const crewCount = document.getElementById("crew-count");
const memberIdInput = document.getElementById("member-id");
const rankSelect = document.getElementById("member-rank");

// Rank data is read from the <select>, so the list exists in one place only.
// The position of an option is its seniority order.
const rankInfo = new Map(
    [...rankSelect.querySelectorAll("option[data-dept]")].map((option, index) => [
        option.value,
        { label: option.textContent.trim(), department: option.dataset.dept, order: index }
    ])
);

/* ---------- Helpers ---------- */

function setMessage(element, text, type = "") {
    const changed = element.textContent !== text;

    element.classList.remove("error", "success");

    if (type) {
        element.classList.add(type);
    }

    // jQuery: new text fades in. fadeTo changes only the opacity, so nothing jumps.
    // Unchanged text is left alone, otherwise the status line would flicker on every redraw.
    if (changed) {
        $(element).stop(true).css("opacity", 0).text(text).fadeTo(250, 1);
    }
}

function rankOrder(member) {
    return rankInfo.get(member.rank)?.order ?? Number.MAX_SAFE_INTEGER;
}

const sorters = {
    name: (a, b) => a.name.localeCompare(b.name),
    experience: (a, b) => b.experience - a.experience || a.name.localeCompare(b.name),
    rank: (a, b) => rankOrder(a) - rankOrder(b) || a.name.localeCompare(b.name)
};

function getVisibleCrew() {
    // filter() returns a new array, so sort() never reorders the original list
    return crew
        .filter(member => view.department === "all" || member.department === view.department)
        .sort(sorters[view.sort]);
}

/* ---------- Storage (saved automatically) ---------- */

// The write comes first; the in-memory list changes only if it succeeded
function persist(newList) {
    writeStored(CREW_KEY, newList);
    crew = newList;
}

// Returns a warning text if something could not be restored, otherwise an empty string
function loadCrew() {
    let stored;

    try {
        stored = readStored(CREW_KEY);
    } catch (error) {
        console.error(error);
        return "The saved crew list could not be read.";
    }

    let skipped = 0;

    stored.forEach(data => {
        try {
            crew.push(new CrewMember(data)); // goes through the validation again
        } catch (error) {
            skipped += 1;
            console.warn(error);
        }
    });

    return skipped > 0 ? `${skipped} saved crew member(s) could not be restored and were skipped.` : "";
}

/* ---------- Rendering ---------- */

function createCrewItem(member) {
    const item = document.createElement("li");

    const info = document.createElement("span");
    const name = document.createElement("strong");
    name.textContent = member.name;

    const label = rankInfo.get(member.rank)?.label ?? member.rank;
    info.append(
        name,
        ` – ${label} (${DEPARTMENT_LABELS[member.department]}), ${member.age} y, ${member.experience} y at sea`
    );

    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Remove";
    remove.dataset.memberId = member.id;
    remove.setAttribute("aria-label", `Remove ${member.name} from the crew list`);

    item.append(info, remove);
    return item;
}

function renderCrewList() {
    const visible = getVisibleCrew();
    crewList.innerHTML = "";

    if (visible.length === 0 && crew.length > 0) {
        const item = document.createElement("li");
        item.textContent = "No crew members match the current filter.";
        crewList.appendChild(item);
    } else {
        visible.forEach(member => crewList.appendChild(createCrewItem(member)));
    }

    crewCount.textContent = crew.length > 0 ? `Showing ${visible.length} of ${crew.length} crew members` : "";
}

/* ---------- Form ---------- */

function validatePassword(password, repeat) {
    // The password is only checked, never stored
    if (password.length < MIN_PASSWORD_LENGTH) {
        throw new ValidationError(
            "member-password",
            `Password must have at least ${MIN_PASSWORD_LENGTH} characters.`
        );
    }
    if (!/\d/.test(password)) {
        throw new ValidationError("member-password", "Password must contain at least one digit.");
    }
    if (password !== repeat) {
        throw new ValidationError("member-password-repeat", "The two passwords do not match.");
    }
}

function validatePhoto(file) {
    // The photo is optional. With no file chosen, FormData still gives an empty File object.
    if (!file || file.size === 0) {
        return;
    }
    if (!PHOTO_TYPES.includes(file.type)) {
        throw new ValidationError("member-photo", "The photo must be a JPEG, PNG or WebP image.");
    }
    if (file.size > MAX_PHOTO_BYTES) {
        throw new ValidationError("member-photo", "The photo must be smaller than 2 MB.");
    }
}

function clearInvalid() {
    crewForm.querySelectorAll(".invalid").forEach(element => element.classList.remove("invalid"));
}

function handleSubmit(event) {
    event.preventDefault();
    clearInvalid();
    const data = new FormData(crewForm);

    try {
        const rank = data.get("memberRank");
        const rawExperience = String(data.get("memberExperience")).trim();
        const photo = data.get("memberPhoto");

        // An empty field must not become 0, so it is turned into NaN, which fails validation
        const member = new CrewMember({
            id: Number(data.get("memberId")),
            name: data.get("memberName"),
            birth: data.get("memberBirth"),
            experience: rawExperience === "" ? NaN : Number(rawExperience),
            rank,
            department: rankInfo.get(rank)?.department,
            photoName: photo && photo.size > 0 ? photo.name : ""
        });

        validatePassword(data.get("memberPassword"), data.get("memberPasswordRepeat"));
        validatePhoto(photo);

        if (!data.has("memberTerms")) {
            throw new ValidationError("member-terms", "Confirm that the data is correct.");
        }

        persist([...crew, member]);

        crewForm.reset();
        memberIdInput.value = Date.now(); // reset() cleared the hidden field
        renderCrewList();
        setMessage(crewMessage, `${member.name} was added to the crew list.`, "success");
    } catch (error) {
        if (error instanceof ValidationError) {
            setMessage(crewMessage, error.message, "error");

            const field = document.getElementById(error.field);
            field?.classList.add("invalid");
            field?.focus();
        } else {
            // The only other possible failure is writing to localStorage
            setMessage(
                crewMessage,
                "The crew member could not be saved. Browser storage may be full or disabled.",
                "error"
            );
            console.error(error);
        }
    }
}

function handleListClick(event) {
    const button = event.target.closest("button");

    if (!button) {
        return;
    }

    const member = crew.find(m => m.id === Number(button.dataset.memberId));

    if (!member || !confirm(`Remove ${member.name} from the crew list?`)) {
        return;
    }

    try {
        persist(crew.filter(m => m !== member));
        renderCrewList();
        setMessage(crewMessage, `${member.name} was removed.`, "success");
    } catch (error) {
        setMessage(crewMessage, "The crew member could not be removed. Browser storage may be disabled.", "error");
        console.error(error);
    }
}

/* ---------- Events ---------- */

function setupEvents() {
    crewForm.addEventListener("submit", handleSubmit);

    // The red mark disappears as soon as the user starts correcting the field
    crewForm.addEventListener("input", event => event.target.classList.remove("invalid"));

    document.getElementById("crew-filter").addEventListener("change", event => {
        view.department = event.target.value;
        renderCrewList();
    });

    document.getElementById("crew-sort").addEventListener("change", event => {
        view.sort = event.target.value;
        renderCrewList();
    });

    crewList.addEventListener("click", handleListClick);
}

function init() {
    memberIdInput.value = Date.now(); // the hidden field carries the id of the next member

    const warning = loadCrew();

    setupEvents();
    renderCrewList();

    if (warning) {
        setMessage(crewMessage, warning, "error");
    }
}

init();