import Knock, { signUserToken } from "@knocklabs/node";
import { KNOCK_WORKFLOWS } from "~/lib/knock-workflows";
import type {
  NotificationPerson,
  Notifications,
} from "~/lib/notifications.server";

// ─── Knock adapter ───
// The server half of the only code that talks to Knock. Notification kinds map
// to workflow keys through `KNOCK_WORKFLOWS`.

const USER_TOKEN_LIFETIME_SECONDS = 60 * 60;

function toKnockUser(person: NotificationPerson) {
  return {
    id: String(person.id),
    name: person.name,
    email: person.email,
    ...(person.avatarUrl ? { avatar: person.avatarUrl } : {}),
  };
}

export function knockNotifications(options: {
  secretApiKey: string;
  signingKey: string | null;
}): Notifications {
  const knock = new Knock({ apiKey: options.secretApiKey });

  return {
    async trigger(notification) {
      await knock.workflows.trigger(
        KNOCK_WORKFLOWS[notification.kind].key,
        {
          // Inline people so Knock has a current name and avatar for each.
          recipients: notification.recipients.map(toKnockUser),
          actor: notification.actor ? toKnockUser(notification.actor) : null,
          data: notification.data,
        },
        { idempotencyKey: notification.idempotencyKey }
      );
    },
    async signUserToken(userId) {
      if (!options.signingKey) return null;
      return signUserToken(String(userId), {
        signingKey: options.signingKey,
        expiresInSeconds: USER_TOKEN_LIFETIME_SECONDS,
      });
    },
  };
}
