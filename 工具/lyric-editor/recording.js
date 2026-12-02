(() => {
  "use strict";
  const byId = (id) => document.getElementById(id);
  const stamp = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  });
  const storagePrefix = "neozou.lyric-recording.v1.";

  function clock(seconds) {
    const value = Math.max(0, Math.floor(seconds || 0));
    return Math.floor(value / 60) + ":" + String(value % 60).padStart(2, "0");
  }

  function patchText(before, after) {
    let at = 0;
    while (at < before.length && at < after.length && before[at] === after[at]) at++;
    let end = before.length;
    let nextEnd = after.length;
    while (end > at && nextEnd > at && before[end - 1] === after[nextEnd - 1]) {
      end--;
      nextEnd--;
    }
    return { at, removed: end - at, insert: after.slice(at, nextEnd) };
  }

  function timing(clip, speed) {
    let prior = 0;
    let shown = 0;
    const events = clip.events.map((event) => {
      const gap = Math.max(0, event.ms - prior);
      const elapsed = speed === 1 ? gap : Math.min(gap, 2000) / speed;
      shown += event.type === "edit" ? Math.max(40, elapsed) : elapsed;
      prior = event.ms;
      return { ...event, shown };
    });
    const endingGap = Math.max(0, clip.duration - prior);
    const tail = speed === 1 ? endingGap : Math.min(endingGap, 2000) / speed;
    return { events, duration: shown + Math.max(650, tail) };
  }

  function frameReader(clip, timeline) {
    let scene;
    let current;
    let audio;
    let last;
    function reset() {
      scene = structuredClone(clip.initial.scene);
      audio = { ...clip.initial.audio, ms: 0 };
      current = 0;
    }
    reset();
    return (time) => {
      if (time < last) reset();
      last = time;
      while (current < timeline.events.length && timeline.events[current].shown <= time) {
        const event = timeline.events[current++];
        switch (event.type) {
          case "scene":
            scene = structuredClone(event.scene);
            break;
          case "edit":
            scene.draft = scene.draft.slice(0, event.at) + event.insert + scene.draft.slice(event.at + event.removed);
            scene.caret = { start: event.start, end: event.end };
            break;
          case "caret":
            scene.caret = { start: event.start, end: event.end };
            break;
          case "scroll":
            scene[event.target] = event.position;
            break;
          case "audio":
            audio = { ...event.audio, ms: event.ms };
            break;
        }
      }
      const before = timeline.events[current - 1];
      const after = timeline.events[current];
      const from = before?.ms ?? 0;
      const shownFrom = before?.shown ?? 0;
      const to = after?.ms ?? clip.duration;
      const shownTo = after?.shown ?? timeline.duration;
      const progress = shownTo > shownFrom ? Math.min(1, (time - shownFrom) / (shownTo - shownFrom)) : 1;
      const actual = from + (to - from) * progress;
      const position = audio.playing ? audio.position + (actual - audio.ms) / 1000 : audio.position;
      return { scene, audio: { ...audio, position: Math.min(audio.duration, position) }, actual };
    };
  }

  function wrap(ctx, value, width) {
    const lines = [];
    let offset = 0;
    for (const paragraph of value.split("\n")) {
      let text = "";
      let start = offset;
      for (const char of paragraph) {
        if (text && ctx.measureText(text + char).width > width) {
          lines.push({ text, start });
          start += text.length;
          text = "";
        }
        text += char;
      }
      lines.push({ text, start });
      offset += paragraph.length + 1;
    }
    return lines;
  }

  function drawFrame(canvas, clip, { scene, audio, actual }) {
    const ctx = canvas.getContext("2d");
    const serif = '"Songti SC", "Noto Serif CJK SC", SimSun, serif';
    const sans = '-apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillStyle = "#f8f7f0";
    ctx.fillRect(0, 0, 960, 540);
    ctx.fillStyle = "#e9ecdf";
    ctx.fillRect(0, 0, 960, 69);
    ctx.textBaseline = "top";
    ctx.fillStyle = "#3d5038";
    ctx.font = "16px " + sans;
    ctx.fillText(scene.mode === "book" ? "放大改词" : "歌词", 39, 25);
    ctx.textAlign = "center";
    ctx.font = "bold 24px " + serif;
    ctx.fillText(clip.title, 480, 23, 650);
    ctx.textAlign = "right";
    ctx.font = "16px " + sans;
    ctx.fillText(clock(actual / 1000), 920, 25);
    ctx.textAlign = "left";

    if (scene.mode === "book") {
      ctx.fillStyle = "#f3f0e5";
      ctx.fillRect(0, 69, 480, 423);
      ctx.fillStyle = "#fdfbf4";
      ctx.fillRect(480, 69, 480, 423);
      const gutter = ctx.createLinearGradient(469, 0, 491, 0);
      gutter.addColorStop(0, "#0000");
      gutter.addColorStop(.49, "#352d1622");
      gutter.addColorStop(1, "#0000");
      ctx.fillStyle = gutter;
      ctx.fillRect(469, 69, 22, 423);
      ctx.font = "17px " + sans;
      ctx.fillStyle = "#526248";
      ctx.fillText("原句", 40, 96);
      ctx.fillText(scene.label + (scene.reviewing ? " · 看改动" : " · 我的改稿"), 520, 96, 400);
      drawPage(scene.before, 40, scene.original, null);
      drawPage(scene.draft, 520, scene.draftScroll, scene.caret);
    } else {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 70, 960, 422);
      ctx.clip();
      const blocks = scene.sections.map(({ label, text }) => {
        ctx.font = "23px " + serif;
        return { label, lines: wrap(ctx, text, 775) };
      });
      const height = blocks.reduce((total, block) => total + 50 + 33 * block.lines.length, 0);
      let y = 98 - Math.max(0, height - 375) * (scene.page || 0);
      for (const { label, lines } of blocks) {
        ctx.fillStyle = "#53664c";
        ctx.font = "16px " + sans;
        ctx.fillText(label, 90, y);
        y += 31;
        ctx.fillStyle = "#282a24";
        ctx.font = "23px " + serif;
        for (const { text } of lines) {
          ctx.fillText(text, 90, y);
          y += 33;
        }
        y += 19;
      }
      ctx.restore();
    }
    if (audio.name) {
      ctx.fillStyle = "#edecdf";
      ctx.fillRect(0, 492, 960, 48);
      ctx.fillStyle = "#53664c";
      ctx.font = "15px " + sans;
      ctx.fillText((audio.playing ? "播放中 · " : "已暂停 · ") + audio.name, 40, 508, 450);
      ctx.fillStyle = "#d6daca";
      ctx.fillRect(510, 515, 280, 3);
      ctx.fillStyle = "#637958";
      ctx.fillRect(510, 515, 280 * (audio.duration ? audio.position / audio.duration : 0), 3);
      ctx.fillText(clock(audio.position) + " / " + clock(audio.duration), 813, 508);
    }

    function drawPage(value, x, scroll, caret) {
      const y = 132;
      const width = 400;
      const lineHeight = 36;
      ctx.font = "25px " + serif;
      const lines = wrap(ctx, value, width);
      const offset = Math.max(0, lines.length * lineHeight - 350) * (scroll || 0);
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, width + 2, 350);
      ctx.clip();
      lines.forEach(({ text, start }, index) => {
        const top = y + index * lineHeight - offset;
        if (x > 480) {
          ctx.fillStyle = "#e8e3d5";
          ctx.fillRect(x, top + 32, width, 1);
        }
        if (caret && caret.end > caret.start) {
          const left = Math.max(0, caret.start - start);
          const right = Math.min(text.length, caret.end - start);
          if (right > left) {
            ctx.fillStyle = "#dce5ce";
            ctx.fillRect(x + ctx.measureText(text.slice(0, left)).width, top, ctx.measureText(text.slice(left, right)).width, 30);
          }
        }
        ctx.fillStyle = "#282a24";
        ctx.fillText(text, x, top);
        const next = lines[index + 1];
        if (caret && caret.start === caret.end && caret.end >= start &&
          (next === undefined || caret.end < next.start)) {
          const at = x + ctx.measureText(text.slice(0, caret.end - start)).width;
          ctx.fillStyle = "#526248";
          ctx.fillRect(at, top + 1, 1.4, 27);
        }
      });
      ctx.restore();
    }
  }

  function createLyricRecorder({ getSong, getScene, announce, newId }) {
    const record = byId("record");
    const listButton = byId("open-recordings");
    const drawer = byId("recordings-dialog");
    const list = byId("recording-list");
    const canvas = byId("recording-canvas");
    const progress = byId("recording-progress");
    const speed = byId("recording-speed");
    const play = byId("replay-recording");
    const exportButton = byId("export-recording");
    const status = byId("recording-status");
    const audio = byId("reference-audio");
    const playerButtons = document.querySelectorAll("[data-audio-play]");
    const seeks = document.querySelectorAll("[data-audio-seek]");
    const names = document.querySelectorAll("[data-audio-name]");
    const times = document.querySelectorAll("[data-audio-time]");
    const inMemory = new Map();
    let audioName = "";
    let objectUrl = "";
    let active = null;
    let currentDraft = "";
    let lastCaret = null;
    let clip = null;
    let timeline = null;
    let readFrame = null;
    let cursor = 0;
    let frameId = null;
    let exporting = null;

    function clipsFor(songId) {
      const matches = new Map();
      const prefix = storagePrefix + songId + ".";
      try {
        for (let index = 0; index < localStorage.length; index++) {
          const key = localStorage.key(index);
          if (key?.startsWith(prefix)) {
            try {
              const item = JSON.parse(localStorage.getItem(key));
              if (item) matches.set(item.id, item);
            } catch {}
          }
        }
      } catch {}
      for (const item of inMemory.values()) {
        if (item.songId === songId) matches.set(item.id, item);
      }
      return [...matches.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }

    function refresh() {
      record.setAttribute("aria-pressed", String(Boolean(active)));
      record.classList.toggle("recording-on", Boolean(active));
      record.textContent = active ? "保存录制" : "录制创作";
      listButton.hidden = clipsFor(getSong().id).length === 0;
    }

    function audioState() {
      return {
        name: audioName, position: audio.currentTime || 0, duration: Number.isFinite(audio.duration) ? audio.duration : 0,
        playing: !audio.paused && !audio.ended,
      };
    }

    function start() {
      if (active) return;
      const song = getSong();
      const initial = { scene: getScene(), audio: audioState() };
      const openedAt = performance.now();
      active = { songId: song.id, title: song.title, openedAt, initial, events: [] };
      currentDraft = initial.scene.draft ?? "";
      lastCaret = null;
      refresh();
      announce("已开始录制创作");
    }

    function capture(type, data) {
      if (!active || active.songId !== getSong().id) return;
      active.events.push({ type, ms: Math.round(performance.now() - active.openedAt), ...data });
    }

    function scene(forceReading = false) {
      if (!active) return;
      const next = getScene(forceReading);
      currentDraft = next.draft ?? "";
      lastCaret = null;
      capture("scene", { scene: next });
    }

    function edit(field, event) {
      if (!active) return;
      const next = field.value;
      const selection = { start: field.selectionStart, end: field.selectionEnd };
      if (next !== currentDraft) {
        capture("edit", { ...patchText(currentDraft, next), ...selection, inputType: event.inputType ?? "" });
        currentDraft = next;
        lastCaret = selection.start + ":" + selection.end;
      } else {
        caret(field);
      }
    }

    function caret(field) {
      if (!active) return;
      const { selectionStart: start, selectionEnd: end } = field;
      const key = start + ":" + end;
      if (key === lastCaret) return;
      lastCaret = key;
      capture("caret", { start, end });
    }

    function scroll(target, position) {
      if (!active) return;
      const latest = active.events.at(-1);
      if (latest?.type === "scroll" && latest.target === target && latest.position === position) return;
      capture("scroll", { target, position });
    }

    function finish() {
      if (!active) return null;
      const { songId, title, initial, events, openedAt } = active;
      active = null;
      if (!events.length) {
        refresh();
        return null;
      }
      const item = {
        id: newId(), songId, title, initial, events,
        createdAt: new Date().toISOString(), duration: Math.round(performance.now() - openedAt),
      };
      let persistent = true;
      try {
        localStorage.setItem(storagePrefix + songId + "." + item.id, JSON.stringify(item));
      } catch {
        persistent = false;
        inMemory.set(item.id, item);
      }
      refresh();
      return { persistent, item };
    }

    function updateAudio() {
      const state = audioState();
      const hasAudio = Boolean(state.name);
      byId("book-audio").hidden = !hasAudio;
      for (const target of names) { target.hidden = !hasAudio; target.textContent = state.name; }
      for (const target of times) { target.hidden = !hasAudio; target.textContent = clock(state.position) + " / " + clock(state.duration); }
      for (const target of playerButtons) {
        target.hidden = !hasAudio;
        target.textContent = state.playing ? "暂停" : "播放";
      }
      for (const target of seeks) {
        target.hidden = !hasAudio;
        target.disabled = !state.duration;
        target.max = state.duration;
        target.value = state.position;
      }
    }

    function stopPlayback() {
      if (frameId !== null) cancelAnimationFrame(frameId);
      frameId = null;
      play.textContent = "播放";
    }

    function display(at) {
      cursor = at;
      progress.value = at;
      drawFrame(canvas, clip, readFrame(at));
    }

    function loadTimeline() {
      stopPlayback();
      if (!clip) return;
      timeline = timing(clip, Number(speed.value));
      readFrame = frameReader(clip, timeline);
      progress.max = Math.ceil(timeline.duration);
      progress.setAttribute("aria-valuetext", "0 秒");
      display(0);
    }

    function startPlayback(from, onEnd = () => {}) {
      stopPlayback();
      let startAt;
      play.textContent = "暂停";
      function next(now) {
        startAt ??= now;
        const at = Math.min(timeline.duration, from + now - startAt);
        display(at);
        if (at < timeline.duration) frameId = requestAnimationFrame(next);
        else {
          stopPlayback();
          onEnd();
        }
      }
      frameId = requestAnimationFrame(next);
    }

    function openClips() {
      const clips = clipsFor(getSong().id);
      if (!clips.length) return;
      list.replaceChildren(...clips.map((item) => new Option(stamp.format(new Date(item.createdAt)), item.id)));
      function selectClip() {
        clip = clips.find((item) => item.id === list.value) ?? clips[0];
        byId("recording-caption").textContent = "《" + clip.title + "》 · 创作时长 " + clock(clip.duration / 1000);
        status.textContent = "";
        loadTimeline();
      }
      list.onchange = selectClip;
      selectClip();
      drawer.showModal();
    }

    function setExporting(value) {
      for (const control of [list, play, progress, speed, exportButton]) control.disabled = value;
    }

    function exportVideo() {
      if (!clip || typeof MediaRecorder === "undefined" || !canvas.captureStream) {
        status.textContent = "当前浏览器无法导出视频，可以在这里回放。";
        return;
      }
      stopPlayback();
      display(0);
      const stream = canvas.captureStream(30);
      let media;
      try {
        const mimeType = ["video/webm;codecs=vp9", "video/webm", "video/mp4"]
          .find((type) => MediaRecorder.isTypeSupported(type));
        media = new MediaRecorder(stream, mimeType ? { mimeType, videoBitsPerSecond: 3000000 } : undefined);
      } catch {
        stream.getTracks().forEach((track) => track.stop());
        status.textContent = "当前浏览器无法启动视频导出。";
        return;
      }
      const job = { media, completed: false };
      const chunks = [];
      exporting = job;
      function releaseExport() {
        stream.getTracks().forEach((track) => track.stop());
        exporting = null;
        setExporting(false);
      }
      media.addEventListener("dataavailable", (event) => { if (event.data.size) chunks.push(event.data); });
      media.addEventListener("error", () => {
        job.completed = false;
        stopPlayback();
        releaseExport();
        status.textContent = "视频导出中断，可以重试。";
      });
      media.addEventListener("stop", () => {
        releaseExport();
        if (!job.completed || !chunks.length) return;
        const mimeType = media.mimeType || chunks[0].type;
        const extension = mimeType.includes("mp4") ? "mp4" : "webm";
        const url = URL.createObjectURL(new Blob(chunks, { type: mimeType }));
        const download = document.createElement("a");
        download.href = url;
        download.download = clip.title.replace(/[\\/:*?"<>|]/g, "-") + "-创作缩时." + extension;
        document.body.append(download);
        download.click();
        download.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        status.textContent = "缩时视频已交给浏览器下载。";
      });
      try {
        media.start();
      } catch {
        releaseExport();
        status.textContent = "当前浏览器无法启动视频导出。";
        return;
      }
      setExporting(true);
      status.textContent = "正在生成视频，请让回放走完。";
      startPlayback(0, () => {
        job.completed = true;
        if (media.state !== "inactive") media.stop();
      });
    }

    record.addEventListener("click", () => {
      if (!active) { start(); return; }
      const result = finish();
      announce(!result ? "这段没有可回放的操作" : result.persistent ? "已保存创作录制" : "录制已留在本页，可以立即导出视频");
    });
    listButton.addEventListener("click", openClips);
    byId("close-recordings").addEventListener("click", () => drawer.close());
    byId("choose-audio").addEventListener("click", () => byId("audio-file").click());
    byId("audio-file").addEventListener("change", (event) => {
      const file = event.target.files[0];
      if (!file) return;
      event.target.value = "";
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = URL.createObjectURL(file);
      audioName = file.name;
      audio.src = objectUrl;
      capture("audio", { audio: audioState() });
      updateAudio();
    });
    for (const target of playerButtons) target.addEventListener("click", () => {
      if (audio.paused) audio.play().catch(() => announce("这段音频暂时无法播放"));
      else audio.pause();
    });
    for (const target of seeks) target.addEventListener("input", () => {
      audio.currentTime = Number(target.value);
      capture("audio", { audio: audioState() });
      updateAudio();
    });
    audio.addEventListener("timeupdate", updateAudio);
    for (const eventName of ["loadedmetadata", "play", "pause", "seeked", "ended", "emptied"]) {
      audio.addEventListener(eventName, () => {
        capture("audio", { audio: audioState() });
        updateAudio();
      });
    }
    audio.addEventListener("error", () => announce("这段音频无法读取，可以试试另一份文件"));
    play.addEventListener("click", () => {
      if (frameId !== null) stopPlayback();
      else startPlayback(cursor >= timeline.duration ? 0 : cursor);
    });
    progress.addEventListener("input", () => {
      stopPlayback();
      display(Math.min(timeline.duration, Number(progress.value)));
      progress.setAttribute("aria-valuetext", clock(cursor / 1000));
    });
    speed.addEventListener("change", loadTimeline);
    exportButton.addEventListener("click", exportVideo);
    drawer.addEventListener("close", () => {
      stopPlayback();
      if (exporting && exporting.media.state !== "inactive") exporting.media.stop();
    });
    refresh();
    updateAudio();
    return { refresh, scene, edit, caret, scroll, finish, get active() { return Boolean(active); } };
  }

  window.createLyricRecorder = createLyricRecorder;
})();
