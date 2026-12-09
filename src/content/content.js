import TurndownService from "turndown";
import { UI_STATES, POPUP_PADDING, MESSAGES } from "../shared/constants";
import { renderMarkdown, markdownToSpeechText } from "./markdown";

// Content script: injects translation popup into the page
(function () {
  if (globalThis.__ttsTranslationPopupLoaded) {
    return;
  }
  globalThis.__ttsTranslationPopupLoaded = true;

  let popup = null;
  let sourceText = "";
  let uiState = UI_STATES.IDLE;
  let currentTimeSeconds = 0;
  let durationSeconds = 0;

  const turndownService = new TurndownService({
    headingStyle: "atx",
    codeBlockStyle: "fenced",
    bulletListMarker: "-",
  });

  function createPopup() {
    const el = document.createElement("div");
    el.id = "tts-translation-popup";
    el.style.cssText = `
      position: fixed;
      z-index: 2147483647;
      max-width: 320px;
      background: #1e1e2e;
      color: #cdd6f4;
      border: 1px solid #6c7086;
      border-radius: 10px;
      padding: 14px 16px;
      box-sizing: border-box;
      max-height: calc(100vh - 24px);
      font-family: system-ui, sans-serif;
      font-size: 14px;
      line-height: 1.5;
      box-shadow: 0 8px 32px rgba(0,0,0,0.5);
      overflow-y: auto;
      overflow-x: hidden;
      display: none;
    `;

    const header = document.createElement("div");
    header.style.cssText =
      "display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;cursor:move;user-select:none;";
    header.innerHTML = `
      <span style="font-size:11px;text-transform:uppercase;letter-spacing:.08em;color:#a6adc8;pointer-events:none;">Translation</span>
      <button id="tts-popup-close" style="background:none;border:none;color:#a6adc8;cursor:pointer;font-size:16px;line-height:1;padding:0;">✕</button>
    `;

    const body = document.createElement("div");
    body.id = "tts-translation-body";
    body.style.cssText = "overflow-wrap:anywhere;word-break:break-word;";
    body.textContent = "Loading…";

    const controls = document.createElement("div");
    controls.id = "tts-popup-controls";
    controls.style.cssText = "display:flex;align-items:center;gap:8px;margin-top:12px;";
    controls.innerHTML = `
      <button id="tts-popup-play" style="background:#313244;border:1px solid #45475a;border-radius:8px;color:#cdd6f4;padding:6px 10px;cursor:pointer;font-size:12px;">Pause</button>
      <input id="tts-popup-progress" type="range" min="0" max="100" step="1" value="0" style="flex:1;accent-color:#89b4fa;cursor:pointer;" />
      <span id="tts-popup-time" style="font-size:11px;color:#a6adc8;min-width:72px;text-align:right;">0:00 / 0:00</span>
    `;

    el.appendChild(header);
    el.appendChild(body);
    el.appendChild(controls);
    document.body.appendChild(el);

    el.querySelector("#tts-popup-close").addEventListener("click", hidePopup);
    el.querySelector("#tts-popup-play").addEventListener("click", togglePlayback);
    el.querySelector("#tts-popup-progress").addEventListener("input", handleProgressInput);
    el.querySelector("#tts-popup-progress").addEventListener("change", handleProgressCommit);

    // Make popup draggable
    let isDragging = false;
    let offsetX, offsetY;

    header.addEventListener("mousedown", (e) => {
      if (e.target.id === "tts-popup-close") return;
      isDragging = true;
      offsetX = e.clientX - el.getBoundingClientRect().left;
      offsetY = e.clientY - el.getBoundingClientRect().top;
      header.style.cursor = "grabbing";
    });

    document.addEventListener("mousemove", (e) => {
      if (!isDragging) return;

      const rect = el.getBoundingClientRect();
      const popupWidth = rect.width || el.offsetWidth || 320;
      const popupHeight = rect.height || el.offsetHeight || 160;
      const minLeft = POPUP_PADDING;
      const maxLeft = Math.max(POPUP_PADDING, window.innerWidth - popupWidth - POPUP_PADDING);
      const minTop = POPUP_PADDING;
      const maxTop = Math.max(POPUP_PADDING, window.innerHeight - popupHeight - POPUP_PADDING);
      const nextLeft = e.clientX - offsetX;
      const nextTop = e.clientY - offsetY;

      el.style.right = "auto";
      el.style.left = `${Math.min(maxLeft, Math.max(minLeft, nextLeft))}px`;
      el.style.top = `${Math.min(maxTop, Math.max(minTop, nextTop))}px`;
    });

    document.addEventListener("mouseup", () => {
      isDragging = false;
      header.style.cursor = "move";
    });

    return el;
  }

  function showPopupTopRight({ reposition = true } = {}) {
    if (!popup) popup = createPopup();
    popup.style.display = "block";

    if (!reposition) {
      return;
    }

    const top = POPUP_PADDING;

    popup.style.left = "auto";
    popup.style.right = `${POPUP_PADDING}px`;
    popup.style.top = `${top}px`;
  }

  function hidePopup() {
    if (popup) {
      popup.style.display = "none";
      chrome.runtime.sendMessage({ type: MESSAGES.TTS_STOP });
      resetPlaybackUi();
    }
  }

  function setPopupContent(text) {
    if (!popup) return;

    const body = popup.querySelector("#tts-translation-body");
    body.textContent = "";
    body.appendChild(renderMarkdown(text));
  }

  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
    const totalSeconds = Math.floor(seconds);
    const minutes = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${minutes}:${String(secs).padStart(2, "0")}`;
  }

  function setState(nextState) {
    uiState = nextState;
    if (!popup) return;

    const playButton = popup.querySelector("#tts-popup-play");
    const progress = popup.querySelector("#tts-popup-progress");

    if (uiState === UI_STATES.IDLE || uiState === UI_STATES.LOADING) {
      playButton.disabled = true;
      progress.disabled = true;
      playButton.textContent = "Play";
      return;
    }

    if (uiState === UI_STATES.READY) {
      playButton.disabled = sourceText.length === 0;
      progress.disabled = true;
      playButton.textContent = "Play";
      return;
    }

    playButton.disabled = false;
    progress.disabled = false;
    playButton.textContent = uiState === UI_STATES.PLAYING ? "Pause" : "Play";
  }

  function updateProgressUi(currentTime, duration) {
    currentTimeSeconds = Number.isFinite(currentTime) ? currentTime : 0;
    durationSeconds = Number.isFinite(duration) ? duration : 0;

    if (!popup) return;

    const progress = popup.querySelector("#tts-popup-progress");
    const time = popup.querySelector("#tts-popup-time");
    const progressValue = durationSeconds > 0 ? Math.round((currentTimeSeconds / durationSeconds) * 100) : 0;
    progress.value = String(Math.max(0, Math.min(100, progressValue)));
    time.textContent = `${formatTime(currentTimeSeconds)} / ${formatTime(durationSeconds)}`;
  }

  function resetPlaybackUi() {
    updateProgressUi(0, 0);
    setState(UI_STATES.IDLE);
  }

  function setSourceTextForPlayback(text) {
    sourceText = (text || "").trim();
    resetPlaybackUi();
  }

  function playSourceText() {
    if (!sourceText) return;
    if (uiState !== UI_STATES.READY) return;

    chrome.runtime.sendMessage({
      type: MESSAGES.TTS_SPEAK,
      text: sourceText,
    });

    setState(UI_STATES.PLAYING);
  }

  function togglePlayback() {
    if (uiState === UI_STATES.IDLE || uiState === UI_STATES.LOADING) {
      return;
    }

    if (!sourceText) return;

    if (uiState === UI_STATES.PLAYING) {
      chrome.runtime.sendMessage({ type: MESSAGES.TTS_PAUSE });
      setState(UI_STATES.PAUSED);
      return;
    }

    if (uiState === UI_STATES.PAUSED) {
      chrome.runtime.sendMessage({ type: MESSAGES.TTS_RESUME });
      setState(UI_STATES.PLAYING);
      return;
    }

    const isFinished = durationSeconds > 0 && currentTimeSeconds >= durationSeconds;

    if (isFinished || durationSeconds === 0) {
      playSourceText();
      return;
    }

    chrome.runtime.sendMessage({ type: MESSAGES.TTS_RESUME });
    setState(UI_STATES.PLAYING);
  }

  function handleProgressInput(event) {
    if (uiState !== UI_STATES.PLAYING && uiState !== UI_STATES.PAUSED) {
      return;
    }

    if (!popup) return;

    const value = Number(event.target.value);
    const previewTime = durationSeconds > 0 ? (value / 100) * durationSeconds : 0;
    const time = popup.querySelector("#tts-popup-time");
    time.textContent = `${formatTime(previewTime)} / ${formatTime(durationSeconds)}`;
  }

  function handleProgressCommit(event) {
    if (uiState !== UI_STATES.PLAYING && uiState !== UI_STATES.PAUSED) {
      return;
    }

    const value = Number(event.target.value);
    if (!Number.isFinite(value)) return;

    chrome.runtime.sendMessage({
      type: MESSAGES.TTS_SEEK,
      progress: Math.max(0, Math.min(100, value)),
    });
  }

  function showTranslation(text) {
    showPopupTopRight();
    setPopupContent("Translating…");
    setSourceTextForPlayback(markdownToSpeechText(text));
    setState(UI_STATES.READY);
    playSourceText();

    chrome.runtime.sendMessage(
      { type: MESSAGES.TRANSLATE, text },
      (response) => {
        if (chrome.runtime.lastError) {
          setPopupContent("Error: " + chrome.runtime.lastError.message);
          return;
        }
        if (response.error) {
          setPopupContent("Error: " + response.error);
        } else {
          setPopupContent(response.translation);
        }
      }
    );
  }

  /**
   * Captures the current selection as Markdown, preserving headings, lists,
   * emphasis and code from the page HTML. Falls back to plain text when the
   * selection has no DOM ranges (e.g. inside inputs).
   *
   * @returns {string} Markdown of the selection, or "" when nothing is selected.
   */
  function getSelectedMarkdown() {
    const selection = window.getSelection();
    const plainText = (selection?.toString() || "").trim();

    if (!plainText) return "";
    if (!selection.rangeCount) return plainText;

    const container = document.createElement("div");

    for (let i = 0; i < selection.rangeCount; i++) {
      container.appendChild(selection.getRangeAt(i).cloneContents());
    }

    // Drop navigation artifacts: internal anchors (heading permalinks, TOC)
    // and links without visible text, which would render as "[](#...)".
    for (const anchor of container.querySelectorAll("a")) {
      const href = anchor.getAttribute("href") || "";
      if (href.startsWith("#") || !anchor.textContent.trim()) {
        anchor.remove();
      }
    }

    try {
      return turndownService.turndown(container).trim() || plainText;
    } catch (error) {
      console.error("Selection to Markdown failed, using plain text:", error);
      return plainText;
    }
  }

  // Single listener routing all messages from the background script
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.type === "PING") {
      sendResponse({ alive: true });
      return true;
    }

    if (message.type === MESSAGES.UI_SHOW_LOADING) {
      showPopupTopRight();
      setPopupContent("Loading…");
      setSourceTextForPlayback("");
      setState(UI_STATES.LOADING);
      sendResponse({ received: true });
      return true;
    }

    if (message.type === MESSAGES.UI_SHOW_TRANSLATION) {
      showTranslation(message.text);

      sendResponse({ received: true });
      return true;
    }

    if (message.type === MESSAGES.UI_SPEAK_SELECTION) {
      const selectedText = getSelectedMarkdown();
      if (selectedText) {
        showTranslation(selectedText);
      }

      sendResponse({ received: true });
      return true;
    }

    if (message.type === MESSAGES.UI_TOGGLE_PLAYBACK) {
      togglePlayback();
      sendResponse({ received: true });
      return true;
    }

    if (message.type === MESSAGES.UI_AUDIO_PROGRESS) {
      updateProgressUi(message.currentTime, message.duration);
      if (uiState !== UI_STATES.LOADING && uiState !== UI_STATES.IDLE) {
        setState(message.paused ? UI_STATES.PAUSED : UI_STATES.PLAYING);
      }
      sendResponse({ received: true });
      return true;
    }

    if (message.type === MESSAGES.UI_AUDIO_ENDED) {
      updateProgressUi(message.duration, message.duration);
      setState(UI_STATES.READY);
      sendResponse({ received: true });
      return true;
    }
  });

})();
