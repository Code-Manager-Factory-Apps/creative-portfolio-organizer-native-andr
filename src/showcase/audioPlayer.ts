import { isSafeMediaUrl } from "./sanitize";

/** Format seconds into m:ss for track durations and scrubber readouts. */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const whole = Math.floor(seconds);
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export interface ShowcaseAudioPlayerOptions {
  title: string;
  src: string;
  durationHintSeconds?: number;
}

/** Accessible, keyboard-operable, offline audio player with seeking and skip controls. */
export function createShowcaseAudioPlayer(options: ShowcaseAudioPlayerOptions): HTMLElement {
  const wrapper = document.createElement("section");
  wrapper.className = "sc-audio-player";
  wrapper.setAttribute("aria-label", `Audio player for ${options.title}`);

  const audio = document.createElement("audio");
  audio.preload = "metadata";
  const safeSrc = isSafeMediaUrl(options.src) ? options.src : "";
  if (safeSrc) {
    audio.src = safeSrc;
  }

  const controls = document.createElement("div");
  controls.className = "sc-audio-controls";

  const playBtn = document.createElement("button");
  playBtn.type = "button";
  playBtn.className = "sc-btn sc-btn-primary";
  playBtn.textContent = "Play";
  playBtn.setAttribute("aria-label", `Play ${options.title}`);
  playBtn.setAttribute("aria-pressed", "false");

  const back10Btn = document.createElement("button");
  back10Btn.type = "button";
  back10Btn.className = "sc-btn";
  back10Btn.textContent = "-10s";
  back10Btn.setAttribute("aria-label", `Rewind ${options.title} 10 seconds`);

  const fwd10Btn = document.createElement("button");
  fwd10Btn.type = "button";
  fwd10Btn.className = "sc-btn";
  fwd10Btn.textContent = "+10s";
  fwd10Btn.setAttribute("aria-label", `Forward ${options.title} 10 seconds`);

  const initialTotal =
    typeof options.durationHintSeconds === "number" && options.durationHintSeconds > 0
      ? options.durationHintSeconds
      : 0;

  const seek = document.createElement("input");
  seek.type = "range";
  seek.className = "sc-audio-seek";
  seek.min = "0";
  seek.max = String(initialTotal > 0 ? initialTotal : 100);
  seek.step = "0.1";
  seek.value = "0";
  seek.setAttribute("aria-label", `Seek ${options.title}`);
  seek.setAttribute("aria-valuemin", "0");
  seek.setAttribute("aria-valuemax", seek.max);
  seek.setAttribute("aria-valuenow", "0");

  const time = document.createElement("span");
  time.className = "sc-audio-time";
  time.textContent = `0:00 / ${formatDuration(initialTotal)}`;

  const muteBtn = document.createElement("button");
  muteBtn.type = "button";
  muteBtn.className = "sc-btn";
  muteBtn.textContent = "Mute";
  muteBtn.setAttribute("aria-label", `Mute ${options.title}`);
  muteBtn.setAttribute("aria-pressed", "false");

  const status = document.createElement("p");
  status.className = "sc-audio-status";
  status.setAttribute("role", "status");
  status.textContent = safeSrc ? "Ready to play offline." : "Audio source unavailable.";

  let isPlaying = false;

  const getEffectiveTotal = (): number => {
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      return audio.duration;
    }
    if (initialTotal > 0) return initialTotal;
    return Number(seek.max) || 0;
  };

  const syncTimeDisplay = (current: number) => {
    const total = getEffectiveTotal();
    const clamped = Math.max(0, total > 0 ? Math.min(current, total) : current);
    seek.value = String(clamped);
    seek.setAttribute("aria-valuenow", String(clamped));
    time.textContent = `${formatDuration(clamped)} / ${formatDuration(total)}`;
  };

  const seekTo = (nextSeconds: number) => {
    const total = getEffectiveTotal();
    const clamped = Math.max(0, total > 0 ? Math.min(nextSeconds, total) : nextSeconds);
    try {
      audio.currentTime = clamped;
    } catch {
      // In environments without media decoders, keep UI time state in sync.
    }
    syncTimeDisplay(clamped);
  };

  const syncPlayButton = () => {
    playBtn.textContent = isPlaying ? "Pause" : "Play";
    playBtn.setAttribute("aria-label", `${isPlaying ? "Pause" : "Play"} ${options.title}`);
    playBtn.setAttribute("aria-pressed", String(isPlaying));
  };

  playBtn.addEventListener("click", async () => {
    if (isPlaying) {
      audio.pause();
      isPlaying = false;
      syncPlayButton();
      status.textContent = "Paused.";
      return;
    }
    try {
      await audio.play();
      isPlaying = true;
      syncPlayButton();
      status.textContent = `Playing ${options.title}.`;
    } catch {
      isPlaying = false;
      syncPlayButton();
      status.textContent = "Playback unavailable in this environment.";
    }
  });

  back10Btn.addEventListener("click", () => {
    const current = Number(seek.value) || audio.currentTime || 0;
    seekTo(current - 10);
  });

  fwd10Btn.addEventListener("click", () => {
    const current = Number(seek.value) || audio.currentTime || 0;
    seekTo(current + 10);
  });

  muteBtn.addEventListener("click", () => {
    audio.muted = !audio.muted;
    muteBtn.textContent = audio.muted ? "Unmute" : "Mute";
    muteBtn.setAttribute("aria-label", `${audio.muted ? "Unmute" : "Mute"} ${options.title}`);
    muteBtn.setAttribute("aria-pressed", String(audio.muted));
  });

  const handleSeekInput = () => {
    const next = Number(seek.value);
    if (Number.isFinite(next)) {
      seekTo(next);
    }
  };

  seek.addEventListener("input", handleSeekInput);
  seek.addEventListener("change", handleSeekInput);
  seek.addEventListener("keydown", (event) => {
    const current = Number(seek.value) || 0;
    if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault();
      seekTo(current + 5);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      seekTo(current - 5);
    } else if (event.key === "Home") {
      event.preventDefault();
      seekTo(0);
    } else if (event.key === "End") {
      event.preventDefault();
      seekTo(getEffectiveTotal());
    }
  });

  audio.addEventListener("loadedmetadata", () => {
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      seek.max = String(audio.duration);
      seek.setAttribute("aria-valuemax", seek.max);
      syncTimeDisplay(audio.currentTime);
    }
  });

  audio.addEventListener("timeupdate", () => {
    syncTimeDisplay(audio.currentTime);
  });

  audio.addEventListener("ended", () => {
    isPlaying = false;
    syncPlayButton();
    status.textContent = "Finished.";
  });

  controls.append(playBtn, back10Btn, seek, fwd10Btn, time, muteBtn);
  wrapper.append(controls, status, audio);
  return wrapper;
}
