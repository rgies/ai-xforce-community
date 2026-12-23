import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("Chat tables live in the portal schema with cascade deletion; access is owner or member", () => {
  const sql = read("src/lib/chat-store.ts");
  assert.ok(sql.includes("CREATE TABLE IF NOT EXISTS ai_portal.conversations"));
  assert.ok(sql.includes("CREATE TABLE IF NOT EXISTS ai_portal.messages"));
  assert.ok(sql.includes('REFERENCES ai_portal."user"(id) ON DELETE CASCADE'));
  assert.ok(sql.includes("REFERENCES ai_portal.conversations(id) ON DELETE CASCADE"));
  assert.ok(sql.includes("WHERE id = $1 AND user_id = $2"));
  assert.ok(sql.includes("CREATE TABLE IF NOT EXISTS ai_portal.conversation_members"));
  assert.ok(sql.includes("WHERE c.id = $1 AND ${ACCESS}"));
  assert.ok(sql.includes("const ACCESS = `(c.user_id = $2 OR EXISTS (SELECT 1 FROM ai_portal.conversation_members cm WHERE cm.conversation_id = c.id AND cm.user_id = $2))`"));
  assert.ok(sql.includes("FOR UPDATE"));
  assert.ok(!sql.includes("/api/v1/workflows"));
  assert.ok(!sql.includes("n8n."));
});

test("Request IDs deduplicate before invoking any agent", () => {
  const sql = read("src/lib/chat-store.ts");
  const route = read("src/app/api/workforce/chat/route.ts");
  const start = route.indexOf("await beginUserMessage(");
  const execute = route.indexOf("await createWorkforceGateway(config).sendMessage(");
  const complete = route.indexOf("await completeUserMessage(");
  assert.ok(start >= 0 && execute > start && complete > execute);
  assert.ok(sql.includes("ON CONFLICT (id) DO NOTHING"));
  assert.ok(route.includes('started === "duplicate"'));
  assert.ok(route.includes("markMessageUncertain"));
  assert.ok(sql.includes("status = 'uncertain'"));
  assert.ok(route.includes('createHash("sha256")'));
  assert.ok(route.includes("session.user.id"));
});

test("History API uses auth and origin checks and never exposes another user's data", () => {
  const guard = read("src/lib/chat-auth.ts");
  const list = read("src/app/api/chat/conversations/route.ts");
  const item = read("src/app/api/chat/conversations/[id]/route.ts");
  assert.ok(guard.includes("guardWorkforceRequest(request, { write })"));
  assert.ok(list.includes("chatUser(request, true)"));
  assert.ok(item.includes("chatUser(request, true)"));
  assert.ok(item.includes("validChatUuid"));
  assert.ok(item.includes("deleteConversation(userId, id)"));
});

test("Chat UI can create, open, delete and refresh saved chats without extra services", () => {
  const ui = read("src/components/chat-panel.tsx");
  const styles = read("src/app/globals.css");
  assert.ok(ui.includes("Neuer Chat"));
  assert.ok(ui.includes("Gespräch löschen"));
  assert.ok(ui.includes("/api/chat/conversations"));
  assert.ok(ui.includes("conversationId, requestId"));
  assert.ok(ui.includes("requestId = crypto.randomUUID()"));
  assert.ok(ui.includes("<ChatMarkdown text={item.content} />"));
  assert.ok(ui.includes("findMention"));
  assert.ok(ui.includes("chat-thinking-dots"));
  assert.ok(styles.includes(".chat-workspace"));
  assert.ok(!ui.includes("localStorage"));
  assert.ok(!ui.includes("MediaRecorder"));
});

