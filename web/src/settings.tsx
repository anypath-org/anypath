import { useState } from "react";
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
import { Share } from "./platform/invitation";

export const themes = [
  ["system", "跟随系统", Monitor],
  ["light", "浅色", Sun],
  ["dark", "深色", Moon],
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
  return (
    <div className="settings">
      <Group title="账号与空间">
        <AccountSummary request={request} space={space} origin={origin}>
          {shareable && (
            <button className="accent" onClick={() => share(true)}>
              <Share2 />
              分享邀请
            </button>
          )}
          {switchable && (
            <button onClick={leave}>
              <ArrowLeftRight />
              切换空间
            </button>
          )}
        </AccountSummary>
        <PasswordChange request={request} changed={passwordChanged} />
        <Row title="退出登录" hint="退出后需要重新登录才能进入此空间">
          <button onClick={logout}>
            <LogOut />
            退出登录
          </button>
        </Row>
      </Group>
      {sharing && (
        <Share close={() => share(false)} space={{ name: space, origin }} />
      )}
      <Group title="本机" hint="仅应用于当前设备">
        <Row title="外观">
          <div className="set-segments" role="group" aria-label="外观">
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
        <DesktopRows />
        <ProxyRow />
      </Group>
      <AppUpdates />
      <Group title="危险操作">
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
