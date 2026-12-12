/**
 * The whole screen before a vault is open (EmptyVault in
 * docs/design-system.md): no sidebar, no topbar, only what can be done.
 */
export const EmptyVault = (props: { readonly onOpen: (() => void) | undefined }) => (
  <div className="empty-vault">
    {props.onOpen === undefined ? (
      <p>這個瀏覽器不能開啟電腦上的目錄。請改用 Chrome 或 Edge。</p>
    ) : (
      <>
        <p>選一個裝 Markdown 檔案的目錄當作筆記庫。</p>
        <button type="button" className="button" onClick={props.onOpen}>
          開啟目錄
        </button>
      </>
    )}
  </div>
);