test("Chat history uses bounded visible-tab read-only auto-sync instead of a permanent refresh button", () => {
  const ui = read("src/components/chat-panel.tsx");
  assert.ok(!ui.includes("Verlauf aktualisieren"));
  const sync = ui.slice(ui.indexOf("const pendingUntil"), ui.indexOf("const scopedAgents"));
  assert.ok(sync.includes('item.status === "pending"'));
  assert.ok(sync.includes("180_000"));
  assert.ok(sync.includes('document.visibilityState === "visible"'));
  assert.ok(sync.includes("Date.now() + 5000 <= pendingUntil"));
  assert.ok(sync.includes("Date.now() - lastAttempt >= 30_000"));
  assert.ok(sync.includes("inFlight"));
  assert.ok(sync.includes("activeRef.current !== id"));
  assert.ok(sync.includes("sendingRef.current"));
  assert.ok(sync.includes("controller.abort()"));
  assert.ok(sync.includes('window.removeEventListener("focus"'));
  assert.ok(!sync.includes('method: "POST"'));
  assert.ok(!sync.includes("setInput("));
  assert.ok(!sync.includes("setSelectedAgentId("));
  assert.ok(ui.includes("stickToBottom.current"));
  assert.ok(ui.includes("syncError && activeConversationId"));
});

 test("Chat deletion opens the shared design dialog and sends DELETE only after confirmation", () => {
  const ui = read("src/components/chat-panel.tsx");
  const deletion = ui.slice(ui.indexOf("async function removeConversation"), ui.indexOf("function updateInput"));
  assert.ok(!deletion.includes("window.confirm"));
  assert.ok(deletion.includes('method: "DELETE"'));
  assert.ok(ui.includes("onClick={() => { setRowMenu(null); setDeleteTarget(rowMenuConversation); }}"));
  assert.ok(ui.includes('<ConfirmDialog title={deleteTarget.ownerId && deleteTarget.ownerId !== me.id ? "Gespräch verlassen?" : "Gespräch löschen?"}'));
  assert.ok(ui.includes("onCancel={() => setDeleteTarget(null)}"));
  assert.ok(ui.includes("onConfirm={() => void removeConversation(deleteTarget.id)}"));
  assert.ok(ui.includes("Laufende Team-Aufträge werden dadurch nicht abgebrochen."));
  const dialog = read("src/components/confirm-dialog.tsx");
  assert.ok(dialog.includes("dialog.showModal()"));
  assert.ok(dialog.includes("cancel.current?.focus()"));
  assert.ok(dialog.includes("onCancel={event=>{event.preventDefault();onCancel();}}"));
});

test("Conversation titles are kept intact and the delete dialog truncates visually", () => {
  const store = read("src/lib/chat-store.ts");
  const ui = read("src/components/chat-panel.tsx");
  const css = read("src/components/confirm-dialog.css");
  assert.ok(store.includes("const title = normalizeConversationTitle(input.text);"));
  assert.ok(!store.includes(".trim().slice(0, 80)"));
  assert.ok(store.includes("fullTitle.startsWith(conversation.title)"));
  assert.ok(store.includes("conversation.title.length !== 80"));
  assert.ok(store.includes("m.conversation_id = conversations.id AND m.role = 'user'"));
  assert.ok(store.includes("restoreConversationTitle(row)"));
  assert.ok(store.includes("conversation: restoreConversationTitle(result.rows[0])"));
  assert.ok(ui.includes('title={deleteTarget.title}><span className="xf-confirm-subject-title">{deleteTarget.title}</span>'));
  assert.match(css, /\.xf-confirm-subject-title\{[^}]*-webkit-line-clamp:2;[^}]*overflow:hidden;[^}]*text-overflow:ellipsis/);
});

test("Conversations can be renamed by their owner only, without reordering or touching n8n", () => {
  const store = read("src/lib/chat-store.ts");
  const item = read("src/app/api/chat/conversations/[id]/route.ts");
  const rename = store.slice(store.indexOf("export async function renameConversation"), store.indexOf("/** Portal-only pin state"));
  assert.ok(rename.includes("UPDATE ai_portal.conversations SET title = $3"));
  assert.ok(rename.includes("WHERE id = $1 AND user_id = $2"));
  assert.ok(!rename.includes("updated_at"));
  assert.ok(store.includes("CONVERSATION_TITLE_MAX = 120"));
  const patch = item.slice(item.indexOf("export async function PATCH"));
  assert.ok(patch.includes("chatUser(request, true)"));
  assert.ok(patch.includes("validChatUuid(id)"));
  assert.ok(patch.includes("validConversationTitle(body?.title)"));
  assert.ok(patch.includes("renameConversation(userId, id, title)"));
  // An own name survives the first message: only the default title is replaced automatically.
  assert.ok(store.includes("title = CASE WHEN title = 'Neuer Chat' THEN $3 ELSE title END"));
});

