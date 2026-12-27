/** The transport waits for one decision. Only the original draft is supported. */
export async function dispatch(draft, review, send) {
  const { channel, message } = draft;
  const action = "message.send";
  const summary = JSON.stringify({ channel, message });
  let decision;
  try {
    decision = await review({ action, summary });
  } catch {
    return false;
  }
  if (
    decision?.status !== "approved" ||
    decision.allowed !== true ||
    decision.paused !== false ||
    decision.changed !== false ||
    decision.outcome !== null ||
    decision.action !== action ||
    decision.approved_summary !== summary
  ) {
    return false;
  }
  await send({ channel, message });
  return true;
}
