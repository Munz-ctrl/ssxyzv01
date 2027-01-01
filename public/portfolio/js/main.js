// Category filter tabs. All content is already real, server-delivered
// HTML (rendered by build.js): this just toggles visibility.
(() => {
  const tabs = document.querySelectorAll(".filter-tab");
  const cards = document.querySelectorAll(".case-study");

  if (!tabs.length || !cards.length) return;

  // Links elsewhere on the page can open a tab, and a link to a project that
  // the current tab hides switches back to All so there is something to land on.
  document.addEventListener("click", (e) => {
    const link = e.target.closest('a[href^="#"]');
    if (!link) return;
    let filter = link.dataset.filterLink;
    if (!filter) {
      const target = document.getElementById(link.hash.slice(1));
      if (target && target.classList.contains("case-study--hidden")) filter = "all";
    }
    if (filter) document.querySelector(`.filter-tab[data-filter="${filter}"]`)?.click();
  });

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const filter = tab.dataset.filter;

      tabs.forEach((t) => {
        const active = t === tab;
        t.classList.toggle("filter-tab--active", active);
        t.setAttribute("aria-selected", String(active));
      });

      cards.forEach((card) => {
        const categories = card.dataset.category.split(" ");
        const show = filter === "all" || categories.includes(filter);
        card.classList.toggle("case-study--hidden", !show);
      });
    });
  });
})();

// Media viewer: every project's media sits in a thumbnail row; the selected
// item plays on the big screen. Videos autoplay muted while the card is on
// screen and pause when it scrolls away, to save bandwidth and battery.
(() => {
  const viewers = document.querySelectorAll("[data-viewer]");
  if (!viewers.length) return;

  const visible = new WeakMap();

  const playIfVisible = (viewer) => {
    const el = viewer.querySelector(".viewer__el");
    if (el && el.tagName === "VIDEO" && visible.get(viewer)) {
      el.muted = true;
      el.play().catch(() => {});
    }
  };

  const buildEl = (thumb) => {
    const { type, src, poster, alt } = thumb.dataset;
    let el;
    if (type === "video") {
      el = document.createElement("video");
      el.src = src;
      if (poster) el.poster = poster;
      el.muted = true;
      el.loop = true;
      el.playsInline = true;
      el.controls = true;
      el.preload = "metadata";
      el.setAttribute("aria-label", alt || "");
    } else {
      el = document.createElement("img");
      el.src = src;
      el.alt = alt || "";
    }
    el.className = "viewer__el";
    return el;
  };

  viewers.forEach((viewer) => {
    const stage = viewer.querySelector(".viewer__stage");
    const thumbs = viewer.querySelectorAll(".viewer__thumb");

    thumbs.forEach((thumb) => {
      thumb.addEventListener("click", () => {
        if (thumb.classList.contains("viewer__thumb--active")) return;

        const current = stage.querySelector(".viewer__el");
        if (current && current.tagName === "VIDEO") current.pause();

        stage.replaceChildren(buildEl(thumb));

        thumbs.forEach((t) => {
          const active = t === thumb;
          t.classList.toggle("viewer__thumb--active", active);
          t.setAttribute("aria-selected", String(active));
        });

        // A click is a clear intent to watch: play even if partly off screen.
        const el = stage.querySelector(".viewer__el");
        if (el.tagName === "VIDEO") {
          el.muted = true;
          el.play().catch(() => {});
        }
      });
    });
  });

  if (!("IntersectionObserver" in window)) return;

  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        const viewer = entry.target;
        visible.set(viewer, entry.isIntersecting);
        const el = viewer.querySelector(".viewer__el");
        if (!el || el.tagName !== "VIDEO") return;
        if (entry.isIntersecting) playIfVisible(viewer);
        else el.pause();
      });
    },
    { threshold: 0.5 }
  );

  viewers.forEach((v) => io.observe(v));
})();

