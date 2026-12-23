/**
 * Recognising an installed local model from what somebody said.
 *
 * The spoken catalogue in `catalog.ts` is a fixed list of cloud models,
 * written by hand with aliases. Local models cannot work that way:
 * which ones exist is whatever Ollama happens to have pulled on this
 * machine, discovered at runtime, and the ids are not things anybody
 * says out loud - "llama3.1:8b", "qwen2.5-coder:14b".
 *
 * So the matching runs the other way round. Rather than asking "which
 * catalogue entry did they name", it asks "does what they said pick out
 * exactly one of the models actually installed". An id is split into the
 * parts a person would say - family, version, size - and a request has
 * to agree with all the parts it mentions.
 *
 * AMBIGUITY IS A REFUSAL, NOT A GUESS. With llama3.1:8b and
 * llama3.1:70b both installed, "use llama" names neither. Picking one
 * would be picking which machine-load of memory to commit to on a coin
 * flip, and the person would have no way of knowing it happened.
 */

/** A local model id, broken into the parts someone might say. */
interface Parts {
  id: string;
  /** "llama", "qwen", "deepseek-r1". */
  family: string;
  /** "3.1", "2.5". Empty when the name carries no version. */
  version: string;
  /** "8b", "70b". Empty when the id has no tag or the tag is "latest". */
  size: string;
}

export function splitModelId(id: string): Parts {
  const [name = '', tag = ''] = id.split(':');

  /*
    The family is the leading run of letters, and nothing cleverer.
    Real names are qwen2.5-coder, deepseek-r1, llama3.1 - a rule that
    tried to keep the whole stem produced "qwen2.5-coder" and
    "deepseek-r", neither of which anybody says. People say qwen,
    deepseek, llama, so that is what has to match.
  */
  const family = (/^[a-z]+/i.exec(name.trim())?.[0] ?? name.trim()).toLowerCase();

  /*
    Only a dotted version counts: 3.1, 2.5. The bare 1 in deepseek-r1
    is part of the name, not a version somebody would say, and reading
    it as one would make "use deepseek" fail to match its own model.
  */
  const version = (/(\d+\.\d+)/.exec(name)?.[1] ?? '').toLowerCase();

  const cleanTag = tag.trim().toLowerCase();
  const size = cleanTag === 'latest' ? '' : cleanTag;

  return { id, family, version, size };
}

/** Everything in the text, lowercased, with punctuation loosened. */
function normalise(text: string): string {
  return ` ${text.toLowerCase().replace(/[^a-z0-9.:-]+/g, ' ')} `;
}

/**
 * Which installed model the text names, or null when it names none or
 * cannot pick between several.
 */
export function matchLocalModel(text: string, installed: readonly string[]): string | null {
  const said = normalise(text);

  // An exact id, said or typed, wins outright and skips the rest.
  const exact = installed.filter((id) => said.includes(id.toLowerCase()));
  if (exact.length === 1) return exact[0] ?? null;

  const candidates = installed.filter((id) => {
    const parts = splitModelId(id);
    if (parts.family === '' || !said.includes(parts.family)) return false;

    // A version or size mentioned must agree; one left out is not a
    // constraint. "use llama 70b" rules out the 8b, "use llama" does not.
    const saidVersion = /\b(\d+\.\d+)\b/.exec(said)?.[1];
    if (saidVersion !== undefined && parts.version !== '' && saidVersion !== parts.version) {
      return false;
    }

    const saidSize = /\b(\d+\s?b)\b/.exec(said.replace(/\s+b\b/g, 'b'))?.[1];
    if (saidSize !== undefined && parts.size !== '' && saidSize !== parts.size) return false;

    return true;
  });

  return candidates.length === 1 ? (candidates[0] ?? null) : null;
}

/**
 * Why a request could not be acted on, for saying out loud.
 *
 * Separate from the match so the refusal can be specific: "which one"
 * is a different problem from "you do not have that", and reading the
 * wrong one sends somebody off to install something they already have.
 */
export function explainLocalMiss(text: string, installed: readonly string[]): string {
  if (installed.length === 0) {
    return 'No local models are installed. Pull one with Ollama first.';
  }

  const said = normalise(text);
  const family = installed.filter((id) => said.includes(splitModelId(id).family));

  if (family.length > 1) {
    return `You have ${family.join(', ')}. Which one?`;
  }

  return `I could not find that among your installed models: ${installed.join(', ')}.`;
}
