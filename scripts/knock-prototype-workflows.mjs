// PROTOTYPE, throwaway: upserts + commits the Knock workflows the spike page triggers.
// Run: node --env-file=.env scripts/knock-prototype-workflows.mjs
const CHANNEL = "sw-factories-course-cadence";
const workflows = {
  "discussion-reply": {
    name: "Discussion reply",
    categories: ["discussion-replies"],
    body: '**{{ data.actor_name }}** replied to your question "{{ data.question_title }}"',
  },
  "new-enrollment": {
    name: "New enrollment",
    categories: ["enrollments"],
    body: "**{{ data.actor_name }}** enrolled in {{ data.course_title }}",
  },
  // Added for "What does the Notification Feed look like in Cadence?" (#16)
  "discussion-question": {
    name: "Discussion question",
    categories: ["discussion-questions"],
    body: '**{{ data.actor_name }}** asked "{{ data.question_title }}" in {{ data.course_title }}',
  },
  "refund-approved": {
    name: "Refund approved",
    categories: ["refunds"],
    body: "Your refund for {{ data.course_title }} ({{ data.amount }}) was approved",
  },
  "refund-declined": {
    name: "Refund declined",
    categories: ["refunds"],
    body: "Your refund for {{ data.course_title }} was declined",
  },
  "refund-request-opened": {
    name: "New refund request",
    categories: ["refund-requests"],
    body: "**{{ data.actor_name }}** requested a refund for {{ data.course_title }}",
  },
  "seat-claimed": {
    name: "Seat claimed",
    categories: ["seats"],
    body: "**{{ data.actor_name }}** claimed a seat in {{ data.course_title }}",
  },
};
const H = { Authorization: `Bearer ${process.env.KNOCK_SERVICE_TOKEN}`, "Content-Type": "application/json" };
for (const category of new Set(Object.values(workflows).flatMap((w) => w.categories))) {
  const r = await fetch(`https://control.knock.app/v1/preference_categories/${category}`, { method: "PUT", headers: H });
  console.log("category", category, r.status);
}
for (const [key, w] of Object.entries(workflows)) {
  const r = await fetch(`https://control.knock.app/v1/workflows/${key}?environment=development&commit=true&commit_message=prototype`, {
    method: "PUT",
    headers: H,
    body: JSON.stringify({
      workflow: {
        name: w.name,
        categories: w.categories,
        steps: [{ type: "channel", ref: "in_app_feed_1", channel_key: CHANNEL, template: { markdown_body: w.body, action_url: "{{ data.url }}" } }],
      },
    }),
  });
  const j = await r.json();
  console.log(key, r.status, j.workflow ? `valid=${j.workflow.valid} categories=${j.workflow.categories}` : JSON.stringify(j).slice(0, 300));
}
