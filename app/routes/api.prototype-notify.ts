// PROTOTYPE, throwaway: "What does the Notification Feed look like in Cadence?" (#16).
// Sends one sample Notification from the catalogue to the current user. Never merge.
import { ne } from "drizzle-orm";
import type { Route } from "./+types/api.prototype-notify";
import { db } from "~/db";
import { users } from "~/db/schema";
import { getCurrentUserId } from "~/lib/session";
import {
  identifyUser,
  recipientId,
  setCategoryFeedPreference,
  triggerWorkflow,
} from "~/lib/knock-prototype.server";

const samples: Record<string, (actor: string) => object> = {
  "refund-approved": () => ({
    course_title: "Introduction to TypeScript",
    amount: "$49.00",
    url: "/courses/introduction-to-typescript",
  }),
  "refund-declined": () => ({
    course_title: "Building REST APIs with Node.js",
    reason: "More than 30 days since purchase",
    url: "/courses/building-rest-apis-with-nodejs",
  }),
  "refund-request-opened": (actor) => ({
    actor_name: actor,
    course_title: "Design Systems with Tailwind",
    amount: "$79.00",
    url: "/admin/refunds",
  }),
  "seat-claimed": (actor) => ({
    actor_name: actor,
    course_title: "Shipping with Docker and Kubernetes",
    seats_left: 3,
    url: "/team",
  }),
  "new-enrollment": (actor) => ({
    actor_name: actor,
    course_title: "Introduction to TypeScript",
    url: "/instructor/1/students",
  }),
  "discussion-question": (actor) => ({
    actor_name: actor,
    course_title: "Introduction to TypeScript",
    lesson_title: "What is TypeScript?",
    question_title: "Why does `unknown` need narrowing but `any` doesn't?",
    url: "/instructor/questions",
  }),
  "discussion-reply": (actor) => ({
    actor_name: actor,
    course_title: "Introduction to TypeScript",
    question_title: "Why does `unknown` need narrowing but `any` doesn't?",
    url: "/courses/introduction-to-typescript/lessons/1",
  }),
};

export async function action({ request }: Route.ActionArgs) {
  const userId = await getCurrentUserId(request);
  if (!userId) throw new Response("Pick a user in the DevUI panel", { status: 401 });
  const form = await request.formData();
  const type = String(form.get("type"));
  const build = samples[type];
  if (!build) return { status: 400 };

  const pool = db.select().from(users).where(ne(users.id, userId)).all();
  const actor = pool[Math.floor(Math.random() * pool.length)];
  await identifyUser(actor);
  const recipient = recipientId(userId);
  // Enrollment is opt-in; opt the sampler in so the sample is visible.
  if (type === "new-enrollment") await setCategoryFeedPreference(recipient, "enrollments", true);

  const result = await triggerWorkflow(type, recipient, recipientId(actor.id), build(actor.name));
  return { status: result.status };
}