// Hero: the opener autoplays once, settles on the Clio photo, and 5 seconds
// later the highlights reel takes over the same frame. If a browser refuses to
// autoplay (battery savers do), the first touch, scroll or key press starts it.
(() => {
  const visual = document.getElementById("hero-visual");
  const opener = document.getElementById("hero-opener");
  const reel = document.getElementById("hero-reel");
  if (!visual || !opener || !reel) return;

  const REEL_DELAY = 5000;
  const GIVE_UP = 8000;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const gestures = ["pointerdown", "touchstart", "keydown", "scroll"];

  const clip = reel.querySelector(".reel__video");
  const segs = [...reel.querySelectorAll(".reel__seg")];
  const skill = reel.querySelector(".reel__skill");
  const skillText = skill.querySelector("strong");
  const title = reel.querySelector(".reel__title");
  const titleText = title.querySelector("span");
  const toggle = document.getElementById("reel-toggle");
  const replay = document.getElementById("reel-replay");
  const seconds = Number(reel.dataset.seconds);

  let reelTimer = 0;
  let giveUpTimer = 0;
  let current = 0;
  let held = reduced; // paused by the visitor, or by their motion setting
  let inView = true;

  /* ----- opener ----- */
  const playOpener = () => {
    opener.muted = true;
    opener.play().catch(() => {});
  };
  const onGesture = () => playOpener();
  const disarm = () => {
    clearTimeout(giveUpTimer);
    gestures.forEach((g) => window.removeEventListener(g, onGesture));
  };
  const settle = () => {
    disarm();
    visual.classList.add("hero__visual--settled");
    clearTimeout(reelTimer);
    reelTimer = setTimeout(showReel, REEL_DELAY);
  };
  const startOpener = () => {
    clearTimeout(reelTimer);
    visual.classList.remove("hero__visual--settled", "hero__visual--reel");
    reel.inert = true;
    clip.pause();
    opener.currentTime = 0;
    playOpener();
    gestures.forEach((g) => window.addEventListener(g, onGesture, { passive: true }));
    giveUpTimer = setTimeout(settle, GIVE_UP);
  };

  opener.addEventListener("playing", disarm);
  opener.addEventListener("ended", settle);
  opener.addEventListener("error", settle);

  /* ----- reel ----- */
  const swap = (el, text) => {
    el.textContent = text;
    el.classList.remove("reel__swap");
    void el.offsetWidth; // restart the animation
    el.classList.add("reel__swap");
  };
  const show = (i) => {
    if (i === current) return;
    current = i;
    const { id, label, skill: name, filter } = segs[i].dataset;
    title.setAttribute("href", `#${id}`);
    swap(titleText, label);
    skill.dataset.filterLink = filter;
    swap(skillText, name);
  };
  const paint = () => {
    const t = clip.currentTime / seconds;
    show(Math.min(segs.length - 1, Math.floor(t)));
    segs.forEach((seg, i) => seg.style.setProperty("--p", Math.max(0, Math.min(1, t - i))));
  };
  const tick = () => {
    paint();
    if (!clip.paused) requestAnimationFrame(tick);
  };
  const syncReel = () => {
    const on = visual.classList.contains("hero__visual--reel");
    if (on && inView && !held) clip.play().catch(() => { held = true; syncReel(); });
    else clip.pause();
    toggle.textContent = held ? "play" : "pause";
  };
  function showReel() {
    if (!clip.src) clip.src = clip.dataset.src;
    visual.classList.add("hero__visual--reel");
    reel.inert = false;
    syncReel();
  }

  clip.addEventListener("play", tick);
  clip.addEventListener("seeked", paint);
  toggle.addEventListener("click", () => { held = !held; syncReel(); });
  replay.addEventListener("click", startOpener);
  segs.forEach((seg, i) => seg.addEventListener("click", () => { clip.currentTime = i * seconds + 0.05; }));

  // Hold the shot while the mouse is on the links, so they don't change
  // under the cursor.
  const bottom = reel.querySelector(".reel__bottom");
  bottom.addEventListener("mouseenter", () => clip.pause());
  bottom.addEventListener("mouseleave", syncReel);

  if ("IntersectionObserver" in window) {
    new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      syncReel();
    }, { threshold: 0.2 }).observe(visual);
  }

  if (reduced) {
    opener.removeAttribute("autoplay");
    opener.pause();
    settle();
  } else if (opener.ended) {
    settle();
  } else if (opener.currentTime === 0 || opener.paused) {
    startOpener();
  }
})();

// Client carousel: size each stacked line to fill its tile, and let people
// pause the loop.
(() => {
  const carousel = document.getElementById("client-carousel");
  const toggle = document.getElementById("clients-toggle");
  if (!carousel || !toggle) return;

  const fit = () => {
    carousel.querySelectorAll(".client-tile--text").forEach((tile) => {
      const style = getComputedStyle(tile);
      const maxW = tile.clientWidth - 2 * parseFloat(style.paddingLeft);
      const maxH = tile.clientHeight - 2 * parseFloat(style.paddingTop);
      const lines = [...tile.querySelectorAll(".client-tile__stack > span")];
      lines.forEach((l) => { l.style.fontSize = "100px"; });
      const sizes = lines.map((l) => (100 * maxW) / l.getBoundingClientRect().width);
      const total = sizes.reduce((a, b) => a + b, 0);
      const k = Math.min(1, maxH / total);
      lines.forEach((l, i) => { l.style.fontSize = `${sizes[i] * k}px`; });
    });
  };
  if (document.fonts) document.fonts.load('32px "Anton"').then(fit, fit);
  else fit();

  toggle.addEventListener("click", () => {
    const paused = carousel.classList.toggle("client-carousel--paused");
    toggle.textContent = paused ? "play" : "pause";
    toggle.setAttribute("aria-pressed", String(paused));
  });
})();
