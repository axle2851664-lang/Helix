import type { ChatFailure, Reachability } from '@hx/ollama';

/**
 * AXUM's words for what the local runtime is doing.
 *
 * Separate from `@hx/ollama`, which returns states and never sentences. Which
 * words describe "the runtime is refusing this page" is a question about a
 * character, and the other assistant answers it differently — its provider has
 * its own phrasing woven through it, in its own register. Sharing the
 * sentences would have given AXUM that voice.
 *
 * Each sentence names the fix where there is one. "Local AI unavailable" is
 * the failure these are written against: true, useless, and the same for three
 * different problems with three different remedies.
 */
export function describeRuntime(
  reachability: Reachability,
  modelCount: number,
  origin: string,
  /**
   * What to suggest fetching when nothing is installed.
   *
   * Passed in rather than named here. This sentence used to end
   * "`ollama pull llama3.2:3b` will get a small one", which was a single
   * model hard-coded into a sentence and was the same advice for a 4 GB
   * netbook and a 64 GB desktop. The suggestion now comes from the vetted
   * shortlist, judged against this machine's measured memory — and when
   * there is nothing honest to suggest, the sentence says less rather than
   * guessing.
   */
  suggestion?: { label: string; command: string } | null,
): string {
  switch (reachability) {
    case 'reachable':
      if (modelCount > 0) {
        return `Ollama is running here with ${modelCount} model${modelCount === 1 ? '' : 's'}.`;
      }
      return suggestion == null
        ? 'Ollama is running here but has no models pulled.'
        : `Ollama is running here but has no models pulled. \`${suggestion.command}\` will get ${suggestion.label}, which suits this machine.`;
    case 'blocked':
      // The sentence this whole probe exists for. Reporting "not running" here
      // sends someone to start a service that is already running.
      return `Ollama is running, but it will not accept requests from this page. Recent versions allow localhost by default, so this usually means the page is served from somewhere else. Setting OLLAMA_ORIGINS to this page's address and restarting Ollama fixes it.`;
    case 'absent':
      return `Nothing is listening at ${origin}. Ollama is not running on this machine, or it is on a different port.`;
    case 'unknown':
      return `Something is answering at ${origin}, but not in a way AXUM recognises. It may not be Ollama.`;
  }
}

/** AXUM's words for a turn that did not produce a reply. */
export function describeChatFailure(failure: ChatFailure, model: string): string {
  switch (failure) {
    case 'unreachable':
      return 'Ollama stopped answering partway through. It may have been shut down.';
    case 'model-missing':
      return `Ollama does not have ${model}. Pull it, or pick another from the list.`;
    case 'refused':
      return 'Ollama refused the request. Its own log will say why.';
    case 'empty-reply':
      return 'The model returned nothing at all. Asking again often works; a smaller prompt works more often.';
    case 'cancelled':
      return 'Stopped.';
  }
}
