import { describe, it, expect } from "vitest";
import { describeNotification } from "./notifications";

describe("describeNotification", () => {
  it("joins the lesson and snippet, and drops whichever is missing", () => {
    expect(
      describeNotification(
        "discussion-reply",
        { lessonTitle: "Closures", snippet: "They capture scope." },
        "Ada"
      )
    ).toEqual({
      title: "Ada replied to your question",
      detail: "Closures: They capture scope.",
    });
    expect(
      describeNotification("discussion-question", { snippet: "Why?" }, "Ada")
        .detail
    ).toBe("Why?");
  });
});
