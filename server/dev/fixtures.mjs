// Canned answers for the fake AI (local dev + tests). The first key found in the prompt wins.
// Keys are matched against JSON-escaped text, so they never contain double quotes.

const lastUser = (body) => String([...body.messages].reverse().find((m) => m.role === 'user')?.content || '');

export default {
  'content moderator for developer communities': (body) => {
    const text = lastUser(body).toLowerCase();
    const spam = /buy now|cheap followers|crypto giveaway|limited offer/.test(text) ? 0.95 : /sponsored|discount/.test(text) ? 0.5 : 0.04;
    const toxicity = /idiot|stupid|moron|loser/.test(text) ? 0.9 : 0.02;
    return { spam, toxicity, reason: spam > 0.7 ? 'Selling followers with links' : toxicity > 0.7 ? 'Insults another member' : 'On-topic and polite' };
  },
  'summarise a discussion thread': (body) => {
    const replies = (lastUser(body).match(/Replies \((\d+)\)/) || [])[1] || '0';
    return { tldr: `Fake thread summary from ${replies} replies.`, points: ['People offered to help.', 'A time was agreed.'] };
  },
  'summarise what a community has been talking about': { tldr: 'Fake community summary: members share projects and plan sessions.', points: ['Show and tell posts', 'Pairing on open issues'] },
  'help a member write a clear': (body) => {
    const idea = (lastUser(body).split('<<<\n')[1] || '').split('\n>>>')[0].trim();
    return { title: `Draft: ${idea.slice(0, 60)}`, body: `Hi everyone! ${idea}. Would anyone like to join? Reply below with a time that works for you.` };
  },
};
