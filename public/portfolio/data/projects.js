// Single source of content for the portfolio.
// Edit this file, then run `node build.js` from public/portfolio/ to regenerate
// the static markup inside index.html. Do not hand-edit the generated
// sections of index.html: they will be overwritten on the next build.
//
// Writing rule: no em dashes in any copy on this site.

// Root-absolute so paths resolve under the /portfolio and /munzir rewrites.
const MEDIA = "/portfolio/media/";
const POSTER = MEDIA + "posters/";

// Media helpers. The first item in a case study's `media` list is what
// plays on the big screen when the page loads; every item shows in the
// thumbnail row underneath and can be clicked to swap onto the big screen.
// `sound: true` adds a sound button, for films with an audio track.
const video = (file, alt, { poster, sound } = {}) => ({
  type: "video",
  src: MEDIA + file,
  poster: POSTER + (poster || file.replace(/\.[^.]+$/, "") + ".jpg"),
  alt,
  sound,
});
const image = (file, alt) => ({ type: "image", src: MEDIA + file, alt });

// Phunky Fungi collection: file name in media/phunky/ (and media/phunky/thumbs/)
// and the mushroom's name, in the order of media/phunky-fungi.mp4.
const phunky = [
  ["dark-wizard", "Dark Wizard"],
  ["lava-golem", "Lava Golem"],
  ["hive-mind", "Hive Mind"],
  ["prismatic-shroom", "Prismatic Shroom"],
  ["televised-shroom", "Televised Shroom"],
  ["drippy-phunky-sunsex", "Drippy Phunky SunSex"],
  ["stormy", "Stormy"],
  ["jelly", "Jelly"],
  ["fly-phoenix", "Fly Phoenix"],
  ["elf-home", "Elf Home"],
  ["rock-golem", "Rock Golem"],
  ["orange-pop", "Orange Pop"],
  ["sunsex-zoid", "SunSex Zoid"],
  ["biohazard", "Biohazard"],
  ["prehistoric-lover", "Prehistoric Lover"],
  ["aqua", "Aqua"],
  ["alpha-bot", "Alpha Bot"],
  ["beta-bot", "Beta Bot"],
  ["big-smoke", "Big Smoke"],
  ["bit-miner", "Bit Miner"],
  ["box-mush", "Box Mush"],
  ["cloud9", "Cloud9"],
  ["daddy-longlegz", "Daddy Longlegz"],
  ["detestable-sunsex", "Detestable SunSex"],
  ["diamond-hands", "Diamond Hands"],
  ["extra-shroomestrial", "Extra Shroomestrial"],
  ["f3rgy-drip", "F3rgy Drip"],
  ["flowercheyeld", "Flowercheyeld"],
  ["galactic-shroom", "Galactic Shroom"],
  ["ghastly", "Ghastly"],
  ["golden-idol", "Golden Idol"],
  ["hieroglyphic-shroom", "Hieroglyphic Shroom"],
  ["jester", "Jester"],
  ["jug-head", "Jug Head"],
  ["juice", "Juice"],
  ["mad-mycologist", "Mad Mycologist"],
  ["olympia", "Olympia"],
  ["pepper", "Pepper"],
  ["phunky-sunsex", "Phunky SunSex"],
  ["pixel-fungi", "Pixel Fungi"],
  ["pixel-sunsex", "Pixel SunSex"],
  ["player1", "Player1"],
  ["player2", "Player2"],
  ["poke", "Poke"],
  ["pop", "Pop"],
  ["prehistoric-shroom", "Prehistoric Shroom"],
  ["puffer-girl", "Puffer Girl"],
  ["rara", "RaRa"],
  ["salt", "Salt"],
  ["science-experiment", "Science Experiment"],
  ["scribble", "Scribble"],
  ["slime-golem", "Slime Golem"],
  ["steezy-drip", "Steezy Drip"],
  ["sunsex-crystal", "SunSex Crystal"],
  ["syrup", "Syrup"],
  ["transmorphic-shroom", "Transmorphic Shroom"],
  ["vr-gamer", "VR Gamer"],
  ["waxxy", "Waxxy"],
  ["wood-grain", "Wood Grain"],
  ["zaza-jr", "ZaZa Jr"],
].map(([file, name]) => ({
  ...image(`phunky/${file}.jpg`, `${name} mushroom`),
  thumb: `${MEDIA}phunky/thumbs/${file}.jpg`,
}));

