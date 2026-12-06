"use client";

import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { chatUrlTransform } from "../lib/chat-url";
import { parseEmailDraft } from "../lib/email-draft";
import { ChatEmailDraft } from "./chat-email-draft";

/**
 * Render untrusted agent output as Markdown, never as executable HTML.
 * The URL transformer retains the default policy, with a narrow exception
 * for Apple Mail Message-ID deep links.
 * Uploads/images are intentionally not part of the chat MVP.
 */
export function ChatMarkdown({ text }: { text: string }) {
  return <div className="chat-markdown">
    <Markdown
      remarkPlugins={[remarkGfm]}
      skipHtml
      urlTransform={chatUrlTransform}
      disallowedElements={["img"]}
      components={{
        pre({ node, children }) {
          const code = node?.children[0];
          if (code?.type === "element" && code.tagName === "code" &&
              Array.isArray(code.properties.className) && code.properties.className.includes("language-email-draft")) {
            const raw = code.children.map(child => child.type === "text" ? child.value : "").join("");
            const draft = parseEmailDraft(raw);
            if (draft) return <ChatEmailDraft draft={draft} />;
          }
          return <pre>{children}</pre>;
        },
        a({ href, title, children }) {
          if (!href) return <span>{children}</span>;
          const external = /^https?:\/\//i.test(href);
          return <a href={href} title={title}
            target={external ? "_blank" : undefined}
            rel={external ? "noopener noreferrer" : undefined}>
            {children}
          </a>;
        },
      }}>
      {text}
    </Markdown>
  </div>;
}
