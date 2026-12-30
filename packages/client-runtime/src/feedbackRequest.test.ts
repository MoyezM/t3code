import { describe, expect, it } from "vite-plus/test";

import {
  feedbackDestinationNote,
  feedbackRequestDisplay,
  M3CODE_FEEDBACK_TITLE,
} from "./feedbackRequest.ts";

describe("feedback request cards", () => {
  it("shows what M3 Code's server settles as saved, never as sent", () => {
    expect(feedbackRequestDisplay({ feedbackStatus: "cancelled" }, "local")).toEqual({
      kind: "answered",
      outcome: "saved",
      label: "Saved, not sent",
    });
    expect(feedbackRequestDisplay({ feedbackStatus: "declined" }, "local")).toMatchObject({
      outcome: "not-sent",
      label: "Not saved",
    });
  });

  it("promises local storage only for cards from an M3 Code server", () => {
    expect(feedbackDestinationNote({ title: M3CODE_FEEDBACK_TITLE })).toContain(
      "sends it to no one",
    );
    expect(feedbackDestinationNote({ title: "Feedback for the T3 team" })).toContain(
      "may also send this report",
    );
  });
});
