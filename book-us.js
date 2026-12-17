"use strict";

function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
}

function icon(name) {
    const box = element("div", "", "icon");
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const use = document.createElementNS(svg.namespaceURI, "use");
    svg.setAttribute("aria-hidden", "true");
    use.setAttribute("href", "#" + name);
    svg.append(use);
    box.append(svg);
    return box;
}

function names(id, entries) {
    if (!entries.length) return;
    const section = document.getElementById(id);
    const list = section.querySelector("ul");
    const labels = entries.map(entry => element("li", entry.name));
    list.append(...labels);
    section.hidden = false;
    if (!entries.every(entry => entry.logo?.trim())) return;

    // Leave the names in place until every image succeeds, even on a slow connection.
    const logos = entries.map(entry => {
        const image = new Image();
        image.alt = entry.name;
        image.src = entry.logo;
        return image;
    });
    Promise.all(logos.map(image => image.decode())).then(() => {
        logos.forEach((image, i) => labels[i].replaceChildren(image));
    }).catch(() => { /* Keep the whole list as text. */ });
}

function story(entries) {
    const list = document.querySelector(".timeline");
    const viewer = document.getElementById("viewer");
    viewer.querySelector("button").addEventListener("click", () => viewer.close());
    const dated = entries.filter(item => Number.isInteger(item.year))
        .sort((a, b) => a.year - b.year || Number(!!b.before) - Number(!!a.before));
    if (!dated.length) return;
    for (const item of dated) {
        const row = element("li");
        const copy = element("div");
        const heading = element("h3", (item.before ? "Before " : "") + item.year);
        if (item.title) heading.append(element("span", " · " + item.title));
        copy.append(heading, element("p", item.text));
        row.append(copy);
        if (item.image) {
            const link = element("a", "", "shot");
            link.href = item.image;
            link.setAttribute("aria-label", "Enlarge image. " + item.alt);
            const image = new Image();
            image.loading = "lazy";
            image.alt = item.alt;
            image.addEventListener("error", () => link.remove());
            image.src = item.image;
            link.append(image);
            row.append(link);
            if (viewer.showModal) link.addEventListener("click", event => {
                if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                const enlarged = viewer.querySelector("img");
                enlarged.src = image.src;
                enlarged.alt = image.alt;
                document.getElementById("viewer-title").textContent = heading.textContent;
                viewer.addEventListener("close", () => link.focus({ preventScroll: true }), { once: true });
                viewer.showModal();
            });
        }
        list.append(row);
    }
    document.getElementById("story").hidden = false;
    document.getElementById("story-link").hidden = false;
}

function projects(items) {
    const section = document.getElementById("working");
    for (const item of items.slice(0, 3)) {
        const card = element("article", "", "glass-card");
        card.append(icon(item.icon || "code"), element("h3", item.title), element("p", item.text));
        if (item.link && /^(https:\/\/|[\w-]+\/)/.test(item.link)) {
            const link = element("a", item.label || item.title);
            link.href = item.link;
            card.append(link);
        }
        section.querySelector(".cards").append(card);
    }
    section.hidden = !items.length;
}

// Keep YouTube inside its own frames. Only accept updates from the actual player.
function videos(ids) {
    const host = "https://www.youtube-nocookie.com";
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const button = document.getElementById("video-toggle");
    for (const [key, id] of Object.entries(ids)) {
        if (!/^[\w-]{11}$/.test(id)) continue;
        const short = key === "short";
        const link = document.getElementById(key + "-link");
        link.href = "https://www.youtube.com/" + (short ? "shorts/" : "watch?v=") + id;
        link.hidden = false;
        if (location.protocol === "file:") continue; // Embedded players need an HTTP referrer.

        const url = new URL("/embed/" + id, host);
        url.search = new URLSearchParams({
            controls: 1, playsinline: 1, cc_load_policy: 1, cc_lang_pref: "en", rel: 0,
            enablejsapi: 1, origin: location.origin,
        });
        const frame = element("iframe");
        frame.title = short ? "How our family builds with AI" : "Our full Assistive Technology Conference of New England talk";
        frame.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
        frame.referrerPolicy = "strict-origin-when-cross-origin";
        if (short) {
            url.searchParams.set("autoplay", motion.matches ? "0" : "1");
            url.searchParams.set("mute", "1");
            url.searchParams.set("loop", "1");
            url.searchParams.set("playlist", id);
        } else {
            frame.loading = "lazy";
        }

        const post = message => frame.contentWindow.postMessage(JSON.stringify(message), host);
        const command = (func, ...args) => post({ event: "command", func, args });
        let playing = false;
        frame.addEventListener("load", () => post({ event: "listening" }));
        window.addEventListener("message", event => {
            if (event.origin !== host || event.source !== frame.contentWindow) return;
            let data;
            try { data = JSON.parse(event.data); } catch { return; }
            if (data?.event === "onReady" || data?.event === "initialDelivery") {
                frame.classList.add("ready");
                command("addEventListener", "onError");
                if (short) {
                    button.hidden = false;
                    command("addEventListener", "onStateChange");
                }
            }
            if (data?.event === "onError") {
                frame.remove();
                if (short) button.hidden = true;
                return;
            }
            if (!short) return;
            const state = data?.event === "onStateChange" ? data.info : data?.info?.playerState;
            if (typeof state === "number") {
                playing = state === 1 || state === 3;
                button.textContent = playing ? "Pause video" : "Play video";
            }
        });
        if (short) {
            button.addEventListener("click", () => command(playing ? "pauseVideo" : "playVideo"));
            motion.addEventListener("change", () => {
                if (motion.matches) command("pauseVideo");
            });
        }
        frame.src = url.href;
        document.getElementById(key).append(frame);
    }
}

// The plain HTML link also works when scripts are unavailable.
function contactLinks(url, subjects) {
    if (!/^https:\/\/docs\.google\.com\/forms\/d\/e\/[\w-]+\/viewform$/.test(url)) return;
    for (const link of document.querySelectorAll("a[data-contact]")) {
        const form = new URL(url);
        const subject = subjects?.[link.dataset.contact];
        if (subject && subjects.field) {
            form.searchParams.set("usp", "pp_url");
            form.searchParams.set(subjects.field, subject);
        }
        link.href = form.href;
        link.rel = "noreferrer";
    }
}

if (typeof bookUs !== "undefined") {
    names("spoken", bookUs.spokenAndWorkedWith);
    names("featured", bookUs.featuredBy);
    names("sponsors", bookUs.sponsors);
    document.querySelector(".credits").hidden = !bookUs.featuredBy.length && !bookUs.spokenAndWorkedWith.length;
    story(bookUs.timeline);
    projects(bookUs.workingOn);
    contactLinks(bookUs.contactFormUrl, bookUs.contactSubject);
    videos(bookUs.videos);
}
