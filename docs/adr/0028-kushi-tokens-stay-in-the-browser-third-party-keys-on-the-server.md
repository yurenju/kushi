# Kushi 的 token 留在瀏覽器，第三方的金鑰留在伺服器

Kushi 伺服器發給 app 的 token 留在瀏覽器。第三方服務的長期金鑰由 Kushi 伺服器保管，不送到瀏覽器。之後接新的服務照這條原則，不必每次重新討論（[#213](https://github.com/yurenju/kushi/issues/213)）。

兩種分開，是因為被偷走的後果不一樣。Kushi 的 token 範圍只有筆記庫，會輪替，也能在帳號頁撤銷。第三方的金鑰能碰的範圍常常更大，被別人用了，Kushi 也看不到。

## Considered Options

- **全部留在瀏覽器**：不用伺服器也能接第三方服務，但每台裝置都存著範圍更大的金鑰。
- **app 和伺服器同源時改用 cookie，跨網域時用 OAuth**：token 不進瀏覽器，但會有兩條登入流程，推翻 [ADR 0012](0012-passkey-only-login-with-the-server-as-its-own-oauth-server.md)，而且連到別人的伺服器時還是要用 token。
- **全部由伺服器保管，app 只拿 session**：官方 app 就不能連到任何人的伺服器，也不能只部署伺服器。

後兩種也擋不住在頁面裡執行的惡意程式：它拿不走 token，還是能用登入的身分做事。

## Consequences

- 瀏覽器裡的 token 靠不讓別人的程式在頁面裡執行來保護：CSP 和 Trusted Types。不把 access token 只放在記憶體，也不加密 refresh token：不能匯出的金鑰存在 IndexedDB 時，Chromium 沒有另外加密，複製瀏覽器資料夾的人會一起拿到；只放在記憶體則讓每次打開都要換 token。refresh token 的期限見 [ADR 0012](0012-passkey-only-login-with-the-server-as-its-own-oauth-server.md)（[#800](https://github.com/yurenju/kushi/issues/800)）。
- Google Calendar 的 refresh token（[ADR 0026](0026-events-are-read-from-google-and-not-written-into-the-vault.md)）和發布用的 GitHub 金鑰（[ADR 0027](0027-publishing-is-done-by-the-kushi-server-in-a-github-repo.md)）已經符合。
- 通用雲端硬碟照 [ADR 0008](0008-remote-mode-mirrors-all-note-text-over-generic-cloud-drives.md) 由瀏覽器直接連線，不需要自架伺服器，所以是例外。接的時候再決定 token 放哪裡，並選最小的權限。
- 伺服器保管的金鑰變多，Cloudflare 帳號也就更重要，要照 [security.md](../security.md) 定期檢查。
