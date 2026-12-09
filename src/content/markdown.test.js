import { describe, it, expect } from "vitest";
import { renderMarkdown, markdownToSpeechText } from "./markdown";

describe("renderMarkdown", () => {
  it("renders plain text as a single paragraph", () => {
    const fragment = renderMarkdown("Hola mundo");
    const paragraph = fragment.querySelector("p");

    expect(paragraph).not.toBeNull();
    expect(paragraph.textContent).toBe("Hola mundo");
  });

  it("renders headings with the right level", () => {
    const fragment = renderMarkdown("## Título");

    expect(fragment.querySelector("h2").textContent).toBe("Título");
  });

  it("renders bold and italic inline", () => {
    const fragment = renderMarkdown("Hola **negrita** y *cursiva*");
    const paragraph = fragment.querySelector("p");

    expect(paragraph.querySelector("strong").textContent).toBe("negrita");
    expect(paragraph.querySelector("em").textContent).toBe("cursiva");
  });

  it("renders inline code", () => {
    const fragment = renderMarkdown("Usa `npm run test`");
    const code = fragment.querySelector("p code");

    expect(code.textContent).toBe("npm run test");
  });

  it("renders unordered and ordered lists", () => {
    const fragment = renderMarkdown("- uno\n- dos\n\n1. primero\n2. segundo");

    expect(fragment.querySelectorAll("ul li").length).toBe(2);
    expect(fragment.querySelectorAll("ol li").length).toBe(2);
    expect(fragment.querySelector("ol li").textContent).toBe("primero");
  });

  it("renders fenced code blocks", () => {
    const fragment = renderMarkdown("```\nconst x = 1;\n```");

    expect(fragment.querySelector("pre code").textContent).toBe("const x = 1;");
  });

  it("renders blockquotes", () => {
    const fragment = renderMarkdown("> cita");

    expect(fragment.querySelector("blockquote").textContent).toBe("cita");
  });

  it("renders https links as anchors and http as plain text", () => {
    const fragment = renderMarkdown("[safe](https://example.com) [unsafe](http://example.com)");
    const anchors = fragment.querySelectorAll("a");

    expect(anchors[0].href).toContain("https://example.com");
    expect(anchors[0].target).toBe("_blank");
    expect(anchors[1].href).toBe("");
    expect(anchors[1].textContent).toBe("unsafe");
  });

  it("never interprets HTML (XSS-safe)", () => {
    const fragment = renderMarkdown("<img src=x onerror=alert(1)>");

    expect(fragment.querySelector("img")).toBeNull();
    expect(fragment.querySelector("p").textContent).toBe("<img src=x onerror=alert(1)>");
  });

  it("drops empty-text links like permalink anchors", () => {
    const fragment = renderMarkdown("Instalar [](#install)");

    expect(fragment.querySelector("a")).toBeNull();
    expect(fragment.querySelector("p").textContent.trim()).toBe("Instalar");
  });

  it("joins consecutive plain lines into one paragraph", () => {
    const fragment = renderMarkdown("línea uno\nlínea dos");

    expect(fragment.querySelectorAll("p").length).toBe(1);
    expect(fragment.querySelector("p").textContent).toBe("línea uno línea dos");
  });

  it("returns an empty fragment for empty input", () => {
    expect(renderMarkdown("").childNodes.length).toBe(0);
    expect(renderMarkdown(null).childNodes.length).toBe(0);
  });

  it("colors headings, bold and inline code distinctly", () => {
    const fragment = renderMarkdown("## Título\n\n**negrita** y `código`");

    expect(fragment.querySelector("h2").style.color).toBe("rgb(137, 180, 250)");
    expect(fragment.querySelector("strong").style.color).toBe("rgb(249, 226, 175)");
    expect(fragment.querySelector("code").style.color).toBe("rgb(166, 227, 161)");
  });

  it("highlights code block tokens", () => {
    const fragment = renderMarkdown('```\nconst x = "hola"; // nota\n```');
    const spans = fragment.querySelectorAll("pre code span");
    const colors = [...spans].map((span) => span.style.color);

    expect(spans.length).toBeGreaterThanOrEqual(3);
    expect(colors).toContain("rgb(203, 166, 247)"); // keyword
    expect(colors).toContain("rgb(166, 227, 161)"); // string
    expect(colors).toContain("rgb(108, 112, 134)"); // comment
  });
});

describe("markdownToSpeechText", () => {
  it("strips heading markers and emphasis", () => {
    expect(markdownToSpeechText("## Título\n\nEsto es **importante**")).toBe("Título\nEsto es importante");
  });

  it("separates list items with newlines", () => {
    expect(markdownToSpeechText("- uno\n- dos")).toBe("uno\ndos");
  });

  it("keeps link text but drops the URL", () => {
    expect(markdownToSpeechText("Lee [la documentación](https://example.com) ahora")).toBe(
      "Lee la documentación ahora"
    );
  });

  it("drops code fences and inline backticks", () => {
    expect(markdownToSpeechText("Usa `npm test`\n\n```\nconst x = 1;\n```")).toBe(
      "Usa npm test\nconst x = 1;"
    );
  });

  it("returns plain text unchanged", () => {
    expect(markdownToSpeechText("Hello")).toBe("Hello");
    expect(markdownToSpeechText("")).toBe("");
  });
});