export const siteMeta = {
  name: "Munzir Mukhtar",
  role: "Creative Technologist",
  roleDetail: "3D, Mixed Reality and Interactive",
  studio: "Founder, Virtuosus",
  tagline:
    "I build 3D that people experience: mixed reality activations, CGI moments, browser games and interactive worlds for artists and brands.",
  location: "New York, working globally",
  email: "77PhoenixLane@gmail.com",
  instagram: { handle: "@munzir_here", url: "https://instagram.com/munzir_here" },
  linkedin: "https://www.linkedin.com/in/munzir-mukhtar-85ab47363",
  // Master copies of all resume versions live in the "Munzir Mukhtar Resumes" doc.
  resume: MEDIA + "Munzir-Mukhtar-Resume.pdf",
  // Floating cut-outs, both from media/clio-1.png.
  awards: [
    {
      name: "Clio Award",
      note: "Winner 2026",
      detail: "Music Marketing: Innovation",
      image: MEDIA + "award-clio.webp",
      imageAlt: "Clio Award statue",
      width: 206,
      height: 576,
      url: "https://clios.com/winners-gallery/details/198821",
    },
    {
      name: "The Webby Awards",
      note: "Official Honoree 2026",
      detail: "Advertising, Media and PR",
      image: MEDIA + "award-webby.webp",
      imageAlt: "Framed 2026 Webby Awards Official Honoree certificate",
      width: 450,
      height: 578,
    },
  ],
};

// Client carousel. Every tile is the same size. `logo` shows the mark with the
// name under it; `lines` stacks the name in the header font, and js/main.js
// sizes each line to fill the tile.
const logo = (name, file) => ({ name, logo: MEDIA + "logos/" + file });
const stack = (name, ...lines) => ({ name, lines });

export const clients = [
  logo("JD Sports", "jd-sports.svg"),
  stack("Tyler, the Creator", "Tyler,", "the Creator"),
  logo("Hulu", "hulu.svg"),
  stack("Lil Uzi Vert", "Lil Uzi", "Vert"),
  logo("Jordan Brand", "jordan.svg"),
  stack("Ye", "Ye"),
  logo("Paramount", "paramount.svg"),
  stack("Daily Paper", "Daily", "Paper"),
  logo("Stranger Things", "stranger-things.svg"),
  stack("Magic Johnson", "Magic", "Johnson"),
  logo("RCA Records", "rca.svg"),
  stack("Teezo Touchdown", "Teezo", "Touchdown"),
  stack("OVO", "OVO"),
  logo("Atlantic Records", "atlantic.svg"),
  stack("Dame Dash", "Dame", "Dash"),
  stack("Clarks", "Clarks"),
  stack("Tom Brady", "Tom", "Brady"),
  stack("GBNY", "GBNY"),
];

// Highlights that replace the hero photo 5 seconds after the opener ends.
// One entry per shot in media/highlights.mp4, in order, `seconds` each.
// `skill` is the button label, `filter` the project tab it opens.
export const heroReel = {
  src: MEDIA + "highlights.mp4",
  poster: POSTER + "highlights.jpg",
  seconds: 3,
  shots: [
    { id: "air-jordan-3d-sneaker", label: "Air Jordan", skill: "product renders", filter: "brand" },
    { id: "dame-dash-museum", label: "Dame Dash Museum", skill: "virtual spaces", filter: "ar-xr" },
    { id: "magic-johnson-animation", label: "Magic Johnson", skill: "3D animation", filter: "3d" },
    { id: "teezo-touchdown", label: "Teezo Touchdown", skill: "CGI and VFX", filter: "vfx" },
    { id: "daily-paper-new-era", label: "Daily Paper x New Era", skill: "3D worlds", filter: "3d" },
    { id: "sunsex-mushrooms", label: "SunSex Mushrooms", skill: "character design", filter: "3d" },
    { id: "phunky-fungi", label: "Phunky Fungi 1/1s", skill: "NFT collections", filter: "3d" },
    { id: "yeezy-ad-creation", label: "YEEZY Pods", skill: "product ads", filter: "brand" },
  ],
};

