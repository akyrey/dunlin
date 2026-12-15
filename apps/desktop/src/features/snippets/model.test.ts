import { CompletionContext } from "@codemirror/autocomplete";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import type { Snippet } from "../../ipc";
import { duplicateDraft, searchSnippets, snippetSource, snippetsFor } from "./model";

const snippet = (prefix: string, connectionId: string | null = null): Snippet => ({
  id: prefix,
  connectionId,
  name: `${prefix} name`,
  prefix,
  body: `SELECT \${1:${prefix}};`,
  updatedAt: 0,
});

const contextAt = (doc: string, explicit = false) =>
  new CompletionContext(EditorState.create({ doc }), doc.length, explicit);

describe("snippets", () => {
  it("offers a connection's own snippets, then those for every connection", () => {
    const all = [snippet("a", "c1"), snippet("b"), snippet("c", "c2")];

    expect(snippetsFor(all, "c1").map((s) => s.prefix)).toEqual(["a", "b"]);
    expect(snippetsFor(all, null).map((s) => s.prefix)).toEqual(["b"]);
  });

  it("searches names, prefixes and bodies", () => {
    const all = [snippet("sel"), { ...snippet("ins"), name: "Insert row" }];

    expect(searchSnippets(all, "ROW").map((s) => s.prefix)).toEqual(["ins"]);
    expect(searchSnippets(all, "${1:sel}").map((s) => s.prefix)).toEqual(["sel"]);
    expect(searchSnippets(all, " ")).toHaveLength(2);
  });

  it("duplicates as a new snippet with a different prefix", () => {
    expect(duplicateDraft(snippet("sel", "c1"))).toEqual({
      id: null,
      connectionId: "c1",
      name: "sel name copy",
      prefix: "sel2",
      body: "SELECT ${1:sel};",
    });
  });

  it("completes the word before the cursor with boosted snippets", () => {
    const source = snippetSource(() => [snippet("sel")]);

    const result = source(contextAt("WHERE x = 1;\nse"));

    expect(result?.from).toBe(13);
    const option = result?.options[0];
    expect(option).toMatchObject({ label: "sel", boost: 50 });
  });

  it("stays quiet without a word unless asked, and without snippets", () => {
    expect(snippetSource(() => [snippet("sel")])(contextAt("SELECT 1; "))).toBeNull();
    expect(snippetSource(() => [snippet("sel")])(contextAt("", true))).not.toBeNull();
    expect(snippetSource(() => [])(contextAt("se"))).toBeNull();
  });
});
