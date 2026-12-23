function isIosDevice() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return /iP(hone|ad|od)/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function selectIosField(el, length) {
  el.contentEditable = "true";
  el.readOnly = false;
  el.focus();
  const range = document.createRange();
  range.selectNodeContents(el);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  el.setSelectionRange(0, length);
}

/** העתקה סינכרונית בתוך מחוות משתמש — עובדת ב-iframe בלי הרשאת clipboard-write */
export function copyTextSync(text) {
  try {
    const value = String(text ?? "");
    if (!value) return false;

    const el = document.createElement("textarea");
    el.value = value;
    el.setAttribute("aria-hidden", "true");

    if (isIosDevice()) {
      // iOS לא מעתיק משדה readonly או משדה שקוף לגמרי
      el.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;padding:0;border:0;outline:none;box-shadow:none;background:transparent;font-size:16px;opacity:0.01;";
      document.body.appendChild(el);
      selectIosField(el, value.length);
    } else {
      el.setAttribute("readonly", "");
      el.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none;";
      document.body.appendChild(el);
      el.focus();
      el.select();
      el.setSelectionRange(0, value.length);
    }

    const ok = document.execCommand("copy");
    document.body.removeChild(el);
    window.getSelection()?.removeAllRanges();
    return ok;
  } catch (_) {
    return false;
  }
}

/**
 * מעתיק בתוך הלחיצה. באייפון לא נופלים ל-copyToClipboard של Velo,
 * כי שם Safari מציג חלונית העתקה ידנית.
 */
export async function copyText(text, fallback) {
  const value = String(text ?? "");
  if (!value) return false;
  if (copyTextSync(value)) return true;

  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch (_) {}

  if (typeof fallback === "function" && !isIosDevice()) {
    await fallback(value);
    return true;
  }

  return false;
}
