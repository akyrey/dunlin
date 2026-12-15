/** Snippets (task 11.15): which apply where, searching them, and offering them as completions.
 * Pure apart from CodeMirror's completion types. */
import {
  type Completion,
  type CompletionContext,
  type CompletionResult,
  snippetCompletion,
} from "@codemirror/autocomplete";

import type { Snippet, SnippetDraft } from "../../ipc";

/** Above schema completions (which use no boost). */
const SNIPPET_BOOST = 50;
/** What a prefix is made of while typing: anything but spaces, quotes and punctuation that
 * ends a word in SQL. */
const PREFIX_CHARS = /[^\s()[\],;'"`]+/;
const PREFIX_AT_END = new RegExp(`${PREFIX_CHARS.source}$`);

export const byPrefix = (a: Snippet, b: Snippet): number =>
  a.prefix.localeCompare(b.prefix) ||
  a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

/** The connection's own snippets, then those for every connection. */
export function snippetsFor(snippets: readonly Snippet[], connectionId: string | null): Snippet[] {
  return [
    ...snippets.filter((s) => connectionId !== null && s.connectionId === connectionId),
    ...snippets.filter((s) => s.connectionId === null),
  ];
}

/** Snippets whose name, prefix or body contains `search`, case-insensitively. */
export function searchSnippets(snippets: readonly Snippet[], search: string): Snippet[] {
  const needle = search.trim().toLowerCase();
  if (!needle) return [...snippets];
  return snippets.filter((s) =>
    [s.name, s.prefix, s.body].some((field) => field.toLowerCase().includes(needle)),
  );
}

/** A copy to save as a new snippet, named so it stands apart from the original. */
export function duplicateDraft(snippet: Snippet): SnippetDraft {
  return {
    id: null,
    connectionId: snippet.connectionId,
    name: `${snippet.name} copy`,
    prefix: `${snippet.prefix}2`,
    body: snippet.body,
  };
}

function toCompletion(snippet: Snippet): Completion {
  return snippetCompletion(snippet.body, {
    label: snippet.prefix,
    detail: snippet.name,
    info: snippet.body,
    type: "text",
    boost: SNIPPET_BOOST,
  });
}

/** A completion source offering `snippetsOf()` by prefix; CodeMirror filters by the label. */
/** Synchronous, so it is also a `CompletionSource`. */
export type SnippetSource = (context: CompletionContext) => CompletionResult | null;

export function snippetSource(snippetsOf: () => readonly Snippet[]): SnippetSource {
  return (context: CompletionContext): CompletionResult | null => {
    const word = context.matchBefore(PREFIX_AT_END);
    if (!word && !context.explicit) return null;
    const snippets = snippetsOf();
    if (snippets.length === 0) return null;
    return {
      from: word?.from ?? context.pos,
      options: snippets.map(toCompletion),
      validFor: new RegExp(`^${PREFIX_CHARS.source}$`),
    };
  };
}
