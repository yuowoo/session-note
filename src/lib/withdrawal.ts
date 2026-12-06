export const pendingKey = "session-note-withdrawal";
type Pending = { ticket: string; owner: string; nick?: string };
export function pendingWithdrawal(): Pending | null {
  try {
    const p = JSON.parse(sessionStorage.getItem(pendingKey) ?? "null");
    return typeof p?.ticket === "string" && typeof p?.owner === "string" ? p : null;
  } catch { return null; }
}

// Use the public receipt lookup even if the old refresh token is already invalid.
export async function completed(ticket: string): Promise<boolean> {
  const response = await fetch(import.meta.env.PUBLIC_SUPABASE_URL + "/rest/v1/rpc/withdrawal_completed", {
    method: "POST", headers: { apikey: import.meta.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ticket})
  });
  if (!response.ok) throw Error("탈퇴 처리 결과를 확인할 수 없어요. 다시 시도해 주세요.");
  return (await response.json()) === true;
}
