// Quick, explainable moderation rules. Used by the API when the AI is off (and as a floor for
// obvious spam), and by the offline demo in the browser.

const SPAM_WORDS = /\b(buy now|cheap followers|free money|crypto giveaway|click here|limited offer|guaranteed income|work from home and earn|dm me for (price|offer)|casino|viagra|onlyfans)\b/i;
const TOXIC_WORDS = /\b(idiot|stupid|moron|loser|shut up|dumb ?ass|trash human|kill yourself|kys|hate you)\b/i;

/** Quick, explainable scores used when the AI is off (and as a floor for obvious spam). */
export function ruleScores(text) {
  const t = String(text || '');
  const links = (t.match(/https?:\/\//gi) || []).length;
  const letters = t.replace(/[^a-z]/gi, '');
  const caps = letters.length > 20 ? letters.replace(/[^A-Z]/g, '').length / letters.length : 0;
  let spam = 0;
  const why = [];
  if (SPAM_WORDS.test(t)) { spam += 0.75; why.push('sales words'); }
  if (links >= 3) { spam += 0.35; why.push(`${links} links`); }
  if (/(.)\1{7,}/.test(t)) { spam += 0.2; why.push('repeated characters'); }
  if (caps > 0.7) { spam += 0.2; why.push('all caps'); }
  let toxicity = 0;
  if (TOXIC_WORDS.test(t)) { toxicity += 0.8; why.push('insults'); }
  return { spam: Math.min(1, +spam.toFixed(2)), toxicity: Math.min(1, +toxicity.toFixed(2)), reason: why.join(', ') || 'looks fine', by: 'rules' };
}
