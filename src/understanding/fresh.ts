/**
 * Questions that only the web can answer: what has just happened, what something costs, who
 * is what at the moment. The model would say so itself and ask for a search, and that is one
 * whole answer waited for before the looking has even begun. When it is plain from the words
 * he looks at once.
 *
 * It has to be plain. What is about the person, or about Victor, or leans on what was said
 * before, goes to the model, which has all of that in front of it.
 */
const POLITE = /^(?:(?:hey|ok(?:ay)?|so|and|well|please|victor|sir),? +)*(?:(?:can|could|would|will) you (?:please )?(?:tell me|find out|check|look up|see|let me know)|(?:please )?(?:tell me|show me|give me|find out|check|let me know|look up|google|search(?: for)?)|do you (?:happen to )?know|i (?:want|need|would like|'d like) to know|what do you know about)(?: about| if| whether)?,? +/i;
const FRESH = /\b(?:latest|newest|most recent|breaking|headlines?|news|just (?:announced|released|happened|died)|right now|currently|at the moment|as of (?:today|now)|today'?s?|tonight'?s?|yesterday'?s?|last (?:night|week|weekend|month|game|match|race|fight)'?s?|this (?:morning|afternoon|evening|week|weekend|month|season|year)'?s?|202[6-9]|20[3-9]\d)\b/i;
const HAPPENED = /\b(?:who (?:won|wins|is winning|'?s winning|beat|scored|died|got (?:fired|elected|arrested))|who(?: is|'s) (?:the )?(?:current |new )?(?:president|prime minister|chancellor|ceo|champion|king|queen|pope|mayor|manager|coach|head coach|captain|owner)\b|(?:final |live )?scores?\b|results? (?:of|from|for)|standings|league table|fixtures|line-?ups?|release date|(?:when|what (?:time|day)) (?:is|does|do|did|will|are) .{2,70}\b(?:come out|coming out|released?|releas(?:es|ing)|starts?|begins?|airs?|opens?|plays?|playing|launch(?:es|ing)?|drop(?:s|ping)?|end(?:s|ing)?|close[sd]?|on)\b|how much (?:is|are|does|do|would) .{2,70}\b(?:cost|worth|tickets?|these days)\b|(?:price|cost) of|stock price|share price|exchange rate|box office|(?:is|are) .{2,50} (?:still )?(?:open|closed|down|alive|dead|available|sold out|out yet|cancel+ed)\b|reviews? (?:of|for)|best .{2,60} (?:in|for|under|near) )/i;
const PERSONAL = /\b(?:my|mine|our|ours|me|i|i'm|im|i've|i'd|i'll|we|we're|us|you|your|yours|you're|victor)\b/i;
/** It leans on something that was said before. */
const LEANS = /\b(?:it|its|it's|they|them|their|he|him|his|she|her|hers|this|that|those|these|there|then|same|another|other one|the (?:first|second|third|last|other) one)\b/i;
/** Things that are on this computer, and not on the web. */
const HERE = /\b(?:files?|folders?|documents?|notes?|notepad|calendar|inbox|e-?mails?|meetings?|appointments?|reminders?|alarms?|timers?|experiments?|simulations?|projects?|screenshots?|downloads?|desktop|clipboard|settings?|screen|windows?|tabs?|molecul\w*|globe|earthquakes?|weather|temperature|forecast)\b/i;
/** To be made or done, whatever it is about. */
const DO = /^(?:write|make|create|compose|draw|draft|remind|open|play|add|set|save|put|send|explain|describe|imagine|pretend|translate|summari[sz]e|read|start|stop|run|turn|build|design|paint|delete|move|copy|rename)\b/i;
const ASKS = /^(?:who|what|when|where|which|why|how|is|are|was|were|did|does|do|has|have|will|can|any|name|list)\b|\?\s*$/i;

/** What to search for, or null when it is not plain that it is to be searched for. */
export function onlyTheWebKnows(text: string, now: Date = new Date()): string | null {
  const said = text.trim().replace(/\u2019/g, "'");
  if (said.length > 220 || said.split(/\s+/).length < 3 || /\n/.test(said)) return null;
  const told = POLITE.test(said);
  const asked = said.replace(POLITE, '').trim();
  if (asked.split(/\s+/).length < 2 || (!told && !ASKS.test(asked) && !/\b(?:news|headlines?|scores?|results?|standings|price|release date)\b/i.test(asked))) return null;
  if (DO.test(asked) || (!FRESH.test(asked) && !HAPPENED.test(asked))) return null;
  if (PERSONAL.test(asked) || LEANS.test(asked.replace(/\b(?:is|was) there\b|\bthis (?:morning|afternoon|evening|week|weekend|month|season|year)\b|\bthat (?:won|won't|died|came)\b/gi, '')) || HERE.test(asked)) return null;
  // Sums are not news, whatever they are worth.
  if (/^how much is [\d\s.,+*/x\u00d7-]+\??$/i.test(asked)) return null;
  return withDay(asked.replace(/[?!.]+$/, ''), now);
}
const day = (at: Date): string => at.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
/** "Last night" is no use to a search page, and the date is. */
export function withDay(query: string, now: Date): string {
  if (/\b(?:19|20)\d\d\b/.test(query)) return query;
  if (/\b(?:yesterday|last night)\b/i.test(query)) return `${query} ${day(new Date(now.getTime() - 24 * 3.6e6))}`;
  if (/\b(?:today|tonight|this (?:morning|afternoon|evening))\b/i.test(query)) return `${query} ${day(now)}`;
  if (/\b(?:latest|newest|current(?:ly)?|right now|at the moment|this (?:week|weekend|month)|last (?:week|weekend|month|game|match|race|fight)|news|headlines?)\b/i.test(query)) return `${query} ${now.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}`;
  if (/\bthis (?:season|year)\b/i.test(query)) return `${query} ${now.getFullYear()}`;
  return query;
}
