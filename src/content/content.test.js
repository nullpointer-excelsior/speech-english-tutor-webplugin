import { describe, it, expect, vi, beforeEach } from "vitest";

describe("Content Script", () => {
  beforeEach(async () => {
    document.body.innerHTML = "";
    vi.resetModules();
    vi.clearAllMocks();

    // Reset the global flag to allow re-loading the script
    delete globalThis.__ttsTranslationPopupLoaded;

    await import("./content.js?t=" + Date.now());

    // Small delay to ensure DOM is updated
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  it("does not inject the popup immediately on load (lazy initialization)", () => {
    const popup = document.getElementById("tts-translation-popup");
    expect(popup).toBeNull();
  });

  it("shows translation when UI_SHOW_TRANSLATION message is received", async () => {
    const onMessageListener = chrome.runtime.onMessage.addListener.mock.calls[0][0];
    const sendResponse = vi.fn();

    const message = { type: "UI_SHOW_TRANSLATION", text: "Hello" };
    onMessageListener(message, {}, sendResponse);

    const popup = document.getElementById("tts-translation-popup");
    expect(popup.style.display).toBe("block");

    const body = document.getElementById("tts-translation-body");
    expect(body.textContent).toBe("Translating…");

    // It should also send a TRANSLATE message to background
    expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: "TRANSLATE", text: "Hello" }),
      expect.any(Function)
    );

    expect(popup.style.top).toBe("12px");
    expect(popup.style.right).toBe("12px");
  });

  it("initiates playback when translation text is ready", () => {
    const onMessageListener = chrome.runtime.onMessage.addListener.mock.calls[0][0];

    onMessageListener({ type: "UI_SHOW_TRANSLATION", text: "Hello" }, {}, vi.fn());

    expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: "TTS_SPEAK", text: "Hello" }),
    );

    const playButton = document.getElementById("tts-popup-play");
    expect(playButton.textContent).toBe("Pause");
  });

  it("keeps top-right margin after long translation content", async () => {
    const onMessageListener = chrome.runtime.onMessage.addListener.mock.calls[0][0];

    onMessageListener({ type: "UI_SHOW_TRANSLATION", text: "Hello" }, {}, vi.fn());

    const translateCall = chrome.runtime.sendMessage.mock.calls.find(
      ([payload]) => payload?.type === "TRANSLATE"
    );
    const callback = translateCall[1];
    callback({ translation: "A".repeat(2000) });

    const popup = document.getElementById("tts-translation-popup");
    expect(popup.style.right).toBe("12px");
    expect(popup.style.top).toBe("12px");
  });

  it("renders the translation as markdown", async () => {
    const onMessageListener = chrome.runtime.onMessage.addListener.mock.calls[0][0];

    onMessageListener({ type: "UI_SHOW_TRANSLATION", text: "Hello" }, {}, vi.fn());

    const translateCall = chrome.runtime.sendMessage.mock.calls.find(
      ([payload]) => payload?.type === "TRANSLATE"
    );
    translateCall[1]({
      translation: "## Hola\n\nEsto es **importante** y `código`.",
    });

    const body = document.getElementById("tts-translation-body");
    expect(body.querySelector("h2").textContent).toBe("Hola");
    expect(body.querySelector("strong").textContent).toBe("importante");
    expect(body.querySelector("code").textContent).toBe("código");
  });

  it("closes the popup when close button is clicked", () => {
    const onMessageListener = chrome.runtime.onMessage.addListener.mock.calls[0][0];
    onMessageListener({ type: "UI_SHOW_TRANSLATION", text: "Hello" }, {}, vi.fn());

    const closeButton = document.getElementById("tts-popup-close");
    closeButton.click();

    const popup = document.getElementById("tts-translation-popup");
    expect(popup.style.display).toBe("none");
    expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({ type: "TTS_STOP" });
  });

  it("handles audio progress updates", () => {
    const onMessageListener = chrome.runtime.onMessage.addListener.mock.calls[0][0];

    onMessageListener({ type: "UI_SHOW_TRANSLATION", text: "Hello" }, {}, vi.fn());

    onMessageListener({
      type: "UI_AUDIO_PROGRESS",
      currentTime: 5,
      duration: 10,
      paused: false,
    }, {}, vi.fn());

    const time = document.getElementById("tts-popup-time");
    expect(time.textContent).toContain("0:05 / 0:10");
    
    const playButton = document.getElementById("tts-popup-play");
    expect(playButton.textContent).toBe("Pause");
  });

  it("keeps controls disabled while loading and ignores playback toggle", () => {
    const onMessageListener = chrome.runtime.onMessage.addListener.mock.calls[0][0];

    onMessageListener({ type: "UI_SHOW_LOADING" }, {}, vi.fn());

    const playButton = document.getElementById("tts-popup-play");
    const progress = document.getElementById("tts-popup-progress");

    expect(playButton.disabled).toBe(true);
    expect(progress.disabled).toBe(true);

    const callsBeforeClick = chrome.runtime.sendMessage.mock.calls.length;
    playButton.click();

    expect(chrome.runtime.sendMessage.mock.calls.length).toBe(callsBeforeClick);
  });

  it("keeps initial playback disabled when source text is empty", () => {
    const onMessageListener = chrome.runtime.onMessage.addListener.mock.calls[0][0];

    onMessageListener({ type: "UI_SHOW_TRANSLATION", text: "   " }, {}, vi.fn());

    const playButton = document.getElementById("tts-popup-play");
    const progress = document.getElementById("tts-popup-progress");

    expect(playButton.disabled).toBe(true);
    expect(progress.disabled).toBe(true);
    expect(chrome.runtime.sendMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: "TTS_SPEAK" }),
    );
  });

  it("speaks the selected text when UI_SPEAK_SELECTION is received", () => {
    const onMessageListener = chrome.runtime.onMessage.addListener.mock.calls[0][0];
    const sendResponse = vi.fn();
    vi.spyOn(window, "getSelection").mockReturnValue({ toString: () => "  Selected text  " });

    onMessageListener({ type: "UI_SPEAK_SELECTION" }, {}, sendResponse);

    expect(sendResponse).toHaveBeenCalledWith({ received: true });
    expect(document.getElementById("tts-translation-popup").style.display).toBe("block");
    expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: "TTS_SPEAK", text: "Selected text" }),
    );
    expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: "TRANSLATE", text: "Selected text" }),
      expect.any(Function),
    );
  });

  it("ignores UI_SPEAK_SELECTION when there is no selection", () => {
    const onMessageListener = chrome.runtime.onMessage.addListener.mock.calls[0][0];
    const sendResponse = vi.fn();
    vi.spyOn(window, "getSelection").mockReturnValue({ toString: () => "   " });

    onMessageListener({ type: "UI_SPEAK_SELECTION" }, {}, sendResponse);

    expect(sendResponse).toHaveBeenCalledWith({ received: true });
    expect(document.getElementById("tts-translation-popup")).toBeNull();
  });

  it("sends selection markdown to translation and plain text to TTS", () => {
    const onMessageListener = chrome.runtime.onMessage.addListener.mock.calls[0][0];

    const source = document.createElement("div");
    source.innerHTML = "<h2>Features</h2><ul><li><strong>Natural</strong> scheduling</li></ul>";
    document.body.appendChild(source);

    const range = document.createRange();
    range.selectNodeContents(source);
    vi.spyOn(window, "getSelection").mockReturnValue({
      toString: () => "Features Natural scheduling",
      rangeCount: 1,
      getRangeAt: () => range,
    });

    onMessageListener({ type: "UI_SPEAK_SELECTION" }, {}, vi.fn());

    const translateCall = chrome.runtime.sendMessage.mock.calls.find(
      ([payload]) => payload?.type === "TRANSLATE"
    );
    expect(translateCall[0].text).toContain("## Features");
    expect(translateCall[0].text).toContain("**Natural**");

    const speakCall = chrome.runtime.sendMessage.mock.calls.find(
      ([payload]) => payload?.type === "TTS_SPEAK"
    );
    expect(speakCall[0].text).toBe("Features\nNatural scheduling");
  });

  it("strips heading permalink anchors from the selection", () => {
    const onMessageListener = chrome.runtime.onMessage.addListener.mock.calls[0][0];

    const source = document.createElement("div");
    source.innerHTML = '<h2>Instalar <a href="#install">🔗</a></h2><p>Usa el comando.</p>';
    document.body.appendChild(source);

    const range = document.createRange();
    range.selectNodeContents(source);
    vi.spyOn(window, "getSelection").mockReturnValue({
      toString: () => "Instalar 🔗 Usa el comando.",
      rangeCount: 1,
      getRangeAt: () => range,
    });

    onMessageListener({ type: "UI_SPEAK_SELECTION" }, {}, vi.fn());

    const translateCall = chrome.runtime.sendMessage.mock.calls.find(
      ([payload]) => payload?.type === "TRANSLATE"
    );
    expect(translateCall[0].text).not.toContain("#install");
    expect(translateCall[0].text).not.toContain("🔗");
    expect(translateCall[0].text).toContain("## Instalar");
  });

  it("pauses playback when UI_TOGGLE_PLAYBACK is received while playing", () => {
    const onMessageListener = chrome.runtime.onMessage.addListener.mock.calls[0][0];
    const sendResponse = vi.fn();

    onMessageListener({ type: "UI_SHOW_TRANSLATION", text: "Hello" }, {}, vi.fn());
    onMessageListener({ type: "UI_TOGGLE_PLAYBACK" }, {}, sendResponse);

    expect(sendResponse).toHaveBeenCalledWith({ received: true });
    expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({ type: "TTS_PAUSE" });

    const playButton = document.getElementById("tts-popup-play");
    expect(playButton.textContent).toBe("Play");
  });

  it("transitions to READY when playback ends", () => {
    const onMessageListener = chrome.runtime.onMessage.addListener.mock.calls[0][0];

    onMessageListener({ type: "UI_SHOW_TRANSLATION", text: "Hello" }, {}, vi.fn());
    onMessageListener({
      type: "UI_AUDIO_PROGRESS",
      currentTime: 5,
      duration: 10,
      paused: false,
    }, {}, vi.fn());
    onMessageListener({ type: "UI_AUDIO_ENDED", duration: 10 }, {}, vi.fn());

    const playButton = document.getElementById("tts-popup-play");
    const progress = document.getElementById("tts-popup-progress");
    const time = document.getElementById("tts-popup-time");

    expect(playButton.textContent).toBe("Play");
    expect(playButton.disabled).toBe(false);
    expect(progress.disabled).toBe(true);
    expect(time.textContent).toContain("0:10 / 0:10");
  });
});
