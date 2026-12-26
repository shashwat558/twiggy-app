import type { ModelMessage } from "ai";
import { toolResults, userText } from "./messages.js";

const yesPatterns = [
  /^(yes|yeah|yep|yup|ya|y|ok|okay|okk?|sure|confirm(ed)?|done|go|correct|right|perfect|great|fine)\b/,
  /\b(go ahead|place (it|the order|my order|order)|order it|book it|do it|proceed|confirm(ed)?|sounds good|looks good|that'?s fine|please place)\b/,
  /^(haan|haa|ha|han|hanji|haanji|ji|ji haan|theek hai|thik hai|thik|theek|chalo|kar do|kardo|bilkul|done hai)\b/,
  /\b(kar do|kardo|mangwa do|order kar|place kar|bhej do)\b/,
];
const noPatterns = [
  /\b(no|nope|nah|not|don'?t|do not|cancel|stop|wait|hold on|change|instead|remove|swap|actually|but|make it|add|also|extra|more|less|another|nahi|nahin|mat|ruko|aur)\b/,
];

export function isAffirmative(text: string) {
  const t = text.toLowerCase().replace(/[!.,?]+/g, " ").replace(/\s+/g, " ").trim();
  if (!t || t.length > 80) return false;
  if (noPatterns.some((p) => p.test(t))) return false;
  return yesPatterns.some((p) => p.test(t));
}

export type GateVerdict = { ok: true } | { ok: false; reason: string };

export function checkPlaceOrder(
  messages: ModelMessage[],
  input: { confirmation_id: string; confirm_high_value?: boolean },
): GateVerdict {
  const previews = toolResults(messages).filter(
    (r) => r.toolName === "preview_order" && r.data && typeof r.data === "object" && r.data.confirmation_id,
  );
  const preview = [...previews].reverse().find((p) => p.data.confirmation_id === input.confirmation_id);
  if (!preview) {
    return { ok: false, reason: "No preview with this confirmation_id was shown in this conversation. Call preview_order and show it to the user first." };
  }
  if (previews[previews.length - 1] !== preview) {
    return { ok: false, reason: "A newer preview exists. Use the latest confirmation_id after the user approves it." };
  }

  const usersAfter = messages
    .slice(preview.index + 1)
    .map(userText)
    .filter((t): t is string => t !== null);
  if (usersAfter.length === 0) {
    return { ok: false, reason: "The user has not replied to the preview yet. Show the preview and wait for an explicit yes." };
  }
  const lastUser = usersAfter[usersAfter.length - 1];
  if (!isAffirmative(lastUser)) {
    return { ok: false, reason: "The user's latest message is not an explicit yes to the preview. Ask them to confirm, or handle their change." };
  }
  const yesCount = usersAfter.filter(isAffirmative).length;
  if ((preview.data.needs_high_value_ack || input.confirm_high_value) && yesCount < 2) {
    return {
      ok: false,
      reason: `The total ₹${preview.data.total} is above ₹2,000. Ask the user to confirm this exact amount once more before placing the order.`,
    };
  }
  return { ok: true };
}