test("Chat list offers search and inline renaming; history keeps a pinned compact composer", () => {
  const ui = read("src/components/chat-panel.tsx");
  const css = read("src/app/globals.css");
  assert.ok(ui.includes('aria-label="Gespräche durchsuchen"'));
  assert.ok(ui.includes('toLocaleLowerCase("de").includes(searchTerm)'));
  assert.ok(ui.includes("Suche zurücksetzen"));
  assert.ok(ui.includes('method: "PATCH"'));
  assert.ok(ui.includes('event.key === "Escape"'));
  assert.ok(ui.includes("Zur neuesten Nachricht"));
  assert.ok(ui.includes("prefers-reduced-motion: reduce"));
  assert.ok(ui.includes('className="chat-recipient-chip"'));
  assert.ok(ui.includes("rows={1}"));
  assert.ok(ui.includes('"--chat-top"'));
  assert.match(css, /\.chat-dock\{position:sticky;bottom:0/);
  // Phones: no right-hand reserve; the help launcher gets a strip below the composer instead.
  assert.match(css, /max-width:700px\)\{[^}]*\}?[\s\S]*?\.chat-dock\{padding-right:0\}/);
  assert.match(css, /\.site:has\(\.xfc-launcher\) \.chat-dock\{padding-bottom:calc\(max\(24px,env\(safe-area-inset-bottom,0px\)\) \+ 56px/);
  assert.match(css, /--chat-fit:max\(30rem,calc\(100dvh - var\(--chat-top/);
  // Phones: list collapsed behind a toggle, panel fits below its measured top, composer row never wraps.
  assert.ok(ui.includes('className="chat-list-toggle" aria-expanded={listOpen}'));
  assert.ok(ui.includes('"--chat-panel-top"'));
  assert.match(css, /\.chat-sidebar:not\(\.list-open\) :is\(\.chat-search,\.chat-sidebar-heading,\.chat-conversation-list\)\{display:none\}/);
  assert.match(css, /\.chat-workspace \.chat-panel\{height:max\(22rem,calc\(100dvh - var\(--chat-panel-top/);
  assert.match(css, /\.chat-bar \.chat-recipient-picker\{order:-1;flex:1 0 100%/);
  assert.match(css, /\.chat-list-toggle\{display:none/);
  // Search and rename never send messages or touch the composer state.
  const rename = ui.slice(ui.indexOf("async function saveRename"), ui.indexOf("function jumpToLatest"));
  assert.ok(!rename.includes("setInput("));
  assert.ok(!rename.includes("/api/workforce/"));
});

test("Conversations can be pinned by their owner; pinned ones are listed first without changing activity order", () => {
  const store = read("src/lib/chat-store.ts");
  const item = read("src/app/api/chat/conversations/[id]/route.ts");
  const ui = read("src/components/chat-panel.tsx");
  assert.ok(store.includes("ALTER TABLE ai_portal.conversations ADD COLUMN IF NOT EXISTS pinned_at TIMESTAMPTZ"));
  assert.ok(store.includes("ORDER BY (CASE WHEN conversations.user_id = $1 THEN conversations.pinned_at ELSE me.pinned_at END IS NULL), conversations.updated_at DESC, conversations.id DESC"));
  const pin = store.slice(store.indexOf("export async function setConversationPinned"), store.indexOf("export type BeginMessageResult"));
  assert.ok(pin.includes("WHERE id = $1 AND user_id = $2"));
  assert.ok(pin.includes("COALESCE(pinned_at, NOW())"));
  assert.ok(!pin.includes("updated_at ="));
  const patch = item.slice(item.indexOf("export async function PATCH"));
  assert.ok(patch.includes('typeof body?.pinned !== "boolean"'));
  assert.ok(patch.includes("setConversationPinned(userId, id, body?.pinned === true)"));
  assert.ok(patch.includes("hasTitle === hasPinned"));
  // One "…" menu per row holds every action; the chat still opens the most recent conversation.
  assert.ok(ui.includes('className="chat-conversation-more"'));
  assert.ok(ui.includes('role="menu"'));
  for (const label of ["Umbenennen", '"Lösen" : "Anheften"', "Löschen", "Angeheftet"]) assert.ok(ui.includes(label), label);
  assert.ok(ui.includes("JSON.stringify({ pinned: !conversation.pinnedAt })"));
  assert.ok(ui.includes("mostRecent(historyResult.value.conversations)"));
  const css = read("src/app/globals.css");
  assert.match(css, /\.chat-conversation-row:is\(:hover,:focus-within,\.menu-open\) \.chat-conversation-more\{display:grid\}/);
  assert.match(css, /@media\(hover:none\)\{\.chat-conversation-more\{display:grid\}/);
});

test("New chat focuses the composer only after loading has unlocked it", () => {
  const panel = read("src/components/chat-panel.tsx");
  assert.ok(panel.includes("focusAfterLoad.current = (await createConversation()).id;"));
  assert.match(panel, /setLoadingMessages\(false\);\s+if \(focusAfterLoad\.current === activeConversationId\)/);
  assert.ok(panel.includes("if (focusRequest) inputRef.current?.focus();"));
  // Jeder Einstieg in den Chat (Personalakte, Dashboard, Team, Menü) außer einem gezielt geöffneten Gespräch.
  assert.match(panel, /if \(!requested\) \{\s+if \(first\) focusAfterLoad\.current = first; else setFocusRequest/);
});
