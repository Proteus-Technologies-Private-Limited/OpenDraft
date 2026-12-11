#!/bin/bash
# Print JS that makes the next <input type=file> click pick the given files,
# as the platform picker would, so the app's own import code reads them.
# Usage: stub-picker.sh file...
echo "window.__qaPick = ["
for f in "$@"; do
  printf '  {name: %s, b64: "%s"},\n' "$(python3 -c 'import json,sys,os; print(json.dumps(os.path.basename(sys.argv[1])))' "$f")" "$(base64 -i "$f" | tr -d '\n')"
done
cat <<'JS'
];
if (!HTMLInputElement.prototype.__qaClick) HTMLInputElement.prototype.__qaClick = HTMLInputElement.prototype.click;
HTMLInputElement.prototype.click = function () {
  if (this.type !== 'file' || !window.__qaPick) return this.__qaClick();
  const dt = new DataTransfer();
  for (const f of window.__qaPick) {
    const bin = atob(f.b64); const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    dt.items.add(new File([u], f.name));
  }
  window.__qaPick = null;
  this.files = dt.files;
  setTimeout(() => this.dispatchEvent(new Event('change', { bubbles: true })), 50);
};
JS
