---
title: Cinematic Slidev
layout: center
class: text-center
transition: zoom-in 900ms expo
---

<p class="eyebrow">Slidev, directed</p>

# Slides that move like film

<p class="opacity-70 mt-4">Transitions, morphs, camera moves and video export</p>

---
layout: center
transition: morph 900ms smooth
clickAnimation: up 700ms expo
clickStagger: 140ms
---

# Our Roadmap

<div class="grid grid-cols-3 gap-6 mt-10 w-180 text-left">
  <div v-click="1" class="card"><b>Q1</b>Faster dev server</div>
  <div v-click="1" class="card"><b>Q2</b>Cinematic motion</div>
  <div v-click="1" class="card"><b>Q3</b>Video export</div>
</div>

---
transition: iris 1000ms smooth
camera:
  - at: 1
    target: '#growth'
  - target: '#latency'
    duration: 1200ms
    easing: expo
  - at: 3
---

<h1 class="!text-3xl">Our Roadmap</h1>

<div class="grid grid-cols-2 gap-5 mt-6">
  <div class="card" id="growth"><b>+48%</b>Weekly active presenters</div>
  <div class="card"><b>2.2 s</b>First slide on 10 Mbps, down from 18 s</div>
  <div class="card"><b>8×</b>Smaller first load</div>
  <div class="card" id="latency"><b>0.35 s</b>Insert a slide while editing, down from 1.3 s</div>
</div>

---
layout: center
class: text-center
transition: blur 1100ms smooth
---

# Ship it.

---
layout: center
class: text-center
---

<p class="eyebrow">Rendered frame by frame with</p>

# slidev export --format mp4
