// Public content for book-us.html. Uncomment an entry only when it's ready to share.
// Use local image paths. A missing logo switches the entire list back to names.
const bookUs = {
    // Keep the no-script link in book-us.html in sync if the form is replaced.
    contactFormUrl: "https://docs.google.com/forms/d/e/1FAIpQLSf2bGKJdF-wUodX1JYJK03Mz3jqXV3y00dCzvaSa7DmvIVVDg/viewform",
    contactSubject: {
        field: "entry.592004562",
        session: "Seminar / Demonstration / Interview / Podcast",
        sponsor: "Partnership Inquiry",
        project: "Collaboration On A Project",
    },
    videos: {
        short: "kBFHcHIi930",
        talk: "WMc-H7ca5r8",
    },

    spokenAndWorkedWith: [
        { name: "Microsoft (Design team and Inclusion Lab)", logo: "" },
        { name: "Kent State University", logo: "" },
        { name: "Northeastern University (Bioengineering capstone team)", logo: "" },
        { name: "Southern Connecticut State University", logo: "" },
        { name: "OpenAI (Codex Physical Builds)", logo: "" },
        { name: "AbleGamers", logo: "" },
        { name: "Assistive Technology Conference of New England", logo: "" },
        { name: "United Leukodystrophy Foundation (ULF) Conference, Family Story", logo: "" },
        { name: "Intermountain Health", logo: "" }, // [confirm event name]
        { name: "Michigan Assistive Technology Region 2 Network", logo: "" },
        { name: "Foundation to Fight H-ABC", logo: "" },
        { name: "American Printing House for the Blind (APH)", logo: "" },
        { name: "Precision Neuroscience (fireside chat)", logo: "" },
        // { name: "Tufts University", logo: "" },
    ],

    // Entries with the same year keep their order. Leave year null until confirmed.
    // Leave image and alt empty when there's no photo from that milestone.
    timeline: [
        {
            year: 2017, title: "Ben and his PlayStation",
            text: "Ben played games on his PlayStation with a controller in his hands. That spring, he also tried using his eyes to make choices on a screen.",
            image: "videos/book-us/2017-controller.jpg",
            alt: "Ben holding his PlayStation controller in February 2017.",
        },
        {
            year: 2022, before: true, title: "Looking for a way in",
            text: "Ben's condition left him with limited options. He wanted to pick his own shows, play games and tell us what was on his mind. Together we looked for ways he could do those things on his own.",
            image: "videos/book-us/2020-ben-at-home.jpg", alt: "Ben smiling in his wheelchair at home in September 2020.",
        },
        {
            year: 2022, title: "Two buttons",
            text: "Ben moved in with us. We set up two buttons, one on each side of his head, and some basic software. Ben could make a choice by turning his head.",
            image: "videos/book-us/2022-switches.jpg",
            alt: "Ben laughing as Ari adjusts the red and blue switches beside his head.",
        },
        {
            year: 2024, title: "Choosing his own shows",
            text: "We learned ChatGPT could write code. Within a week, Ben was using his two buttons to pick his own shows again.",
            image: "videos/book-us/2024-shows.jpg",
            alt: "Ben looking at his menu of shows with Anime highlighted.",
        },
        {
            year: 2024, title: "Starting NARBE House",
            text: "Ben showed us what he liked and what got in the way. We could ask AI to change the code and try his ideas together. We started NARBE House to share our story and what we build.",
            image: "videos/book-us/narbe-house-family.jpg", alt: "Ben, Nancy and Ari smiling together in front of the white double doors.",
        },
        {
            year: 2025, title: "In Ben's own words",
            text: "We built an on-screen keyboard together using AI. Ben could type with his two buttons, and when we added word suggestions, he could pick a whole word at once. He could send texts and write in his journal on his own computer.",
            image: "videos/book-us/2025-keyboard.jpg",
            alt: "Ari beside Ben as he tries an early version of the on-screen keyboard.",
        },
        {
            year: 2025, title: "The NARBE Foundation",
            text: "For Ben, the software was only part of the answer. He needed switches to use it. We started the NARBE Foundation to give away switch kits and keep our games and tools free.",
            image: "logos/narbe-foundation.png", alt: "NARBE Foundation logo, a purple house with a game controller, camera and monitor inside.",
        },
        {
            year: 2025, title: "Our conference breakout session",
            text: "We shared our story in a special breakout session at the Assistive Technology Conference of New England.",
            image: "videos/book-us/2025-conference.jpg",
            alt: "Ari presenting at the Assistive Technology Conference of New England with switches beside the screen.",
        },
        {
            year: 2026, title: "Free switch kits",
            text: "Through the NARBE Foundation, we put together free kits so other families could try using two switches like Ben's.",
            image: "videos/book-us/2026-switch-kits.jpg",
            alt: "Open NARBE Foundation kits with pairs of switches packed inside.",
        },
        {
            year: 2026, title: "Benny's Hub on the web",
            text: "We brought many of Ben's apps to BennysHub.com. With Benny's Hub Companion, people who use one or two switches can choose what to watch and control playback on supported streaming services.",
            image: "codex-physical-builds/images/hub-library.jpg",
            alt: "The streaming library in Benny's Hub with large movie choices and navigation buttons.",
        },
        {
            year: 2026, title: "Building games with future professionals",
            text: "Students at Southern Connecticut State University joined us to build games for Benny's Hub. We shared how we use AI to try out Ben's ideas, then play together to decide what to change. We expanded one student's Pickleball Rally into Robot Pickleball and featured it on SwitchedGames.org. With a single switch, players can aim a serve, chase down a return and keep a rally going.",
            image: "bennyshub/images/games/narbe-pickleball-2026-10.png", alt: "In Robot Pickleball, a serve target moves across the court as a robot waits on the other side of the net.",
        },
        {
            year: 2026, title: "Over 40 switch-accessible games",
            text: "Ben wanted to play games like the ones he loved on PlayStation. As AI got better at writing code, we could build games together that go beyond simple cause and effect. On SwitchedGames.org, you can design a mini golf course or play chess with a friend. In Robot Football, Ben calls the play, picks a receiver and throws the pass with two buttons.",
            image: "videos/book-us/2026-robot-football.jpg",
            alt: "Ben playing Robot Football with his head switches as the screen tells him it's his ball.",
        },
        {
            year: 2026, title: "Taking the Hub with him",
            text: "We worked with OpenAI's Codex Physical Builds team to bring Benny's Hub to a Raspberry Pi. Ben tried the portable setup with display glasses so he could still see the screen when he turned his head to press a switch.",
            image: "codex-physical-builds/images/Ben-Using-AR-in-Bed.jpg",
            alt: "Ben testing the portable Hub with display glasses and switches while Ari stands beside him.",
        },
        {
            year: 2026, title: "A new way to press a button",
            text: "Our family worked with Northeastern University's Bioengineering capstone team to develop a headband switch. When Ben presses his head against the band, a small vibration lets him know he clicked.",
            image: "videos/book-us/2026-headband.jpg",
            alt: "Ari helping Ben try on the red pressure-sensitive headband.",
        },
    ],

    // Up to three projects appear. A link and its label are optional.
    workingOn: [
        {
            title: "Benny's Hub Mobile",
            text: "We're fine-tuning the portable Hub with Ben as he tries the display glasses in his chair and in bed.",
            link: "codex-physical-builds/index.html", label: "See Ben's setup",
            icon: "glasses",
        },
        {
            title: "A pressure-sensitive headband switch",
            text: "We're continuing to develop the headband switch with Ben, building on our work with Northeastern University's Bioengineering capstone team.",
            icon: "switch",
        },
        {
            title: "New games on SwitchedGames.org",
            text: "Ben helps choose what we build next, and we share the games we make together for free on SwitchedGames.org.",
            link: "https://switchedgames.org/", label: "Try the games",
            icon: "gamepad",
        },
    ],

    featuredBy: [
        { name: "BBC", logo: "" },
        { name: "Global Genes", logo: "" },
        { name: "ChatGPT", logo: "" },
        { name: "TikTok for Good", logo: "" },
        { name: "Jen Hamilton", logo: "" },
        // { name: "Microsoft", logo: "" }, // After the article is published.
    ],
    sponsors: [],
};
