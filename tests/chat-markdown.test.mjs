import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { chatUrlTransform } from "../src/lib/chat-url.ts";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("GFM markdown renders bold text, linked documents, lists and tables", () => {
  const result = renderToStaticMarkup(createElement(Markdown, {
    remarkPlugins: [remarkGfm],
    skipHtml: true,
    urlTransform: chatUrlTransform,
    disallowedElements: ["img"],
  }, "**Wichtig**\n\n[Dokument](https://docs.google.com/document/d/example)\n\n- Erstens\n- Zweitens\n\n| A | B |\n| - | - |\n| 1 | 2 |"));
  assert.match(result, /<strong>Wichtig<\/strong>/);
  assert.match(result, /href="https:\/\/docs\.google\.com\/document\/d\/example"/);
  assert.match(result, /<li>Erstens<\/li>/);
  assert.match(result, /<table>/);
});

test("agent markdown may not execute raw HTML, script links or embedded remote images", () => {
  const result = renderToStaticMarkup(createElement(Markdown, {
    remarkPlugins: [remarkGfm],
    skipHtml: true,
    urlTransform: chatUrlTransform,
    disallowedElements: ["img"],
  }, "<script>alert(1)</script> [gefährlich](javascript:alert(1)) ![pixel](https://example.com/track.png)"));
  assert.doesNotMatch(result, /<script|javascript:|<img/);
  const component = read("src/components/chat-markdown.tsx");
  assert.match(component, /skipHtml/);
  assert.match(component, /disallowedElements=\{\["img"\]\}/);
  assert.doesNotMatch(component, /rehypeRaw|dangerouslySetInnerHTML/);
  assert.match(component, /urlTransform=\{chatUrlTransform\}/);
  assert.match(component, /noopener noreferrer/);
  assert.match(component, /target=\{external \? "_blank"/);
});

test("waiting animation identifies agent, remains accessible and respects reduced motion", () => {
  const chat = read("src/components/chat-panel.tsx");
  const styles = read("src/app/globals.css");
  assert.match(chat, /<ChatMarkdown text=\{item\.content\}/);
  assert.match(chat, /role="status" aria-live="polite"/);
  assert.match(chat, /chat-thinking-dots/);
  assert.match(chat, /waitingAgent/);
  assert.match(styles, /@keyframes chat-thinking-bounce/);
  assert.match(styles, /prefers-reduced-motion:reduce/);
});


test("Apple Mail Message-ID links survive Markdown rendering without enabling arbitrary schemes", () => {
  const valid = "message://%3Cexample.123%40mail.example.test%3E";
  const result = renderToStaticMarkup(createElement(Markdown, {
    urlTransform: chatUrlTransform,
    skipHtml: true,
    disallowedElements: ["img"],
  }, "[E-Mail in Apple Mail öffnen](" + valid + ")"));
  assert.match(result, /href="message:\/\/%3Cexample\.123%40mail\.example\.test%3E"/);
  for (const bad of [
    "message://evil.example", "message://%3Cno-at%3E",
    "message://%3Cfoo%40bar%3E?redirect=evil",
    "message://%3Cfoo%40bar%3E#fragment",
    "message://%3Cfoo%00%40bar%3E", "message://%3Cfoo%0A%40bar%3E",
    "message://%3Cfoo%FF%40bar%3E", "message://%3Cfoo%40bar%40baz%3E",
    "javascript:alert(1)", "data:text/html,hi", "file:///etc/passwd",
    "custom://test",
  ]) assert.equal(chatUrlTransform(bad, "href"), "", bad);
  assert.equal(chatUrlTransform(valid, "src"), "");
  assert.equal(chatUrlTransform("https://example.test", "href"), "https://example.test");
  assert.equal(chatUrlTransform("mailto:person@example.test", "href"), "mailto:person@example.test");
  assert.equal(chatUrlTransform("/dashboard/chat", "href"), "/dashboard/chat");
});
