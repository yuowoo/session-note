export const siteKey = import.meta.env.PUBLIC_TURNSTILE_SITE_KEY as string | undefined;
interface Widget {
  render(node: HTMLElement, options: Record<string, unknown>): string;
  remove(id: string): void;
}
declare global { interface Window { turnstile: Widget } }
let pending: Promise<Widget> | undefined;
export function loadTurnstile() {
  if (pending) return pending;
  pending = new Promise<Widget>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.onload = () => resolve(window.turnstile);
    script.onerror = () => {
      pending = undefined;
      script.remove();
      reject(Error("자동 작성 방지 확인을 불러오지 못했어요. 다시 시도해 주세요."));
    };
    document.head.append(script);
  });
  return pending;
}
