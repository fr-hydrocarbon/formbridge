import { App } from "@/components/App";
import { SAMPLES } from "@/lib/samples";

/**
 * On a slow line, the languages can be seen seconds before the app can hear a tap. This keeps the last
 * one and shows that it counted. As soon as the app is there, it goes on from here (components/App.tsx).
 */
const KEEP_EARLY_TAP = `window.earlyTap = "";
document.addEventListener("click", function (event) {
  var button = window.earlyTap !== null && event.target.closest && event.target.closest(".language");
  if (!button) return;
  var before = document.querySelector('.language[aria-busy="true"]');
  if (before) before.setAttribute("aria-busy", "false");
  button.setAttribute("aria-busy", "true");
  window.earlyTap = button.lang;
}, true);`;

export default function Page() {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: KEEP_EARLY_TAP }} />
      <App samples={SAMPLES} />
    </>
  );
}
