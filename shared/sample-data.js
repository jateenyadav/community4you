// Sample content shared by the API seed (server/seed.js) and the offline demo (client/src/lib/mockBackend.js).

export const H = 3600000;
export const D = 24 * H;

export const SAMPLE_USERS = [
  { key: 'aria', name: 'Aria Mehta', bio: 'Frontend engineer and community organiser.' },
  { key: 'leo', name: 'Leo Park', bio: 'Backend dev who loves clean APIs.' },
  { key: 'sana', name: 'Sana Iqbal', bio: 'PyLadies lead, data science mentor.' },
  { key: 'kofi', name: 'Kofi Mensah', bio: 'DevOps, Kubernetes and coffee.' },
];

export const px = (id) => `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=1200`;

export const SAMPLE_COMMUNITIES = [
  { owner: 'aria', name: 'CODESS Cafe', tagline: 'A cosy space for women in tech', category: 'Women in Tech', tags: ['career', 'mentoring', 'interviews', 'women-in-tech'], cover: px(3184292), link: 'https://codess.cafe/', description: 'CODESS Cafe is a welcoming community for women and non-binary folks in software. We host mock interviews, resume reviews and weekly coffee chats.' },
  { owner: 'leo', name: 'Learn For Cause', tagline: 'Code for impact, not just resumes', category: 'Open Source', tags: ['open-source', 'react', 'node', 'nonprofit'], cover: px(1181675), link: '', description: 'We build open-source projects that help NGOs and small nonprofits. Beginner-friendly, mentor-supported, and shipping real software.' },
  { owner: 'sana', name: 'PyLadies Global', tagline: 'Empowering women through Python', category: 'Data Science', tags: ['python', 'data-science', 'pandas', 'women-in-tech'], cover: px(9553909), link: 'https://pyladies.com/', description: 'An international mentorship network for women using Python: data science, web dev, automation and more. All skill levels welcome.' },
  { owner: 'aria', name: 'Dev Career Collective', tagline: 'Level up from junior to senior', category: 'Career', tags: ['career', 'system-design', 'salary', 'interviews'], cover: px(3153201), link: '', description: 'Salary negotiation playbooks, system design study groups, and honest career advice from engineers who have been there.' },
  { owner: 'leo', name: 'Tech Writers Guild', tagline: 'Home for developers who write', category: 'Content', tags: ['writing', 'blogging', 'docs'], cover: px(261662), link: '', description: 'A guild of developers who write. Share drafts, get feedback, and grow your technical blog with a supportive crowd.' },
  { owner: 'sana', name: 'Open Source Saturdays', tagline: 'Ship your first PR with us', category: 'Open Source', tags: ['open-source', 'git', 'beginners'], cover: px(270348), link: '', description: 'Every Saturday we pair up to find good-first-issues and land contributions together. Bring your laptop and your curiosity.' },
  { owner: 'kofi', name: 'Cloud Native Circle', tagline: 'Kubernetes without the tears', category: 'DevOps', tags: ['devops', 'kubernetes', 'docker', 'cloud'], cover: px(1148820), link: '', description: 'Hands-on study group for containers, Kubernetes, CI/CD and observability. Monthly lab nights and a friendly help channel.' },
  { owner: 'kofi', name: 'React India', tagline: 'Hooks, servers and everything between', category: 'Frontend', tags: ['react', 'javascript', 'frontend', 'typescript'], cover: px(11035471), link: '', description: 'React developers across India sharing patterns, performance tips, job leads and meetups in Bengaluru, Pune and online.' },
];

// [community index, author, title, body, [[commenter, text]...], likes]
export const SAMPLE_POSTS = [
  [0, 'aria', 'Welcome to CODESS Cafe', 'Introduce yourself below! What are you working on this week?', [['leo', 'Welcome all! Ping me if you want to pair on anything backend.'], ['sana', 'Learning Rust this month. Anyone else?']], 3],
  [0, 'sana', 'Mock interview slots open', 'I have 3 mock interview slots this Friday. Drop a comment to grab one. Frontend or data roles.', [['aria', 'Friday 3pm works for me, frontend please.']], 2],
  [2, 'sana', 'Intro to pandas workshop', 'Saturday 5pm UTC. We will cover dataframes, filtering and groupby with real datasets. Notebook shared beforehand.', [['kofi', 'Will it be recorded?'], ['sana', 'Yes, recording goes up on Sunday.']], 3],
  [1, 'leo', 'New NGO project: food bank tracker', 'Looking for 2 React devs and 1 backend dev for a food bank inventory tracker. Weekly 30 minute sync, everything else async.', [['aria', 'Count me in for the React work.']], 1],
  [3, 'aria', 'How did you negotiate your last offer?', 'Share one thing that worked (or did not) when you negotiated. I will collect the best ones into a playbook.', [['leo', 'Having a competing offer in writing changed everything for me.'], ['kofi', 'Asking for the band before the first number helped.']], 4],
  [6, 'kofi', 'Lab night: zero-downtime deploys', 'This month we try rolling updates, readiness probes and a canary with two replicas. Bring a laptop with Docker installed.', [], 2],
  [7, 'kofi', 'Server Components: worth it yet?', 'We moved one dashboard to Server Components. Bundle went down a lot, but caching rules took a week to understand. Your experience?', [['aria', 'Same here. The mental model clicked after reading the RFC twice.']], 3],
];

