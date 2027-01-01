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
      el.play().catch(() => {});
    }
  };

  // Sound switch: starts the video over with audio, and mutes any other one.
  const addSound = (stage) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "viewer__sound";
    btn.textContent = "sound on";
    stage.append(btn);
    wireSound(stage);
  };
  const wireSound = (stage) => {
    const btn = stage.querySelector(".viewer__sound");
    const el = stage.querySelector("video");
    if (!btn || !el) return;
    btn.addEventListener("click", () => {
      const on = el.muted;
      if (on) {
        document.querySelectorAll(".viewer__el").forEach((v) => { v.muted = true; });
        el.currentTime = 0;
      }
      el.muted = !on;
      el.play().catch(() => {});
    });
    el.addEventListener("volumechange", () => {
      btn.textContent = el.muted ? "sound on" : "sound off";
    });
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
    wireSound(stage);

    thumbs.forEach((thumb) => {
      thumb.addEventListener("click", () => {
        if (thumb.classList.contains("viewer__thumb--active")) return;

        const current = stage.querySelector(".viewer__el");
        if (current && current.tagName === "VIDEO") current.pause();

        stage.replaceChildren(buildEl(thumb));
        if (thumb.hasAttribute("data-sound")) addSound(stage);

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
    if (!reduced) loadReel(); // buffer during the wait so it starts instantly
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
    if (on && inView && !held) {
      // Only a real autoplay refusal needs help: then the first touch, scroll
      // or key press starts it. An interrupted play() just gets tried again.
      clip.play().catch((e) => {
        if (e.name === "NotAllowedError") {
          gestures.forEach((g) => window.addEventListener(g, syncReel, { once: true, passive: true }));
        }
      });
    } else clip.pause();
    toggle.textContent = held ? "play" : "pause";
  };
  const loadReel = () => {
    if (clip.src) return;
    clip.src = clip.dataset.src;
    clip.preload = "auto";
  };
  function showReel() {
    loadReel();
    visual.classList.add("hero__visual--reel");
    reel.inert = false;
    syncReel();
  }

  clip.addEventListener("play", tick);
  clip.addEventListener("seeked", paint);
  toggle.addEventListener("click", () => { held = !held; syncReel(); });
  replay.addEventListener("click", startOpener);
  segs.forEach((seg, i) => seg.addEventListener("click", () => { clip.currentTime = i * seconds + 0.05; }));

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

  // The loop drifts on its own. Press and hold stops it, dragging moves it, and
  // letting go throws it: the faster the push, the further it runs before it
  // settles back to the drift.
  const track = carousel.querySelector(".client-carousel__track");
  const set = track.firstElementChild;
  const DRIFT = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : -52; // px per second
  const BOOST = 1.35;
  const MAX = 7000;
  const SETTLE = 1.1; // seconds for a throw to lose about two thirds of its speed

  let width = set.offsetWidth;
  let x = 0;
  let v = DRIFT;
  let held = false;
  let paused = false;
  let last = 0;
  let trail = []; // recent pointer positions, to measure the push

  const wrap = (n) => (width ? ((n % width) - width) % width : 0);
  const draw = () => { track.style.transform = `translate3d(${x}px, 0, 0)`; };
  new ResizeObserver(() => { width = set.offsetWidth; }).observe(set);

  const frame = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000 || 0);
    last = now;
    if (!held) {
      const rest = paused ? 0 : DRIFT;
      v = rest + (v - rest) * Math.exp(-dt / SETTLE);
      x = wrap(x + v * dt);
      draw();
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  let pointer = null;
  let lastX = 0;
  carousel.addEventListener("pointerdown", (e) => {
    if (pointer !== null || (e.pointerType === "mouse" && e.button !== 0)) return;
    pointer = e.pointerId;
    carousel.setPointerCapture(pointer);
    held = true;
    v = 0;
    lastX = e.clientX;
    trail = [{ t: e.timeStamp, x: e.clientX }];
    carousel.classList.add("client-carousel--held");
  });
  carousel.addEventListener("pointermove", (e) => {
    if (e.pointerId !== pointer) return;
    x = wrap(x + e.clientX - lastX);
    lastX = e.clientX;
    trail.push({ t: e.timeStamp, x: e.clientX });
    trail = trail.filter((p) => e.timeStamp - p.t < 100);
    draw();
  });
  const release = (e) => {
    if (e.pointerId !== pointer) return;
    pointer = null;
    held = false;
    carousel.classList.remove("client-carousel--held");
    const first = trail.find((p) => e.timeStamp - p.t < 100);
    const span = first ? (e.timeStamp - first.t) / 1000 : 0;
    const push = span > 0.01 ? ((lastX - first.x) / span) * BOOST : 0;
    v = Math.max(-MAX, Math.min(MAX, push));
  };
  carousel.addEventListener("pointerup", release);
  carousel.addEventListener("pointercancel", release);

  // Trackpads and tilt wheels: sideways scrolling moves it too.
  carousel.addEventListener("wheel", (e) => {
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    e.preventDefault();
    x = wrap(x - e.deltaX);
    draw();
  }, { passive: false });

  toggle.addEventListener("click", () => {
    paused = !paused;
    if (paused) v = 0;
    toggle.textContent = paused ? "play" : "pause";
    toggle.setAttribute("aria-pressed", String(paused));
  });
})();

// Header: hides the small name while the big one is on screen, and shrinks
// from Selected Work down. Also the "more" switch in the phone intro.
(() => {
  const header = document.getElementById("site-header");
  const title = document.querySelector(".hero__title");
  const work = document.getElementById("work");
  if (header && title && work) {
    let queued = false;
    const update = () => {
      queued = false;
      const edge = header.offsetHeight;
      header.classList.toggle("site-header--top", title.getBoundingClientRect().bottom > edge);
      // 80px early, so the switch never flickers as the bar itself changes height.
      header.classList.toggle("site-header--mini", work.getBoundingClientRect().top < 80);
    };
    const queue = () => {
      if (!queued) requestAnimationFrame(update);
      queued = true;
    };
    addEventListener("scroll", queue, { passive: true });
    addEventListener("resize", queue);
    update();
  }

  const more = document.getElementById("hero-more");
  more?.addEventListener("click", () => {
    const open = more.parentElement.classList.toggle("hero__tagline--open");
    more.textContent = open ? "[ less ]" : "[ more ]";
    more.setAttribute("aria-expanded", String(open));
  });
})();
