/** העתקה סינכרונית בתוך מחוות משתמש — עובדת ב-iframe בלי הרשאת clipboard-write */
export function copyTextSync(text) {
  try {
    const value = String(text ?? "");
    const el = document.createElement("textarea");
    el.value = value;
    el.setAttribute("readonly", "");
    el.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none;";
    document.body.appendChild(el);
    el.focus();
    el.select();
    el.setSelectionRange(0, value.length);
    const ok = document.execCommand("copy");
    document.body.removeChild(el);
    return ok;
  } catch (_) {
    return false;
  }
}
