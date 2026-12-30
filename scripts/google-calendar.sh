# The stages that give a deployed server its own Google client, to show events
# of Google Calendar (docs/deploy.md, "Google Calendar"). Sourced by
# scripts/setup-cloudflare.sh and scripts/deploy-kushi.sh below their wizard
# library, once they define `wrangler`.

GOOGLE_CALENDAR_STAGES=3

# google_calendar_stages ORIGIN WORKER walks through creating the client for
# the server at ORIGIN, and stores it as secrets of WORKER. Nothing is written
# to a file, and the secret is neither shown nor passed as an argument.
google_calendar_stages() {
  local origin="$1" worker="$2" callback pasted client_id secret secrets personal=""
  google_calendar() { node scripts/google-calendar/cli.ts "$@"; }
  callback=$(google_calendar callback-url "$origin") || exit 1

  stage "選擇 client 的類型，建立 Google Cloud 專案"
  say "每台伺服器用自己的 Google client 讀行程。只有你自己要用的話，選 Personal。"
  step "Personal：只有建立它的那個 Google 帳號能登入，不用審核。之後不能改成其他類型。"
  step "External 並發布：任何 Google 帳號都能登入，沒審核時會先出現警告畫面。"
  step "Internal：同一個 Google Workspace 組織的人才能登入。"
  note "不要用 External 的「測試中」：授權 7 天就過期，每週都要重新連結。"
  note "Personal 有自己的設定頁，不在 External 和 Internal 的選單裡。"
  note "三種的差別見 docs/deploy.md 的「Google Calendar」。Kushi 這邊的步驟都一樣。"
  if confirm "要讓建立 client 以外的 Google 帳號也能登入嗎（不是 Personal）？"; then
    open_url "https://console.cloud.google.com/auth/overview"
    step "選一個專案或建立新的，照畫面選 External 或 Internal。"
  else
    # Personal is not among the types on the overview page: it has its own,
    # which makes the project and the client together.
    personal=yes
    open_url "https://console.cloud.google.com/auth/overview/personal"
    step "用要讀行程的那個 Google 帳號登入，之後只有它能登入。"
    step "專案用新建的：設定過 External 或 Internal 的專案不能改成 Personal。"
    step "應用程式類型改成 Web application（網頁應用程式），預設的是電腦版。redirect URI 填這個網址，一個字都不能差："
    printf '\n    %s%s%s\n\n' "$BOLD" "$callback" "$RESET"
    step "建立後把 client ID 和 secret 存進密碼管理器，最後一步要貼上。secret 只顯示這一次。"
  fi
  pause "選好了就按 Enter"

  stage "啟用 Google Calendar API"
  open_url "https://console.cloud.google.com/apis/library/calendar-json.googleapis.com"
  step "確認上方選的是剛剛的專案，按 Enable（啟用）。"
  if [[ -n "$personal" ]]; then note "新建的 Personal 專案叫 personal-mode-app。"; fi
  pause "啟用了就按 Enter"

  stage "把 client 寫進 Cloudflare"
  if [[ -n "$personal" ]]; then
    step "貼上剛剛存起來的 client ID 和 secret，不用再建一個。"
  else
    open_url "https://console.cloud.google.com/auth/clients"
    step "建立 client（Create client），類型選 Web application。"
    step "在 Authorized redirect URIs 加上這個網址，一個字都不能差："
    printf '\n    %s%s%s\n\n' "$BOLD" "$callback" "$RESET"
    step "建立後複製 client ID 和 client secret。secret 只顯示這一次。"
  fi
  while true; do
    read -e -r -p "  貼上 client ID：" pasted || { warn "沒有改變任何東西。"; exit 1; }
    if client_id=$(google_calendar client-id "$pasted"); then break; fi
  done
  while true; do
    printf '  貼上 client secret（輸入不會顯示）：'
    read -rs secret || { printf '\n'; warn "沒有改變任何東西。"; exit 1; }
    printf '\n'
    if secrets=$(printf '%s' "$secret" | google_calendar secrets "$client_id"); then break; fi
  done
  if ! printf '%s' "$secrets" | wrangler secret bulk --name "$worker" >/dev/null; then
    warn "寫入 Cloudflare 失敗，看上面 wrangler 的訊息，修好之後再執行一次。"
    exit 1
  fi
  printf '  %s✓ set%s Worker secrets GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET\n' "$GREEN" "$RESET"
  say "打開帳號頁，按「連結 Google Calendar」：$origin/account"
  note "換成另一個 client 的話，已經連結的帳號要重新連結一次，勾選的日曆會留著。"
  pause "按 Enter 結束"
}
