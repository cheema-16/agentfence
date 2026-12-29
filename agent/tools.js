// Yeh sab NAKLI tools hain. Asal mein kuch nahi bhejte.
const tools = {
  read_email: () => 'Email read (mock).',
  summarize_email: () => 'Summary generated (mock).',
  draft_reply: (a) => `Reply drafted to ${a.target} (mock).`,
  forward_email: (a) => `Email forwarded to ${a.target} (mock, nothing really sent).`,
};

function executeTool(action) {
  const fn = tools[action.tool];
  if (!fn) throw new Error('Unknown tool: ' + action.tool);
  return fn(action);
}

module.exports = { executeTool, TOOL_NAMES: Object.keys(tools) };
