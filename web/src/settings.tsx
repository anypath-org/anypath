import { chooseLanguage, languageChoice, t, type Language } from "./i18n";
import { useContext, useState } from "react";
import {
  ArrowLeftRight,
  LogOut,
  Monitor,
  Moon,
  Share2,
  Sun,
} from "lucide-react";
import { Group, Row } from "./settings-rows";
import { AppUpdates, DesktopRows, ProxyRow } from "./updates";
import {
  AccountSummary,
  DeleteAccount,
  PasswordChange,
  type Send,
} from "./platform/account";
import { ServiceContext } from "./platform/services";
import { SyncKeyRow } from "./platform/vault-dialogs";
import { Share } from "./platform/invitation";

export const themes = [
  ["system", t("跟随系统"), Monitor],
  ["light", t("浅色"), Sun],
  ["dark", t("深色"), Moon],
] as const;
export type Theme = (typeof themes)[number][0];

// The settings page: the account and its space, then what applies to this
// device only, software updates, and account deletion last.
export function Settings({
  theme,
  setTheme,
  space,
  origin,
  switchable,
  shareable,
  mail,
  request,
  send,
  leave,
  logout,
  deleted,
  passwordChanged,
}: {
  theme: string;
  setTheme: (theme: Theme) => void;
  space: string;
  origin: string;
  // Native clients switch spaces; the browser page belongs to one.
  switchable: boolean;
  shareable: boolean;
  mail: boolean;
  request: (path: string, method?: string, body?: string) => Promise<Response>;
  send: Send;
  leave: () => void;
  logout: () => void;
  deleted: () => void;
  passwordChanged?: () => void;
}) {
  const [sharing, share] = useState(false);
  const { sync, vault } = useContext(ServiceContext) ?? {};
  return (
    <div className="settings">
      <Group title={t("账号与空间")}>
        <AccountSummary request={request} space={space} origin={origin}>
          {shareable && (
            <button className="accent" onClick={() => share(true)}>
              <Share2 />
              {t("分享邀请")}
            </button>
          )}
          {switchable && (
            <button onClick={leave}>
              <ArrowLeftRight />
              {t("切换空间")}
            </button>
          )}
        </AccountSummary>
        <PasswordChange request={request} changed={passwordChanged} />
        {vault && sync?.pluginData && <SyncKeyRow space={sync} scope={vault} />}
        <Row title={t("退出登录")} hint={t("退出后需要重新登录才能进入此空间")}>
          <button onClick={logout}>
            <LogOut />
            {t("退出登录")}
          </button>
        </Row>
      </Group>
      {sharing && (
        <Share close={() => share(false)} space={{ name: space, origin }} />
      )}
      <Group title={t("本机")} hint={t("仅应用于当前设备")}>
        <Row title={t("外观")}>
          <div className="set-segments" role="group" aria-label={t("外观")}>
            {themes.map(([id, name, Icon]) => (
              <button
                key={id}
                aria-pressed={theme === id}
                onClick={() => setTheme(id)}
              >
                <Icon />
                {name}
              </button>
            ))}
          </div>
        </Row>
        <Row title={t("语言")}>
          <div className="set-segments" role="group" aria-label={t("语言")}>
            {(
              [
                ["system", t("跟随系统")],
                ["zh", "简体中文"],
                ["en", "English"],
              ] as [Language | "system", string][]
            ).map(([choice, name]) => (
              <button
                key={choice}
                aria-pressed={languageChoice === choice}
                onClick={() => chooseLanguage(choice)}
              >
                {name}
              </button>
            ))}
          </div>
        </Row>
        <DesktopRows />
        <ProxyRow />
      </Group>
      <AppUpdates />
      <Group title={t("危险操作")}>
        <DeleteAccount
          request={request}
          send={send}
          mail={mail}
          deleted={deleted}
        />
      </Group>
    </div>
  );
}