export const categories = [
  { id: "experiential", label: "Experiential / Activations" },
  { id: "ar-xr", label: "AR & XR" },
  { id: "3d", label: "3D & Stylized" },
  { id: "vfx", label: "CGI & VFX" },
  { id: "web-game", label: "Games & Interactive" },
  { id: "ai", label: "AI" },
  { id: "brand", label: "Brand & Product" },
];

export const about = {
  statement:
    "I'm the founder and lead creative behind Virtuosus. I take ideas from concept to launch: 3D and CGI, mixed reality activations, VFX, and the code that makes them interactive, from browser games with live multiplayer to AI-powered web tools. I've delivered campaign-scale work for artists and brands solo and with small teams, and I like owning the whole pipeline.",
  years: "7+",
  skills: [
    "Creative Technology & Interactive Prototyping",
    "3D Modeling, Texturing & Rendering",
    "CGI, VFX & Compositing",
    "AR / XR & Mixed Reality Activations",
    "Browser Games & Real-Time (HTML5 Canvas, JavaScript)",
    "AI Workflows (image and video generation, AI web tools)",
    "Cinema 4D · Redshift · Blender · ZBrush · Marvelous Designer",
    "After Effects · Unity · Unreal · Supabase · Vercel",
    "Creative Direction & Project Management",
  ],
  photo: MEDIA + "clio-holding.jpg",
};