export const SAMPLE_EVENTS = [
  [0, 'Resume review night', 'Bring your CV; we review in pairs for 15 minutes each.', 3 * D, 'Online (Zoom)', 30],
  [2, 'Pandas from zero', 'Hands-on notebook session for beginners.', 5 * D, 'Online', 0],
  [6, 'Kubernetes lab night', 'Rolling updates, probes and a canary deploy.', 9 * D, 'Bengaluru, Koramangala', 40],
  [7, 'React India monthly meetup', 'Two talks and open Q&A about React 19 in production.', 12 * D, 'Pune, Baner', 80],
];

// "Try demo": the visitor's own private community.
export const DEMO_COMMUNITY = {
  name: 'Weekend Builders', tagline: 'Side projects, shipped on Sundays', category: 'Open Source',
  tags: ['side-projects', 'react', 'node', 'open-source'], cover: px(3861969),
  description: 'Your demo community. You are the owner: edit it, promote moderators, review the moderation queue and plan events.',
};
export const DEMO_JOINS = ['codess-cafe', 'react-india'];
export const DEMO_INTERESTS = ['react', 'open-source', 'career'];

const fine = { spam: 0.03, toxicity: 0.01, reason: 'looks fine', by: 'rules' };
/** Posts in the demo community. 'me' is the demo visitor. One post and one comment wait in the queue. */
export const DEMO_POSTS = [
  { author: 'leo', title: 'Show and tell: my habit tracker', body: 'Built it with React and a tiny Express API over two weekends. Looking for feedback on the onboarding screen.', likes: ['aria', 'me'], ago: 5 * H, moderation: fine, comments: [
    { author: 'aria', body: 'Love the colours. The second onboarding step could be skipped for returning users.', ago: 4 * H },
    { author: 'kofi', body: 'This is a stupid idea, nobody needs another tracker.', ago: 3 * H, status: 'held', moderation: { spam: 0.05, toxicity: 0.82, reason: 'insults', by: 'rules' } },
  ] },
  { author: 'aria', title: 'Sunday plan: pair on open issues', body: 'Let us pick three small issues from our repos and pair for an hour each. Reply with yours.', likes: ['leo'], ago: 26 * H, moderation: fine, comments: [
    { author: 'leo', body: 'I will bring the date-picker bug from my repo.', ago: 20 * H, reports: [{ by: 'aria', reason: 'Check this is not off-topic' }] },
  ] },
  { author: 'kofi', title: 'CHEAP FOLLOWERS buy now', body: 'Buy now!!! Cheap followers and crypto giveaway, click here https://spam.example https://spam.example/2 https://spam.example/3', likes: [], ago: 2 * H, status: 'held', moderation: { spam: 0.96, toxicity: 0.05, reason: 'sales words, 3 links', by: 'rules' }, comments: [] },
];
export const DEMO_MEMBERS = [['aria', 'mod'], ['leo', 'member'], ['kofi', 'member']];
export const DEMO_EVENT = { title: 'Sunday build session', description: 'Two hours of focused building, then demos.', in: 2 * D, location: 'Online', rsvps: ['me', 'aria'] };
/** link: '{own}' is replaced with the demo community's slug. */
export const DEMO_NOTIFICATIONS = [
  { type: 'queue', text: '2 items are waiting in the Weekend Builders moderation queue.', link: '/c/{own}?tab=queue', ago: 2 * H },
  { type: 'comment', text: 'Aria Mehta replied in "Show and tell: my habit tracker".', link: '/c/{own}', ago: 4 * H },
  { type: 'event', text: 'New event in CODESS Cafe: Resume review night.', link: '/c/codess-cafe', ago: 30 * H, read: true },
];
