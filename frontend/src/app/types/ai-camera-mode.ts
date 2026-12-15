// Default for the cloud mock-exam release: local preview and camera health only.
// Legacy detection may be tested deliberately with a configured detector;
// it is review-only, not automatic enforcement.
export const AI_DETECTION_ENABLED =
  process.env.NEXT_PUBLIC_AI_DETECTION === "enabled" &&
  Boolean(process.env.NEXT_PUBLIC_AI_API_URL);