// Case studies, flagship first. `category` is an array of category ids from
// `categories` above: a project can belong to more than one tab.
// Rows left as null are simply not shown.
export const caseStudies = [
  {
    id: "uzi-vert-ufo",
    flagship: true,
    category: ["experiential", "ar-xr", "vfx"],
    title: "Lil Uzi Vert: Mixed Reality UFO Activation",
    client: "Lil Uzi Vert / Atlantic Records",
    year: 2024,
    role: "Concept and Creative Lead",
    brief:
      "Bring the alien world of Eternal Atake 2 into New York for the album rollout, as a UFO moment fans and press could experience and share.",
    challenge: null,
    concept: null,
    execution:
      "Came up with the idea and, once the client approved it, led it to release as Creative Lead: directed the shoot and ran the CGI and VFX pipeline, from the UFO design through to the final mixed reality footage.",
    result:
      "Won a 2026 Clio Award (Music Marketing: Innovation) and was covered by outlets including Complex and The New Yorker.",
    reach: [
      { value: "Clio", label: "Award winner 2026" },
    ],
    credits: null,
    press: [
      { label: "Clio winners gallery", url: "https://clios.com/winners-gallery/details/198821" },
    ],
    awardRef: { label: "Clio Award Winner 2026", href: "#credibility" },
    media: [
      video("MunzF_web.mp4", "Lil Uzi Vert UFO activation, main film"),
      video("revF_web.mp4", "Lil Uzi Vert UFO activation, crowd reaction"),
      video("UFOclip4.mp4", "UFO VFX shot"),
    ],
    // Fridge magnet pinned on the corner of the visual. `size` is its width on desktop.
    emblem: { src: MEDIA + "magnet-uzi.webp", width: 353, height: 462, size: 124 },
    link: null,
  },
  {
    id: "tana-exe",
    flagship: false,
    category: ["web-game", "experiential"],
    title: "TANA.EXE: A Playable Album Rollout",
    client: "Tana",
    year: 2026,
    role: "Creator: lead on ideas, art, game design and development",
    brief:
      "Turn a music artist's album rollout into a browser game world fans can live in, released in chapters across the campaign.",
    challenge:
      "It had to run instantly in any browser on phone or desktop with no app install, and hold a crowd of fans in the same room at the same time on release night.",
    concept:
      "Three chapters that follow the rollout. CH.1 Move In: fans unpack Tana's apartment and find the gold record. CH.2 Release Party: a live multiplayer listening party with a bouncer, room cap and chat. CH.3 Zombie Street: a wave-based zombie shooter on an NYC intersection.",
    execution:
      "Came up with most of the ideas and built all of it: pixel art, sprites and collision maps, from reference photo to 4-way sprite sheets, built as a single HTML5 Canvas game with Supabase Realtime for multiplayer and deployed on Vercel. Includes character skins, mobile dual-joystick controls, 16-bit pixelate scene transitions, 4 weapons, tiered zombie waves and a leaderboard that rejects cheated scores.",
    result:
      "Each chapter shipped live during the campaign. The game passed 15,000 plays, 30% of players installed it as an app on their home screen, and 1,500 fans found the hidden exclusive content. The release party ran at a full 50 player room.",
    reach: [
      { value: "15k+", label: "Plays" },
      { value: "30%", label: "Installed as an app" },
      { value: "1,500", label: "Found the exclusive content" },
      { value: "50", label: "Player live room" },
    ],
    credits: "Solo build by Munzir Mukhtar for Tana",
    press: [],
    media: [
      video("tana.mp4", "TANA.EXE chapters 1 to 3, gameplay cut"),
      image("tana-process.jpg", "Character process: reference photo to pixel sprite to 4-way sprite sheet"),
      image("tana-roomfull.jpg", "Release party room at full capacity, 50 of 50 players"),
      image("tana-promo.jpg", "TANA.EXE promo art"),
    ],
    link: "https://popstar-life.com",
  },
  {
    id: "dressup",
    flagship: false,
    category: ["ai", "brand"],
    title: "DressUp: AI Try-On and Avatar Engine",
    client: "SUNSEX (own product)",
    year: 2026,
    role: "Creator: product, generative pipeline and front end",
    brief:
      "Build a consumer tool that puts any outfit on a person or an avatar, photoreal and on brand, in seconds.",
    challenge:
      "Generative models drift: faces change, garments land in the wrong place and every image looks different. It had to stay consistent enough to feel like one world, and cheap enough to offer to the public.",
    concept:
      "Lock one scene template (camera, light, ground and framing) so every result looks like part of the same shoot, then run two modes on top of it: garment try-on and avatar swap from a person's own photos.",
    execution:
      "Built the pipeline on Google's Nano Banana Pro image model through Replicate, with server-side credit spending before each generation, saved skins, Supabase auth and storage, and Stripe checkout for credits. Set quality criteria for placement, pose and scale against the template, and used good and bad outputs to tune prompts and inputs.",
    result:
      "Shipped live on sunsex.xyz with 200+ looks generated, holding the same light, framing and identity across mannequins, real people and swappable scenes.",
    reach: [
      { value: "200+", label: "Looks generated" },
      { value: "2", label: "Generation modes" },
    ],
    credits: "Solo build by Munzir Mukhtar",
    press: [],
    media: [
      video("dressup.mp4", "DressUp walkthrough: input to output, consistency, edits, avatar mode and quality review", { poster: "dressup-poster.jpg" }),
      image("dressup-input-output.jpg", "Garment shots in, styled look out"),
      image("dressup-consistency.jpg", "Nine generations on one locked scene template"),
      image("dressup-quality-review.jpg", "Quality review: rejected versus approved output"),
    ],
    link: null,
  },
  {
    id: "tyler-the-creator-cgi",
    flagship: false,
    category: ["vfx"],
    title: "Tyler, the Creator: Empire State CGI Moment",
    client: "Tyler, the Creator",
    year: 2025,
    role: "Concept and CGI Director",
    brief: "Direct a full CGI short around the Empire State Building for the rollout of Tyler, the Creator's DON'T TAP THE GLASS.",
    challenge: null,
    concept: null,
    execution:
      "Came up with the idea and, once the client approved it, directed and delivered the CGI short.",
    result: "Shared by the official Empire State Building account.",
    reach: [],
    credits: null,
    press: [
      { label: "Empire State Building post", url: "https://x.com/EmpireStateBldg/status/1947446591821942998" },
    ],
    media: [
      video("tylr_web.mp4", "Tyler, the Creator Empire State CGI short"),
      image("complxt.png", "The short as posted by the Empire State Building account"),
    ],
    emblem: { src: MEDIA + "magnet-tyler.webp", width: 314, height: 458, size: 108 },
    link: "https://x.com/EmpireStateBldg/status/1947446591821942998",
  },
  {
    id: "daily-paper-new-era",
    flagship: false,
    category: ["3d", "brand", "vfx"],
    title: "Daily Paper x New Era: Isometric City Caps",
    client: "Daily Paper",
    year: 2024,
    role: "Concept, 3D and Animation",
    brief:
      "Launch the Daily Paper x New Era City Caps for London, New York and Amsterdam with one looping CGI film.",
    challenge: null,
    concept:
      "Treat the drop like an open-world game. An airport tray becomes the menu, you pick a city, and the camera lands in an isometric build of the Daily Paper New York store.",
    execution:
      "Came up with the concept and, once the client approved it, built it in 3D: the caps, the tray menu, the street and the storefront, then animated the full loop.",
    result: "Released by Daily Paper for the November 2024 launch.",
    reach: [],
    credits: null,
    press: [],
    media: [
      video("dp-full-film.mp4", "Daily Paper x New Era City Caps, full film", { sound: true }),
      image("dp-nyc-store.jpg", "Isometric build of the Daily Paper New York store"),
      image("dp-cap.jpg", "City Cap 3D render"),
    ],
    link: null,
  },
  {
    id: "teezo-touchdown",
    flagship: false,
    category: ["3d", "ar-xr", "vfx"],
    title: "Teezo Touchdown: Sticky Note World",
    client: "Teezo Touchdown / RCA Records",
    year: 2023,
    role: "Concept, 3D, CGI and Mixed Reality",
    brief:
      "Take the sticky note, Teezo's handwritten calling card, and blow it up for his album release and the Spend the Night tour.",
    challenge: null,
    concept: null,
    execution:
      "Came up with the sticky note tour bus and, once the client approved it, built it in CGI: notes over every panel, the tour name molded into the tires, then out on a night freeway and through central London. Also composited a giant note onto the bridge in DUMBO, and modeled an isometric corner store and gas station.",
    result: null,
    reach: [],
    credits: null,
    press: [],
    media: [
      video("teezo-film.mp4", "Sticky note tour bus, from 3D preview to the final night and London shots"),
      video("teezo-night.mp4", "Sticky note tour bus, night follow shot"),
      video("teezo-london.mp4", "Sticky note tour bus in London"),
      video("teezo-store.mp4", "Isometric Teezo corner store"),
      image("teezo-gas-station.jpg", "Isometric Teezo gas station"),
      image("teezo-sticky-dumbo.jpg", "Giant CGI sticky note on the bridge in DUMBO"),
    ],
    link: null,
  },
  {
    id: "dame-dash-museum",
    flagship: false,
    category: ["3d", "ar-xr", "experiential"],
    title: "Dame Dash: Virtual Museum",
    client: "Dame Dash",
    year: 2022,
    role: "Museum Design and 3D",
    brief:
      "Dame Dash asked for a virtual museum: a space that exists only in 3D, where visitors can look around the architecture and the art from a browser or a headset.",
    challenge: null,
    concept: null,
    execution:
      "The design is my own, from the architecture to the rooms. Designed and rendered the building, the courtyard and an immersive ocean gallery, then published it as an interactive 360 tour.",
    result: null,
    reach: [],
    credits: null,
    press: [],
    media: [
      image("museum-exterior.jpg", "Museum exterior with sculptural roof"),
      image("museum-ocean.jpg", "Immersive ocean gallery"),
      image("museum-courtyard.jpg", "Museum courtyard"),
      image("museum-plan.jpg", "Museum with the roof removed"),
      video("museum-hologram.mp4", "Museum shown as a tabletop hologram"),
    ],
    link: null,
  },
  {
    id: "sunsex-mushrooms",
    flagship: false,
    category: ["3d", "ar-xr"],
    title: "SunSex Mushrooms: Stylized Character Series",
    client: "Self-initiated",
    year: "2021 to 2022",
    role: "Concept, 3D and AR",
    brief:
      "A collectible series where every mushroom is its own character, with its own material, story and mood.",
    challenge: null,
    concept: null,
    execution:
      "Designed, modeled and rendered the full series, and turned mushrooms into AR effects people could place in their own space.",
    result: null,
    reach: [],
    credits: null,
    press: [],
    media: [
      video("mushrooms.mp4", "SunSex Mushrooms, the series in motion"),
      image("mushroom-pink-slip.jpg", "Pink Slip mushroom"),
      image("mushroom-skull.jpg", "Skull mushroom"),
    ],
    link: null,
  },
  {
    id: "phunky-fungi",
    flagship: false,
    gallery: true,
    category: ["3d"],
    title: "Phunky Fungi x SunSex: 60 1/1 NFT Mushrooms",
    client: "Phunky Fungi",
    year: 2022,
    role: "Character Design and 3D",
    brief:
      "An official collaboration between Phunky Fungi and SunSex Mushrooms: 60 one-of-one 3D mushrooms, no two alike.",
    challenge: null,
    concept:
      "One stage, sixty personalities. Every mushroom stands on the same patch of grass in the same light, so the material and the character do all the talking.",
    execution:
      "Full creative control from design to final render: lava, glass, smoke, knit, slime, stone, pixels and a walking TV. Tap any mushroom to see it up close.",
    result: null,
    reach: [{ value: "60", label: "One-of-one characters" }],
    credits: null,
    press: [],
    media: [
      video("phunky-fungi.mp4", "All 60 Phunky Fungi x SunSex mushrooms"),
      ...phunky,
    ],
    link: null,
  },
  {
    id: "sunsex-world",
    flagship: false,
    category: ["web-game", "ai", "vfx"],
    title: "SUNSEX: Isometric World and Social Platform",
    client: "Personal IP",
    year: null,
    role: "Creator, designer and developer",
    brief:
      "SUNSEX is my long-term creative IP: an isometric digital world layered over real life, where people show up as players with a profile, a place on the map and a style.",
    challenge: null,
    concept:
      "A real-life mirror RPG. Photoreal isometric locations, a live world map of players, and a nomad suitcase series that follows my own character through real places.",
    execution:
      "Designed the isometric CGI and built the platform at sunsex.xyz: a Leaflet world map with persistent player profiles on Supabase, plus DressUp, an AI avatar studio that runs virtual try-on and avatar generation through Replicate, with a credit system and Stripe checkout.",
    result: null,
    reach: [],
    credits: null,
    press: [],
    media: [
      image("ssx-compound.jpg", "SUNSEX isometric location render"),
      video("ssx-nomad.mp4", "Nomad suitcase sequence"),
      image("ssx-avatar.jpg", "DressUp AI avatar studio, player portrait"),
    ],
    link: "https://sunsex.xyz",
  },
  {
    id: "yeezy-ad-creation",
    flagship: false,
    category: ["3d", "brand", "vfx"],
    title: "YEEZY: Pods Product Visuals",
    client: "Ye / YEEZY",
    year: null,
    role: "3D Artist and Designer",
    brief:
      "Commissioned by Ye's team to design and render 3D product ad concepts for YEEZY Pods, with a secondary role in graphic design.",
    challenge: null,
    concept: null,
    execution: null,
    result: null,
    reach: [],
    credits: null,
    press: [],
    media: [
      video("podvid.MP4", "YEEZY Pods 3D product ad"),
      video("vul_web.mp4", "YEEZY campaign CGI"),
      image("yep.png", "Behind the scenes, and the YEEZY Pods ad live on Instagram"),
    ],
    emblem: { src: MEDIA + "magnet-yeezy.webp", width: 397, height: 206, size: 150 },
    link: null,
  },
  {
    id: "magic-johnson-animation",
    flagship: false,
    category: ["3d", "vfx"],
    title: "Magic Johnson: 3D Animation",
    client: "Magic Johnson",
    year: null,
    role: "3D Artist",
    brief: "A 3D animation piece created for Magic Johnson.",
    challenge: null,
    concept: null,
    execution: null,
    result: null,
    reach: [],
    credits: null,
    press: [],
    media: [video("MJ_web.mp4", "Magic Johnson 3D animation")],
    link: null,
  },
  {
    id: "air-jordan-3d-sneaker",
    flagship: false,
    category: ["3d", "vfx", "brand"],
    title: "Air Jordan: 3D Sneaker Rendition",
    client: "Jordan Brand",
    year: null,
    role: "3D Artist",
    brief: "A photoreal 3D CGI rendition of an Air Jordan sneaker.",
    challenge: null,
    concept: null,
    execution: null,
    result: null,
    reach: [],
    credits: null,
    press: [],
    media: [
      video("ajmet_web.mp4", "Air Jordan 3D sneaker render"),
      video("blkct.mp4", "Air Jordan render, alternate colorway"),
      video("black-cats.mp4", "Air Jordan 3 Black Cat film", { sound: true }),
    ],
    link: null,
  },
];
