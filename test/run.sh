#!/bin/bash
# Uso: test/run.sh pagina.html [...]  (senza argomenti: tutte le pagine tranne il campionario)
# Avvia un server statico se serve e apre ogni pagina di test in Chrome headless; legge #summary.
cd "$(dirname "$0")/.."
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
curl -s -o /dev/null http://localhost:8000/index.html || { (python3 -m http.server 8000 >/dev/null 2>&1 &); sleep 1; }
pages=("$@"); [ ${#pages[@]} -eq 0 ] && pages=($(cd test && ls *.html | grep -v componenti))
# Profilo temporaneo e pulito: con quello predefinito Chrome teneva in cache moduli vecchi appena
# modificati e la pagina risultava "modulo non caricato" a intermittenza
PROFILE=$(mktemp -d)
trap 'rm -rf "$PROFILE"' EXIT
rc=0
for p in "${pages[@]}"; do
  # pagine con WebGL: col tempo virtuale la decodifica delle immagini non fa in tempo, si aprono in tempo reale
  if grep -q 'content="tempo-reale"' "test/${p%%\?*}"; then dom=$(node test/realtime.mjs "$p"); else
  dom=$("$CHROME" --headless=new --disable-gpu --user-data-dir="$PROFILE" --no-first-run --virtual-time-budget=8000 --dump-dom "http://localhost:8000/test/$p" 2>/dev/null); fi
  s=$(echo "$dom" | grep -o '<div id="summary"[^>]*>[^<]*' | sed 's/.*>//')
  case "$s" in "✓"*|"✗"*) msg="$s";; "esecuzione"*) msg="pagina bloccata / nessun risultato ($s)";; *) msg="${s:-NESSUN RISULTATO}";; esac
  echo "$p: $msg"
  echo "$dom" | grep -o 'class="t ko">[^<]*' | sed 's/.*>/  FAIL: /'
  case "$s" in "✓"*) ;; *) rc=1;; esac
done
exit $rc
