/** Accessible, keyboard-operable audio player with labeled controls. */

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const whole = Math.floor(seconds);
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function createAudioPlayer(options: {
  title: string;
  src: string;
  durationHintSeconds?: number;
}): HTMLElement {
  const wrapper = document.createElement("section");
  wrapper.className = "audio-player";
  wrapper.setAttribute("aria-label", `Audio player for ${options.title}`);

  const audio = document.createElement("audio");
  audio.preload = "metadata";
  if (options.src) {
    audio.src = options.src;
  }

  const controls = document.createElement("div");
  controls.className = "audio-controls";

  const playButton = document.createElement("button");
  playButton.type = "button";
  playButton.className = "btn btn-primary";
  playButton.textContent = "Play";
  playButton.setAttribute("aria-label", `Play ${options.title}`);
  playButton.setAttribute("aria-pressed", "false");

  const seek = document.createElement("input");
  seek.type = "range";
  seek.className = "audio-seek";
  seek.min = "0";
  seek.max = String(options.durationHintSeconds ?? 100);
  seek.step = "0.1";
  seek.value = "0";
  seek.setAttribute("aria-label", `Seek ${options.title}`);

  const time = document.createElement("span");
  time.className = "audio-time";
  const initialTotal = options.durationHintSeconds ?? 0;
  time.textContent = `0:00 / ${formatDuration(initialTotal)}`;

  const status = document.createElement("p");
  status.className = "subtle-note";
  status.setAttribute("role", "status");
  status.textContent = "Ready to play offline.";

  let isPlaying = false;

  const syncPlayButton = () => {
    playButton.textContent = isPlaying ? "Pause" : "Play";
    playButton.setAttribute("aria-label", `${isPlaying ? "Pause" : "Play"} ${options.title}`);
    playButton.setAttribute("aria-pressed", String(isPlaying));
  };

  playButton.addEventListener("click", async () => {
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

  audio.addEventListener("loadedmetadata", () => {
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      seek.max = String(audio.duration);
      time.textContent = `${formatDuration(audio.currentTime)} / ${formatDuration(audio.duration)}`;
    }
  });

  audio.addEventListener("timeupdate", () => {
    seek.value = String(audio.currentTime);
    const total = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : initialTotal;
    time.textContent = `${formatDuration(audio.currentTime)} / ${formatDuration(total)}`;
  });

  audio.addEventListener("ended", () => {
    isPlaying = false;
    syncPlayButton();
    status.textContent = "Finished.";
  });

  seek.addEventListener("input", () => {
    const next = Number(seek.value);
    if (Number.isFinite(next)) {
      audio.currentTime = next;
    }
  });

  controls.append(playButton, seek, time);
  wrapper.append(controls, status, audio);
  return wrapper;
}
